/**
 * DB 스키마 (Drizzle). drizzle-kit 이 이 파일을 읽어 drizzle/ 에 마이그레이션 SQL 을 만든다.
 *
 * - 공용 스키마(@wiax/dashboard-db/schema): staging·mart·app·auth·audit 스키마와
 *   auth.users·auth.sessions(로그인), audit.events(감사 기록). 공용 테이블은 여기서 고치지 않는다.
 * - 아래는 이 앱의 예시 테이블 (예시 데이터셋 sample: 월별 목표 대비 실적).
 *   staging.sample → (배치가 검증 후) mart.sample 교체 → 화면은 mart 만 읽는다. app 은 화면에서 입력하는 값.
 *
 * 테이블을 바꾸면: pnpm db:generate → 새 drizzle/NNNN_*.sql 을 검토해 커밋 → CI 배포 직전 작업이 pnpm db:migrate 로 적용.
 * 이미 적용된 마이그레이션 파일은 고치지 않는다(새 파일로 바꾼다).
 */
import { sql } from 'drizzle-orm';
import { check, integer, numeric, text, timestamp } from 'drizzle-orm/pg-core';
import { appSchema, martSchema, stagingSchema } from '@wiax/dashboard-db/schema';

export * from '@wiax/dashboard-db/schema';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
/** 금액·수량 (pg 는 numeric 을 문자열로 준다. 계약의 num 이 숫자로 바꾼다) */
const amount = (name: string) => numeric(name, { precision: 14, scale: 2 });

/** staging.sample — 배치가 원천에서 막 가져온 행 (COPY 로 통째로 넣고 검증 후 mart 로 옮긴다) */
export const stagingSample = stagingSchema.table('sample', {
  month: text('month').notNull(),
  target: amount('target'),
  actual: amount('actual'),
  loadedAt: timestamptz('loaded_at').notNull().defaultNow(),
});

/** mart.sample — 화면(데이터셋 sample)이 읽는 테이블. 배치가 한 트랜잭션에서 통째로 교체한다 */
export const martSample = martSchema.table(
  'sample',
  {
    /** 기준월 YYYY-MM */
    month: text('month').primaryKey(),
    target: amount('target').notNull(),
    actual: amount('actual').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [check('sample_month_check', sql`${t.month} ~ '^[0-9]{4}-[0-9]{2}$'`)],
);

/**
 * app.kpi_targets — 화면에서 입력하는 월별 목표. version 은 저장할 때마다 1씩 올려
 * 다른 사람이 먼저 고친 것을 덮어쓰지 않게 한다(버전 확인). 바뀐 내용은 audit.events 에 남긴다.
 */
export const kpiTargets = appSchema.table(
  'kpi_targets',
  {
    month: text('month').primaryKey(),
    target: amount('target').notNull(),
    note: text('note'),
    version: integer('version').notNull().default(1),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    /** 마지막으로 고친 사용자 id (이메일이 아니라 auth.users.id) */
    updatedBy: text('updated_by'),
  },
  (t) => [check('kpi_targets_month_check', sql`${t.month} ~ '^[0-9]{4}-[0-9]{2}$'`)],
);

export type MartSampleRow = typeof martSample.$inferSelect;
export type KpiTarget = typeof kpiTargets.$inferSelect;
