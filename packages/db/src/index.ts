/**
 * @wiax/dashboard-db (서버 전용: pg 로 DB 에 연결한다. 화면 코드에서 가져오지 않는다)
 *
 *   import { createDatabase, postgresSource, recordAudit } from '@wiax/dashboard-db';
 *   import { users, sessions, auditEvents, martSchema } from '@wiax/dashboard-db/schema';
 *   import { runMigrations } from '@wiax/dashboard-db/migrate';   // CI 의 pnpm db:migrate 전용
 *
 * - createDatabase: DATABASE_URL 커넥션 풀 + Drizzle (처음 쓸 때 연결, 앱 시작 때 마이그레이션 없음)
 * - postgresSource: core defineDashboard 의 원천 어댑터 (쿼리 결과 → 데이터셋 행)
 * - recordAudit: audit.events 감사 기록 (바꾸는 쿼리와 같은 트랜잭션에서)
 * - safeDbError: 오류를 연결 정보 없는 로그용 요약으로
 */
export { recordAudit } from './audit.ts';
export type { AuditEntry, AuditWriter } from './audit.ts';
export { createDatabase } from './connection.ts';
export type { Database, DatabaseOptions } from './connection.ts';
export {
  connectionSecrets,
  DatabaseConfigError,
  isConnectionError,
  redactConnection,
  safeDbError,
  unwrapDbError,
} from './errors.ts';
export type { SafeDbError } from './errors.ts';
export { postgresSource } from './source.ts';
export type { DatasetErrorClass, PostgresSourceOptions, Source, SourceResult, TableQuery } from './source.ts';
export * from './schema.ts';
