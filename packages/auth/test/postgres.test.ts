/**
 * Postgres 저장소 실제 시험 (Docker 컨테이너). Docker 데몬이 없으면 건너뛴다.
 * 테이블은 db 기능 조각의 실제 마이그레이션(templates/features/db/files/drizzle)을 @wiax/dashboard-db 의 runMigrations 로 만든다.
 * 비밀번호는 이 시험에서 만든 무작위 값, 포트는 127.0.0.1 임의 포트, 끝나면 컨테이너를 지운다.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDatabase, recordAudit } from '@wiax/dashboard-db';
import { runMigrations } from '@wiax/dashboard-db/migrate';
import { auditEvents, sessions, users } from '@wiax/dashboard-db/schema';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth } from '../src/auth.ts';
import { sha256Hex } from '../src/crypto.ts';
import { postgresStore } from '../src/postgres.ts';
import type { LocalsUser } from '../src/types.ts';
import { Browser, CLIENT_ID, CLIENT_SECRET, mockGoogle, okResolve, type MockGoogle } from './helpers.ts';

const IMAGE = 'postgres:17-alpine';
const MIGRATIONS = fileURLToPath(new URL('../../../templates/features/db/files/drizzle', import.meta.url));

function docker(args: string[]) {
  return spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000 });
}
const hasDocker = docker(['info', '--format', '{{.ServerVersion}}']).status === 0;
const name = `wiax-auth-test-${randomBytes(4).toString('hex')}`;
const superSecret = randomBytes(18).toString('base64url');
let url = '';

async function waitReady(connectionString: string) {
  const until = Date.now() + 90_000;
  for (;;) {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: 2000 });
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query('select 1');
      await client.end();
      return;
    } catch (error) {
      await client.end().catch(() => {});
      if (Date.now() > until) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

describe.skipIf(!hasDocker)('Postgres 저장소 (Docker)', () => {
  let google: MockGoogle;
  let database: ReturnType<typeof createDatabase<{ users: typeof users; sessions: typeof sessions; auditEvents: typeof auditEvents }>>;

  beforeAll(async () => {
    const run = docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${superSecret}`, '-e', 'POSTGRES_DB=org_test', '-p', '127.0.0.1::5432', IMAGE]);
    if (run.status !== 0) throw new Error(`docker run 실패: ${run.stderr}`);
    const mapped = docker(['port', name, '5432/tcp']).stdout.trim().split('\n')[0] ?? '';
    url = `postgres://postgres:${superSecret}@127.0.0.1:${Number(mapped.split(':').at(-1))}/org_test`;
    await waitReady(url);
    expect(await runMigrations({ url, migrationsFolder: MIGRATIONS })).toEqual({ applied: 1, total: 1 });
    database = createDatabase({ url, schema: { users, sessions, auditEvents } });
    google = await mockGoogle();
  }, 180_000);

  afterAll(async () => {
    await database?.close();
    await google?.close();
    if (hasDocker) docker(['rm', '-f', name]);
  });

  const store = () => postgresStore({ db: () => database.db, users, sessions });

  it('upsertUser: 생성·sub 로 다시 찾기·이메일 소문자·ADMIN 부여·자동 강등 없음', async () => {
    const s = store();
    const now = new Date();
    const a = await s.upsertUser({ profile: { sub: 'sub-1', email: 'kim@example.com', name: '김' }, grantAdmin: false, now });
    expect(a).toMatchObject({ created: true, grantedAdmin: false, user: { email: 'kim@example.com', role: 'user', name: '김' } });
    const b = await s.upsertUser({ profile: { sub: 'sub-1', email: 'kim@example.com', name: '김철수' }, grantAdmin: true, now });
    expect(b).toMatchObject({ created: false, grantedAdmin: true, user: { id: a.user.id, role: 'admin', name: '김철수' } });
    const c = await s.upsertUser({ profile: { sub: 'sub-1', email: 'kim@example.com', name: '김철수' }, grantAdmin: false, now });
    expect(c.user.role).toBe('admin');
    expect(c.grantedAdmin).toBe(false);
    // DB CHECK: 대문자 이메일은 들어가지 않는다 (패키지는 언제나 소문자로 넘긴다)
    await expect(s.upsertUser({ profile: { sub: 'sub-x', email: 'Upper@example.com', name: null }, grantAdmin: false, now })).rejects.toThrow();
    const [row] = await database.db.select().from(users).where(eq(users.id, a.user.id));
    expect(row!.googleSub).toBe('sub-1');
    expect(row!.lastLoginAt).toBeInstanceOf(Date);
  });

  it('미리 넣어 둔 이메일 행(sub 없음)은 첫 로그인에서 연결, 다른 sub 가 오면 넘겨받고 역할·세션 초기화', async () => {
    const s = store();
    const now = new Date();
    const [pre] = await database.db.insert(users).values({ email: 'pre@example.com', role: 'admin' }).returning();
    const linked = await s.upsertUser({ profile: { sub: 'sub-pre', email: 'pre@example.com', name: null }, grantAdmin: false, now });
    expect(linked).toMatchObject({ created: false, replacedAccount: false, user: { id: pre!.id, role: 'admin' } });
    await s.createSession({ id: 'b'.repeat(64), userId: pre!.id, expiresAt: new Date(now.getTime() + 60_000), createdAt: now, lastSeenAt: now });
    const replaced = await s.upsertUser({ profile: { sub: 'sub-new', email: 'pre@example.com', name: null }, grantAdmin: false, now });
    expect(replaced).toMatchObject({ replacedAccount: true, user: { id: pre!.id, role: 'user' } });
    expect(await s.findSession('b'.repeat(64))).toBeNull();
  });

  it('세션: 해시 id 로 저장·조회·연장·삭제·만료 정리, 형식이 아니면 쿼리하지 않음', async () => {
    const s = store();
    const now = new Date();
    const { user } = await s.upsertUser({ profile: { sub: 'sub-s', email: 'sess@example.com', name: null }, grantAdmin: false, now });
    const id = sha256Hex('token-1');
    await s.createSession({ id, userId: user.id, expiresAt: new Date(now.getTime() + 60_000), createdAt: now, lastSeenAt: now });
    const found = await s.findSession(id);
    expect(found).toMatchObject({ session: { id, userId: user.id }, user: { id: user.id, email: 'sess@example.com', role: 'user' } });
    const later = new Date(now.getTime() + 120_000);
    await s.touchSession(id, { expiresAt: later, lastSeenAt: now });
    expect((await s.findSession(id))!.session.expiresAt.getTime()).toBe(later.getTime());
    expect(await s.findSession('not-a-hash')).toBeNull();
    expect(await s.getUser('not-a-uuid')).toBeNull();
    const expired = sha256Hex('token-2');
    await s.createSession({ id: expired, userId: user.id, expiresAt: new Date(now.getTime() - 1000), createdAt: now, lastSeenAt: now });
    expect(await s.deleteExpiredSessions(now)).toBe(1);
    await s.deleteSession(id);
    expect(await s.findSession(id)).toBeNull();
  });

  it('역할 변경 + recordAudit 같은 트랜잭션: 감사 실패면 역할도 되돌림', async () => {
    const s = store();
    const now = new Date();
    const { user } = await s.upsertUser({ profile: { sub: 'sub-r', email: 'role@example.com', name: null }, grantAdmin: false, now });
    const change = await s.setRole(user.id, 'admin', (tx, c) =>
      recordAudit(tx, { actorId: 'actor-1', action: 'role.change', entity: 'auth.users', entityId: c.after.id, before: { role: c.before.role }, after: { role: c.after.role } }),
    );
    expect(change).toMatchObject({ before: { role: 'user' }, after: { role: 'admin' } });
    const events = await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, user.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: 'actor-1', action: 'role.change', before: { role: 'user' }, after: { role: 'admin' } });

    await expect(
      s.setRole(user.id, 'user', async (tx, c) => {
        await recordAudit(tx, { actorId: 'actor-1', action: 'role.change', entity: 'auth.users', entityId: c.after.id });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect((await s.getUser(user.id))!.role).toBe('admin');
    expect(await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, user.id))).toHaveLength(1);
    expect(await s.setRole(crypto.randomUUID(), 'admin')).toBeNull();
  });

  it('전체 흐름: 모의 Google 로그인 → Postgres 세션(해시) → handle → 로그아웃', async () => {
    const auth = createAuth({
      store: store(),
      google: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, endpoints: google.endpoints },
      allowedDomains: 'example.com',
      adminEmails: 'flow-admin@example.com',
      basePath: '/feed',
      origin: 'https://dash.example.com',
      describeError: database.describe,
      logger: { info() {}, warn() {}, error() {} },
    });
    const browser = new Browser();
    const start = auth.startLogin(browser.event('https://dash.example.com/feed/login/google'));
    const p = new URL(start.headers.get('location')!).searchParams;
    const code = google.issueCode({
      claims: { sub: 'sub-flow', email: 'Flow-Admin@example.com', email_verified: true, hd: 'example.com', nonce: p.get('nonce')! },
      challenge: p.get('code_challenge')!,
      redirectUri: p.get('redirect_uri')!,
    });
    const cb = await auth.callback(browser.event(`https://dash.example.com/feed/login/google/callback?state=${p.get('state')}&code=${encodeURIComponent(code)}`));
    expect(cb.headers.get('location')).toBe('/feed/');
    const token = browser.jar.get('wiax_session')!;
    const rows = await database.db.select().from(sessions);
    expect(rows.some((r) => r.id === sha256Hex(token))).toBe(true);
    expect(rows.some((r) => r.id === token)).toBe(false);

    const locals: { user?: LocalsUser } = {};
    const res = await auth.handle({ event: browser.event('https://dash.example.com/feed/admin', { locals }), resolve: okResolve } as never);
    expect(res.status).toBe(200);
    expect(locals.user).toMatchObject({ email: 'flow-admin@example.com', role: 'admin' });

    await auth.logout(browser.event('https://dash.example.com/feed/logout', { method: 'POST', locals }));
    expect((await database.db.select().from(sessions)).some((r) => r.id === sha256Hex(token))).toBe(false);
  });
});
