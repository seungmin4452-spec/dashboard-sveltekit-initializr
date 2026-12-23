/**
 * @wiax/dashboard-batch/bigquery — BigQuery 원천 어댑터.
 *
 *   import { bigquerySource } from '@wiax/dashboard-batch/bigquery';
 *   source: () => bigquerySource({ query: 'SELECT month, target, actual FROM `proj.ds.sample`', projectId: process.env.BIGQUERY_PROJECT_ID })
 *
 * 인증: Application Default Credentials. 서비스 계정 파일 경로를 GOOGLE_APPLICATION_CREDENTIALS 로 주면
 * 라이브러리가 읽는다(이 어댑터는 경로·파일 내용을 읽거나 출력하지 않는다).
 * 앱 dependencies 에 `@google-cloud/bigquery` 가 있어야 한다(선택 peer).
 * 결과는 스트림(createQueryStream)으로 받아 행 단위로 내준다 — 큰 결과도 메모리에 다 올리지 않는다.
 */
import type { BatchSource, SourceRow } from './job.ts';

/** BigQuery 클라이언트 중 이 어댑터가 쓰는 부분 (시험에서 가짜로 바꿀 수 있게) */
export interface BigQueryClientLike {
  createQueryStream(options: {
    query: string;
    params?: Record<string, unknown>;
    location?: string;
    wrapIntegers?: boolean;
    jobTimeoutMs?: number;
  }): AsyncIterable<unknown>;
}

export interface BigQuerySourceOptions {
  /** 표준 SQL. 값은 문자열로 이어 붙이지 말고 params(@이름)로 넘긴다 */
  query: string;
  /** 쿼리 매개변수 (@이름 → 값) */
  params?: Record<string, unknown>;
  /** 쿼리 비용을 낼 GCP 프로젝트 (생략하면 자격 증명의 프로젝트) */
  projectId?: string;
  /** 데이터셋 위치 (예: asia-northeast3, US) */
  location?: string;
  /** 쿼리 작업 제한 시간 ms (기본 600000) */
  jobTimeoutMillis?: number;
  /** 시험용: 클라이언트를 직접 넘긴다 (없으면 @google-cloud/bigquery 로 만든다) */
  client?: BigQueryClientLike;
}

/** BigQuery 값 → 평범한 JS 값 (DATE·DATETIME·TIMESTAMP·TIME → 문자열, NUMERIC(Big) → 문자열, INT64 → 숫자 또는 문자열) */
export function normalizeBigQueryValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(normalizeBigQueryValue);
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
    // BigQueryDate·BigQueryDatetime·BigQueryTimestamp·BigQueryTime·BigQueryInt·Geography: { value }
    if (ctor && ctor.startsWith('BigQuery') && 'value' in value) return (value as { value: unknown }).value;
    if (ctor === 'Geography' && 'value' in value) return (value as { value: unknown }).value;
    // big.js (NUMERIC·BIGNUMERIC)
    if (ctor === 'Big' && typeof (value as { toFixed?: unknown }).toFixed === 'function') return String(value);
    if (ctor === 'Object' || ctor === undefined) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeBigQueryValue(v)]));
    }
    return String(value);
  }
  return value;
}

export function normalizeBigQueryRow(row: unknown): SourceRow {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return row as SourceRow;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, normalizeBigQueryValue(v)]));
}

async function defaultClient(projectId: string | undefined): Promise<BigQueryClientLike> {
  let mod: typeof import('@google-cloud/bigquery');
  try {
    mod = await import('@google-cloud/bigquery');
  } catch {
    throw new Error('@google-cloud/bigquery 를 불러오지 못했습니다. 앱 dependencies 에 넣었는지 확인하세요.');
  }
  return new mod.BigQuery(projectId ? { projectId } : {}) as unknown as BigQueryClientLike;
}

/** BigQuery 쿼리 결과를 원천으로 */
export function bigquerySource(options: BigQuerySourceOptions): BatchSource {
  if (!options.query?.trim()) throw new TypeError('bigquerySource: query 가 비었습니다.');
  return {
    kind: 'bigquery',
    async extract() {
      const client = options.client ?? (await defaultClient(options.projectId?.trim() || undefined));
      const stream = client.createQueryStream({
        query: options.query,
        ...(options.params ? { params: options.params } : {}),
        ...(options.location ? { location: options.location } : {}),
        // INT64 를 숫자로 (2^53 을 넘으면 라이브러리가 오류를 낸다 — 그런 열은 쿼리에서 STRING 으로 바꾼다)
        wrapIntegers: false,
        jobTimeoutMs: options.jobTimeoutMillis ?? 600_000,
      });
      return (async function* () {
        for await (const row of stream) yield normalizeBigQueryRow(row);
      })();
    },
  };
}
