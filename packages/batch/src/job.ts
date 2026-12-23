/**
 * 배치 작업 정의. 작업 하나 = 원천 하나 → 계약 하나 → staging 테이블 하나 → mart 테이블 하나.
 *
 *   export default defineJob({
 *     name: 'bigquery-sample',
 *     source: () => bigquerySource({ query: '…' }),
 *     contract: sample,                                   // 화면과 같은 Zod 계약 (src/lib/contracts.ts)
 *     staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
 *     mart: { table: 'mart.sample' },
 *   });
 */

/** 원천 한 행 (열 이름 → 값) */
export type SourceRow = Record<string, unknown>;

/** 원천이 돌려줄 수 있는 것: 배열·반복자·비동기 반복자(스트림) */
export type SourceRows = Iterable<SourceRow> | AsyncIterable<SourceRow>;

/** 원천 어댑터. extract 는 행을 차례로 내준다(큰 결과는 스트림으로) */
export interface BatchSource {
  /** 로그에 쓰는 원천 종류 (예: bigquery, sheets). 식별자·주소는 넣지 않는다 */
  readonly kind: string;
  extract(): SourceRows | Promise<SourceRows>;
}

/** 계약: Zod 스키마(또는 같은 모양의 safeParse 를 가진 것) */
export interface Contract<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; code?: string }[] } };
}

/**
 * 계약 위반 행 처리 정책.
 * - fail(기본): 한 행이라도 위반이면 전체 실패. mart 는 그대로다.
 * - skip: 위반 행을 빼고 적재. 위반이 maxCount 개 또는 전체의 maxRatio 를 넘으면 전체 실패.
 */
export type InvalidPolicy = { policy: 'fail' } | { policy: 'skip'; maxCount?: number; maxRatio?: number };

export interface BatchJob<T extends Record<string, unknown> = Record<string, unknown>> {
  /** 작업 이름: 영문 소문자·숫자·`-`, 64자 이하. `pnpm batch:run <이름>` 과 로그·감사 기록에 쓴다 */
  readonly name: string;
  /** 원천. 함수면 실행할 때 만든다(환경 값을 그때 읽고, 원천 라이브러리를 그때 불러온다) */
  readonly source: BatchSource | (() => BatchSource | Promise<BatchSource>);
  /** 행 계약 (화면과 같은 Zod 스키마) */
  readonly contract: Contract<T>;
  readonly staging: {
    /** `스키마.테이블` (예: staging.sample). 실행할 때마다 비우고 COPY 로 채운다 */
    readonly table: string;
    /** 채울 열. 배열이면 열 이름 = 계약 키, 객체면 `{ 열 이름: 계약 키 }` */
    readonly columns: readonly string[] | Readonly<Record<string, string>>;
  };
  readonly mart: {
    /** `스키마.테이블` (예: mart.sample). 한 트랜잭션에서 전부 지우고 staging 에서 다시 채운다 */
    readonly table: string;
    /** 채울 mart 열 (기본: staging 열 이름과 같음) */
    readonly columns?: readonly string[];
    /**
     * staging 에서 고르는 SELECT 문 (기본: `SELECT <staging 열> FROM <staging 테이블>`).
     * 형 변환·집계가 필요할 때만. 코드에 적는 고정 문구여야 한다(요청·원천 값을 이어 붙이지 않는다).
     */
    readonly select?: string;
  };
  /** 계약 위반 행 처리 (기본 fail) */
  readonly invalid?: InvalidPolicy;
  /** 원천이 0행이면 실패로 볼지 (기본 false: 실패. 원천 장애로 mart 가 비는 것을 막는다) */
  readonly allowEmpty?: boolean;
  /** 최대 행 수 (기본 1,000,000). 넘으면 실패 */
  readonly maxRows?: number;
  /** 적재 트랜잭션 쿼리 하나의 제한 시간 ms (기본 600000 = 10분) */
  readonly statementTimeoutMillis?: number;
  /** 동시 실행 잠금 이름 (기본: mart 테이블). 같은 이름의 작업은 동시에 하나만 돈다 */
  readonly lockName?: string;
}

const JOB_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

/** 배치 작업 정의가 잘못됐을 때 (개발 중에 드러나는 오류) */
export class BatchDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchDefinitionError';
  }
}

/** `스키마.테이블` 을 검사하고 따옴표로 감싼다 */
export function qualifiedTable(value: string): string {
  const parts = value.split('.');
  if (parts.length !== 2 || !parts.every((p) => IDENT.test(p))) {
    throw new BatchDefinitionError(`테이블 이름은 소문자 '스키마.테이블' 이어야 합니다: ${JSON.stringify(value)}`);
  }
  return parts.map((p) => `"${p}"`).join('.');
}

/** 열 이름을 검사하고 따옴표로 감싼다 */
export function quotedColumn(value: string): string {
  if (!IDENT.test(value)) throw new BatchDefinitionError(`열 이름은 소문자·숫자·_ 이어야 합니다: ${JSON.stringify(value)}`);
  return `"${value}"`;
}

/** staging 열 → 계약 키 짝 */
export function columnPairs(columns: BatchJob['staging']['columns']): [column: string, key: string][] {
  const pairs: [string, string][] = Array.isArray(columns)
    ? (columns as readonly string[]).map((c) => [c, c])
    : Object.entries(columns as Record<string, string>);
  if (pairs.length === 0) throw new BatchDefinitionError('staging.columns 가 비었습니다.');
  for (const [column] of pairs) quotedColumn(column);
  return pairs;
}

/** 작업 정의를 검사해 그대로 돌려준다(타입 추론용). 잘못되면 BatchDefinitionError */
export function defineJob<T extends Record<string, unknown>>(job: BatchJob<T>): BatchJob<T> {
  if (!JOB_NAME.test(job.name)) {
    throw new BatchDefinitionError(`작업 이름은 영문 소문자·숫자·- 이어야 합니다: ${JSON.stringify(job.name)}`);
  }
  if (typeof job.contract?.safeParse !== 'function') throw new BatchDefinitionError(`${job.name}: contract 는 Zod 스키마여야 합니다.`);
  qualifiedTable(job.staging.table);
  qualifiedTable(job.mart.table);
  const pairs = columnPairs(job.staging.columns);
  const martColumns = job.mart.columns ?? pairs.map(([c]) => c);
  martColumns.forEach(quotedColumn);
  if (!job.mart.select && martColumns.length !== pairs.length) {
    throw new BatchDefinitionError(`${job.name}: mart.columns 와 staging 열 수가 다르면 mart.select 가 필요합니다.`);
  }
  if (job.mart.select !== undefined && (!job.mart.select.trim() || job.mart.select.includes(';'))) {
    throw new BatchDefinitionError(`${job.name}: mart.select 는 세미콜론 없는 SELECT 문 하나여야 합니다.`);
  }
  if (job.invalid?.policy === 'skip') {
    const { maxCount, maxRatio } = job.invalid;
    if (maxCount !== undefined && !(Number.isInteger(maxCount) && maxCount >= 0)) {
      throw new BatchDefinitionError(`${job.name}: invalid.maxCount 는 0 이상의 정수여야 합니다.`);
    }
    if (maxRatio !== undefined && !(maxRatio >= 0 && maxRatio <= 1)) {
      throw new BatchDefinitionError(`${job.name}: invalid.maxRatio 는 0~1 이어야 합니다.`);
    }
  }
  if (job.maxRows !== undefined && !(Number.isInteger(job.maxRows) && job.maxRows > 0)) {
    throw new BatchDefinitionError(`${job.name}: maxRows 는 1 이상의 정수여야 합니다.`);
  }
  return job;
}
