import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { connectionSecrets, DatabaseConfigError, safeDbError, type SafeDbError } from './errors.ts';

export interface DatabaseOptions<S extends Record<string, unknown>> {
  /** 연결 문자열. 생략하면 처음 쓸 때 `process.env.DATABASE_URL` 을 읽는다 */
  url?: string;
  /** Drizzle 스키마(관계형 쿼리 `db.query.*` 에 쓴다). 앱의 schema 모듈 전체를 넘긴다 */
  schema?: S;
  /** 커넥션 풀 최대 연결 수 (기본 10) */
  max?: number;
  /** 연결을 얻을 때까지 기다리는 시간 ms (기본 5000) */
  connectionTimeoutMillis?: number;
  /** 쓰지 않는 연결을 닫는 시간 ms (기본 30000) */
  idleTimeoutMillis?: number;
  /** 쿼리 하나의 서버 쪽 제한 시간 ms (기본 30000, 0 이면 제한 없음) */
  statementTimeoutMillis?: number;
  /** pg_stat_activity 에 보이는 이름 (기본 wiax-dashboard) */
  applicationName?: string;
  /**
   * 쉬고 있던 연결에서 난 오류(DB 재시작 등). 기본은 console.error 로 가린 요약 한 줄.
   * 이 처리가 없으면 Node 프로세스가 죽는다.
   */
  onError?: (error: SafeDbError) => void;
}

export interface Database<S extends Record<string, unknown> = Record<string, never>> {
  /** node-postgres 커넥션 풀 (처음 쓸 때 만든다. DATABASE_URL 이 없으면 DatabaseConfigError) */
  readonly pool: pg.Pool;
  /** Drizzle 인스턴스 (같은 풀을 쓴다) */
  readonly db: NodePgDatabase<S> & { $client: pg.Pool };
  /** DATABASE_URL(또는 url)이 있는지. 연결 가능 여부는 확인하지 않는다 */
  readonly configured: boolean;
  /** 오류 요약에서 가릴 값들 (연결 문자열·사용자·비밀번호) */
  secrets(): string[];
  /** 오류를 로그용 요약으로 (연결 정보를 가린다) */
  describe(error: unknown): SafeDbError;
  /** 풀을 닫는다. 다시 쓰면 새 풀을 만든다 */
  close(): Promise<void>;
}

/**
 * Postgres 연결. 풀은 처음 쓸 때 만들므로 DATABASE_URL 없이도 앱이 빌드·시작된다
 * (DB 를 쓰는 화면만 오류를 낸다). 앱 시작 때 마이그레이션을 돌리지 않는다 — 마이그레이션은 CI 배포 직전에만.
 *
 *   export const database = createDatabase({ schema });
 *   const rows = await database.db.select().from(users);
 */
export function createDatabase<S extends Record<string, unknown> = Record<string, never>>(
  options: DatabaseOptions<S> = {},
): Database<S> {
  let pool: pg.Pool | undefined;
  let db: (NodePgDatabase<S> & { $client: pg.Pool }) | undefined;
  const url = () => (options.url ?? process.env.DATABASE_URL ?? '').trim();
  const secrets = () => connectionSecrets(url() || undefined);
  const describe = (error: unknown) => safeDbError(error, secrets());

  function getPool(): pg.Pool {
    if (pool) return pool;
    const connectionString = url();
    if (!connectionString) throw new DatabaseConfigError();
    const created = new pg.Pool({
      connectionString,
      max: options.max ?? 10,
      connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5000,
      idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
      statement_timeout: options.statementTimeoutMillis ?? 30_000,
      application_name: options.applicationName ?? 'wiax-dashboard',
    });
    const onError = options.onError ?? ((e: SafeDbError) => console.error('[db] 쉬던 연결 오류', JSON.stringify(e)));
    created.on('error', (error) => onError(describe(error)));
    pool = created;
    return created;
  }

  return {
    get pool() {
      return getPool();
    },
    get db() {
      if (db) return db;
      const client = getPool();
      db = drizzle({ client, ...(options.schema ? { schema: options.schema } : {}) }) as NodePgDatabase<S> & {
        $client: pg.Pool;
      };
      return db;
    },
    get configured() {
      return url().length > 0;
    },
    secrets,
    describe,
    async close() {
      const current = pool;
      pool = undefined;
      db = undefined;
      await current?.end();
    },
  };
}
