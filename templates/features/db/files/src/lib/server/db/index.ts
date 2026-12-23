/**
 * DB 연결 (서버 전용). DATABASE_URL 로 커넥션 풀을 만든다 — 처음 쓸 때 연결하므로 값이 없어도 앱은 뜬다.
 * 앱 시작 때 마이그레이션을 돌리지 않는다. 마이그레이션은 CI 배포 직전 작업(pnpm db:migrate)에서만.
 *
 *   import { database } from '#lib/server/db/index.ts';
 *   import { kpiTargets } from '#lib/server/db/schema.ts';
 *   const rows = await database.db.select().from(kpiTargets);
 *
 * 오류를 로그에 남길 때는 원래 오류 대신 database.describe(error)(연결 정보를 가린 요약)를 쓴다.
 */
import { createDatabase } from '@wiax/dashboard-db';
import * as schema from './schema.ts';

export const database = createDatabase({ schema, applicationName: '__DASH_SLUG__-dashboard' });

// node build 가 종료 신호를 받으면 풀을 닫는다(쉬는 연결 때문에 종료가 늦어지지 않게)
process.once('sveltekit:shutdown', () => {
  void database.close();
});
