import { SQL } from 'drizzle-orm';
import type { Database } from './connection.ts';

/**
 * core 의 `SourceResult`·`Source` 와 같은 모양(구조 타입). core 를 직접 가져오지 않아
 * core 버전이 올라가도 이 패키지가 함께 올라갈 필요가 없다. (시험에서 core 타입과 맞는지 확인한다)
 */
export interface SourceResult {
  rows: unknown[];
  origin: string;
  updated: string;
}

export interface Source {
  kind: string;
  read(table: string): Promise<SourceResult>;
}

/** core 의 `DatasetError` 생성자 모양. 앱이 core 에서 가져와 넘긴다(앱 안에 core 가 하나만 있어야 instanceof 가 맞다) */
export type DatasetErrorClass = new (status: number, message: string, options?: { cause?: unknown }) => Error;

/**
 * 데이터셋 테이블 하나를 읽는 방법.
 * - 문자열: 그대로 실행하는 SQL (사용자 입력을 이어 붙이지 않는다)
 * - Drizzle `sql` 조각: sql`select … from mart.sample`
 * - 함수: Drizzle 쿼리 빌더 등으로 행 배열을 돌려준다 — (db) => db.select().from(martSample)
 *
 * 참고: pg 는 numeric·bigint 를 문자열로, date·timestamp 를 Date 로 준다. 계약(core `num`·`key`)이 문자열 숫자는 받지만
 * Date 는 받지 않으므로 날짜는 SQL 에서 문자열로 바꾼다(예: to_char(month, 'YYYY-MM') as month).
 */
export type TableQuery<S extends Record<string, unknown> = Record<string, never>> =
  | string
  | SQL
  | ((db: Database<S>['db']) => PromiseLike<unknown[]>);

export interface PostgresSourceOptions<S extends Record<string, unknown>> {
  database: Database<S>;
  /** `import { DatasetError } from '@wiax/dashboard-core'` */
  DatasetError: DatasetErrorClass;
  /** 원천 테이블 이름(데이터셋 정의의 table, 생략 시 데이터셋 ID) → 쿼리 */
  tables: Record<string, TableQuery<S>>;
  /** 응답 meta.origin (기본 'postgres'). 호스트·DB 이름 같은 연결 정보는 넣지 않는다 */
  origin?: string;
  /**
   * 응답 meta.updated. 기본은 조회 시각. 행에 적재 시각이 있으면 그 값을 돌려준다
   * (예: (rows) => rows.map((r) => r.loaded_at).sort().at(-1)). undefined 면 조회 시각.
   */
  updated?: (table: string, rows: unknown[]) => string | undefined;
}

/**
 * Postgres 원천 어댑터. core `defineDashboard` 의 `source` 로 쓴다.
 *
 *   const source = postgresSource({
 *     database, DatasetError,
 *     tables: { sample: sql`select month, target, actual from mart.sample order by month` },
 *   });
 *
 * 오류: 응답 메시지는 일반 문구만(연결 실패 503, 조회 실패 502). 원인은 cause 에 `{ table, error }` 로 담되
 * error 는 연결 문자열·사용자·호스트를 가린 요약(SafeDbError)이다. 원래 오류 객체는 담지 않는다.
 */
export function postgresSource<S extends Record<string, unknown>>(options: PostgresSourceOptions<S>): Source {
  const { database, DatasetError, tables } = options;
  const origin = options.origin ?? 'postgres';
  return {
    kind: 'postgres',
    async read(table) {
      const query = Object.hasOwn(tables, table) ? tables[table] : undefined;
      if (query === undefined) throw new DatasetError(500, `postgres: '${table}' 테이블 쿼리가 정의되지 않았습니다.`);
      let rows: unknown;
      try {
        if (typeof query === 'string') rows = (await database.pool.query(query)).rows;
        else if (query instanceof SQL) rows = (await database.db.execute(query)).rows;
        else rows = await query(database.db);
      } catch (error) {
        const safe = database.describe(error);
        throw safe.connection
          ? new DatasetError(503, '데이터베이스에 연결하지 못했습니다.', { cause: { table, error: safe } })
          : new DatasetError(502, '데이터베이스 조회에 실패했습니다.', { cause: { table, error: safe } });
      }
      if (!Array.isArray(rows)) {
        throw new DatasetError(502, '데이터베이스 조회 결과 형식이 올바르지 않습니다.', { cause: { table } });
      }
      const updated = options.updated?.(table, rows) ?? new Date().toISOString();
      return { rows, origin, updated };
    },
  };
}
