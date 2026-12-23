/**
 * @wiax/dashboard-db/migrate — 마이그레이션 실행 도우미.
 *
 * CI 배포 직전 작업(`pnpm db:migrate` → bin `wiax-db-migrate`)에서만 부른다. 앱 시작 때 자동으로 부르지 않는다.
 * - 조직 DB 는 DB 관리자가 만든다. 여기서는 DB 를 만들지 않고, 그 안의 스키마·테이블만 만든다.
 * - 동시에 두 파이프라인이 돌아도 한쪽만 적용하도록 Postgres advisory lock 을 잡는다.
 * - 적용 기록은 Drizzle 기본 위치 `drizzle.__drizzle_migrations` 에 남는다. 이미 적용된 것은 건너뛴다(두 번 돌려도 안전).
 * - 오류 메시지는 연결 정보를 가린 요약(SafeDbError)만 담는다.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { connectionSecrets, DatabaseConfigError, safeDbError, type SafeDbError } from './errors.ts';

export interface MigrateOptions {
  /** 연결 문자열. 생략하면 `process.env.DATABASE_URL` */
  url?: string;
  /** drizzle-kit generate 가 만든 폴더 (기본 drizzle, 실행 폴더 기준) */
  migrationsFolder?: string;
  /** 동시 실행 방지 advisory lock 키 (기본: 고정 값) */
  lockKey?: number;
  /** 잠금을 기다리는 최대 시간 ms (기본 60000) */
  lockTimeoutMillis?: number;
  /** 진행 상황 한 줄 출력 (기본: 출력 없음) */
  log?: (line: string) => void;
}

export interface MigrateResult {
  /** 이번에 새로 적용한 마이그레이션 수 */
  applied: number;
  /** 적용 기록 전체 수 */
  total: number;
}

/** 마이그레이션 실패. message 와 detail 에 연결 정보가 없다 */
export class MigrationError extends Error {
  detail?: SafeDbError;
  constructor(message: string, detail?: SafeDbError) {
    super(detail ? `${message} (${detail.code ?? detail.name}: ${detail.message})` : message);
    this.name = 'MigrationError';
    this.detail = detail;
  }
}

/** 'wiax-db-migrate' 를 나타내는 고정 키 (pg_advisory_lock 은 bigint 를 받는다) */
export const DEFAULT_LOCK_KEY = 72_017_431_903;

const MIGRATIONS_SCHEMA = 'drizzle';
const MIGRATIONS_TABLE = '__drizzle_migrations';

async function countApplied(client: pg.Client): Promise<number> {
  const exists = await client.query<{ t: string | null }>(`select to_regclass('${MIGRATIONS_SCHEMA}.${MIGRATIONS_TABLE}') as t`);
  if (!exists.rows[0]?.t) return 0;
  const r = await client.query<{ n: number }>(`select count(*)::int as n from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`);
  return r.rows[0]?.n ?? 0;
}

export async function runMigrations(options: MigrateOptions = {}): Promise<MigrateResult> {
  const url = (options.url ?? process.env.DATABASE_URL ?? '').trim();
  if (!url) throw new MigrationError(new DatabaseConfigError().message);
  const folder = options.migrationsFolder ?? 'drizzle';
  if (!existsSync(join(folder, 'meta', '_journal.json'))) {
    throw new MigrationError(`마이그레이션 폴더에 meta/_journal.json 이 없습니다: ${folder} (pnpm db:generate 로 만드세요)`);
  }
  const log = options.log ?? (() => {});
  const secrets = connectionSecrets(url);
  const describe = (error: unknown) => safeDbError(error, secrets);

  let client: pg.Client;
  try {
    client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000, application_name: 'wiax-db-migrate' });
  } catch (error) {
    throw new MigrationError('DB 연결 설정이 올바르지 않습니다.', describe(error));
  }
  // 연결이 끊겨도 프로세스가 죽지 않게 (오류는 아래 쿼리에서 드러난다)
  client.on('error', () => {});
  try {
    await client.connect();
  } catch (error) {
    throw new MigrationError('DB 에 연결하지 못했습니다.', describe(error));
  }

  const lockKey = options.lockKey ?? DEFAULT_LOCK_KEY;
  let locked = false;
  try {
    await client.query(`set lock_timeout = ${Math.max(1, Math.floor(options.lockTimeoutMillis ?? 60_000))}`);
    log('마이그레이션 잠금을 기다립니다…');
    await client.query('select pg_advisory_lock($1)', [lockKey]);
    locked = true;
    const before = await countApplied(client);
    await migrate(drizzle({ client }), {
      migrationsFolder: folder,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
    const total = await countApplied(client);
    const result = { applied: total - before, total };
    log(`마이그레이션 완료: 새로 적용 ${result.applied}개 (적용 기록 ${result.total}개)`);
    return result;
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    throw new MigrationError('마이그레이션에 실패했습니다. 이번 실행의 변경은 하나의 트랜잭션이라 함께 취소됩니다.', describe(error));
  } finally {
    if (locked) await client.query('select pg_advisory_unlock($1)', [lockKey]).catch(() => {});
    await client.end().catch(() => {});
  }
}
