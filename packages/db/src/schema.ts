/**
 * @wiax/dashboard-db/schema — 부서 앱이 함께 쓰는 Postgres 스키마(Drizzle 정의).
 *
 * 스키마 5개
 * - staging: 배치가 원천에서 막 가져온 행(검증 전·후 임시). 테이블은 앱이 정의한다.
 * - mart:    화면이 읽는 정리된 테이블. 배치가 통째로 교체한다. 테이블은 앱이 정의한다.
 * - app:     화면에서 입력·수정하는 업무 테이블. 테이블은 앱이 정의한다.
 * - auth:    로그인 사용자·세션 (auth 기능이 쓴다). 여기서 정의한다.
 * - audit:   감사 기록 (누가·언제·무엇을·전후 값, crud 기능이 쓴다). 여기서 정의한다.
 *
 * 앱의 `src/lib/server/db/schema.ts` 가 이 모듈을 다시 내보내고 자기 테이블을 더한다.
 * drizzle-kit 은 그 파일을 읽어 마이그레이션(drizzle/*.sql)을 만든다.
 * 이 파일을 바꾸는 것은 모든 부서의 DB 를 바꾸는 일이므로 0.x 에서도 minor(깨지는 변경)로 올린다.
 */
import { sql } from 'drizzle-orm';
import { bigint, check, index, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const stagingSchema = pgSchema('staging');
export const martSchema = pgSchema('mart');
export const appSchema = pgSchema('app');
export const authSchema = pgSchema('auth');
export const auditSchema = pgSchema('audit');

/** 스키마 이름 (drizzle.config 의 schemaFilter 등) */
export const SCHEMA_NAMES = ['staging', 'mart', 'app', 'auth', 'audit'] as const;

/** 역할. 새 역할을 더하면 users_role_check 도 함께 바뀐다(마이그레이션 필요) */
export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * auth.users — 로그인한 사용자. 이메일은 소문자로 저장한다(check).
 * role 은 로그인할 때 auth 기능이 정한다(ADMIN_EMAILS 에 있으면 admin).
 */
export const users = authSchema.table(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    name: text('name'),
    /** Google 계정 고유 ID(sub). 이메일이 바뀌어도 같은 사람을 찾을 때 쓴다 */
    googleSub: text('google_sub').unique(),
    role: text('role', { enum: ROLES }).notNull().default('user'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastLoginAt: timestamptz('last_login_at'),
  },
  (t) => [
    check('users_email_lower_check', sql`${t.email} = lower(${t.email})`),
    check('users_role_check', sql`${t.role} in (${sql.raw(ROLES.map((r) => `'${r}'`).join(', '))})`),
  ],
);

/**
 * auth.sessions — 로그인 세션. id 는 쿠키 토큰 그대로가 아니라 토큰의 해시(예: sha256 hex)다.
 * DB 가 새어도 세션 쿠키를 만들 수 없게 한다. 사용자가 지워지면 세션도 지워진다.
 */
export const sessions = authSchema.table(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    /** 마지막으로 확인한 시각 (만료 연장·비활성 정리에 쓴다) */
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId), index('sessions_expires_at_idx').on(t.expiresAt)],
);

/**
 * audit.events — 감사 기록. 지우거나 고치지 않고 쌓기만 한다.
 * actor_id 는 사용자 id(문자열) 또는 'batch' 같은 시스템 이름. 사용자가 지워져도 기록이 남도록 외래 키를 두지 않는다.
 * before/after 는 바뀐 행의 전후 값(JSON). 비밀값·토큰은 넣지 않는다.
 */
export const auditEvents = auditSchema.table(
  'events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    at: timestamptz('at').notNull().defaultNow(),
    actorId: text('actor_id'),
    /** 예: create · update · delete · login · batch.replace */
    action: text('action').notNull(),
    /** 대상 테이블·종류. 예: app.kpi_targets */
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
  },
  (t) => [index('events_entity_idx').on(t.entity, t.entityId), index('events_at_idx').on(t.at)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type AuditEvent = typeof auditEvents.$inferSelect;
