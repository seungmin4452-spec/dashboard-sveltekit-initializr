import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit 설정.
 *   pnpm db:generate   스키마(src/lib/server/db/schema.ts)가 바뀐 만큼 drizzle/ 에 새 마이그레이션 SQL 을 만든다 (DB 연결 불필요)
 *   pnpm db:migrate    drizzle/ 의 마이그레이션을 DATABASE_URL 에 적용한다 (CI 배포 직전 작업. 로컬은 Docker Postgres 로)
 *
 * 조직 DB(__ORG_DB__)는 DB 관리자가 만든다. 마이그레이션은 그 안에 스키마·테이블만 만든다.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/server/db/schema.ts',
  out: './drizzle',
  schemaFilter: ['staging', 'mart', 'app', 'auth', 'audit'],
  // 적용 기록 위치 (@wiax/dashboard-db 의 wiax-db-migrate 와 같아야 한다)
  migrations: { schema: 'drizzle', table: '__drizzle_migrations' },
  // generate 에는 쓰지 않는다. drizzle-kit studio 등을 쓸 때만 필요
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
