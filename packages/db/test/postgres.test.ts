/**
 * 실제 Postgres(Docker 컨테이너) 시험. Docker 데몬이 없으면 건너뛴다.
 * - 빈 포트(127.0.0.1 임의 포트), 비밀번호는 이 시험 안에서 만든 무작위 값, 끝나면 컨테이너를 지운다.
 * - 마이그레이션은 db 기능 조각의 실제 파일(templates/features/db/files/drizzle)을 쓴다.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatasetError } from '@wiax/dashboard-core';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordAudit } from '../src/audit.ts';
import { createDatabase } from '../src/connection.ts';
import { MigrationError, runMigrations } from '../src/migrate.ts';
import { auditEvents, sessions, users } from '../src/schema.ts';
import { postgresSource } from '../src/source.ts';

const IMAGE = 'postgres:17-alpine';
const MIGRATIONS = fileURLToPath(new URL('../../../templates/features/db/files/drizzle', import.meta.url));
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function docker(args: string[]) {
  return spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000 });
}
const hasDocker = docker(['info', '--format', '{{.ServerVersion}}']).status === 0;

const name = `wiax-db-test-${randomBytes(4).toString('hex')}`;
const superSecret = randomBytes(18).toString('base64url');
// 앱 계정 비밀번호: URL 인코딩이 필요한 문자를 섞는다
const ownerSecret = `${randomBytes(12).toString('base64url')}@:/#?`;
let port = 0;
let adminUrl = '';
let ownerUrl = '';

async function waitReady(url: string) {
  const until = Date.now() + 90_000;
  for (;;) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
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

async function adminQuery<T extends pg.QueryResultRow>(text: string, values?: unknown[]): Promise<T[]> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return (await client.query<T>(text, values)).rows;
  } finally {
    await client.end();
  }
}

describe.skipIf(!hasDocker)('Postgres (Docker)', () => {
  beforeAll(async () => {
    const run = docker([
      'run', '-d', '--rm', '--name', name,
      '-e', `POSTGRES_PASSWORD=${superSecret}`,
      '-e', 'POSTGRES_DB=org_test',
      '-p', '127.0.0.1::5432',
      IMAGE,
    ]);
    if (run.status !== 0) throw new Error(`docker run 실패: ${run.stderr}`);
    const mapped = docker(['port', name, '5432/tcp']).stdout.trim().split('\n')[0] ?? '';
    port = Number(mapped.split(':').at(-1));
    adminUrl = `postgres://postgres:${superSecret}@127.0.0.1:${port}/org_test`;
    await waitReady(adminUrl);
    // DB 관리자가 하는 일: 조직 DB 와 앱 계정을 만들고 그 DB 에 CREATE 권한을 준다 (앱은 DB 를 만들지 않는다)
    await adminQuery(`create role app_owner login password '${ownerSecret.replace(/'/g, "''")}'`);
    await adminQuery('grant create on database org_test to app_owner');
    ownerUrl = `postgres://app_owner:${encodeURIComponent(ownerSecret)}@127.0.0.1:${port}/org_test`;
  }, 180_000);

  afterAll(() => {
    if (hasDocker) docker(['rm', '-f', name]);
  });

  it('마이그레이션: 스키마 5개·테이블 6개를 만들고, 두 번 돌려도 안전하다', async () => {
    const logs: string[] = [];
    const first = await runMigrations({ url: ownerUrl, migrationsFolder: MIGRATIONS, log: (l) => logs.push(l) });
    expect(first).toEqual({ applied: 1, total: 1 });
    const second = await runMigrations({ url: ownerUrl, migrationsFolder: MIGRATIONS });
    expect(second).toEqual({ applied: 0, total: 1 });

    const schemas = await adminQuery<{ nspname: string }>(
      "select nspname from pg_namespace where nspname in ('staging','mart','app','auth','audit','drizzle') order by nspname",
    );
    expect(schemas.map((r) => r.nspname)).toEqual(['app', 'audit', 'auth', 'drizzle', 'mart', 'staging']);
    const tables = await adminQuery<{ t: string }>(
      "select table_schema || '.' || table_name as t from information_schema.tables where table_schema in ('staging','mart','app','auth','audit') order by 1",
    );
    expect(tables.map((r) => r.t)).toEqual(['app.kpi_targets', 'audit.events', 'auth.sessions', 'auth.users', 'mart.sample', 'staging.sample']);
    expect(logs.join('\n')).not.toContain(ownerSecret);
  }, 60_000);

  it('동시에 두 번 실행해도 한쪽만 적용한다 (advisory lock)', async () => {
    const results = await Promise.all([
      runMigrations({ url: ownerUrl, migrationsFolder: MIGRATIONS }),
      runMigrations({ url: ownerUrl, migrationsFolder: MIGRATIONS }),
    ]);
    expect(results.map((r) => r.applied)).toEqual([0, 0]);
  }, 60_000);

  it('auth·audit 테이블 제약: 이메일 소문자·역할·세션 cascade, 감사 기록', async () => {
    const database = createDatabase({ url: ownerUrl, schema: { users, sessions, auditEvents } });
    try {
      const { db } = database;
      const [u] = await db.insert(users).values({ email: 'kim@example.com', name: '김' }).returning();
      expect(u!.role).toBe('user');
      await expect(db.insert(users).values({ email: 'Upper@example.com' })).rejects.toThrow();
      await expect(db.insert(users).values({ email: 'x@example.com', role: 'root' as 'user' })).rejects.toThrow();
      await db.insert(sessions).values({ id: 'a'.repeat(64), userId: u!.id, expiresAt: new Date(Date.now() + 3600_000) });
      await db.transaction(async (tx) => {
        await tx.update(users).set({ role: 'admin' }).where(eq(users.id, u!.id));
        await recordAudit(tx, { actorId: u!.id, action: 'update', entity: 'auth.users', entityId: u!.id, before: { role: 'user' }, after: { role: 'admin' } });
      });
      const [ev] = await db.select().from(auditEvents);
      expect(ev).toMatchObject({ actorId: u!.id, action: 'update', entity: 'auth.users', before: { role: 'user' }, after: { role: 'admin' } });
      await db.delete(users).where(eq(users.id, u!.id));
      expect(await db.select().from(sessions)).toHaveLength(0);
      // 트랜잭션이 실패하면 감사 기록도 남지 않는다
      await expect(
        db.transaction(async (tx) => {
          await recordAudit(tx, { actorId: 'u', action: 'update', entity: 'app.x' });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await db.select().from(auditEvents)).toHaveLength(1);
    } finally {
      await database.close();
    }
  }, 60_000);

  it('postgresSource: mart 행을 데이터셋으로, 조회 실패는 502', async () => {
    await adminQuery("insert into mart.sample (month, target, actual) values ('2026-02', 120, 130.5), ('2026-01', 100, 90)");
    const database = createDatabase({ url: ownerUrl });
    try {
      const source = postgresSource({
        database,
        DatasetError,
        tables: {
          sample: sql`select month, target, actual from mart.sample order by month`,
          text: 'select month from mart.sample order by month',
          broken: 'select * from mart.nothing',
          brokenSql: sql`select * from mart.nothing where month = ${'비공개-값'}`,
        },
      });
      const r = await source.read('sample');
      expect(r.rows).toEqual([
        { month: '2026-01', target: '100.00', actual: '90.00' },
        { month: '2026-02', target: '120.00', actual: '130.50' },
      ]);
      expect((await source.read('text')).rows).toHaveLength(2);
      const e = (await source.read('broken').catch((x: unknown) => x)) as DatasetError;
      expect(e).toBeInstanceOf(DatasetError);
      expect(e.status).toBe(502);
      expect(e.cause).toMatchObject({ table: 'broken', error: { code: '42P01', connection: false } });
      const e2 = (await source.read('brokenSql').catch((x: unknown) => x)) as DatasetError;
      expect(e2.status).toBe(502);
      expect(e2.cause).toMatchObject({ table: 'brokenSql', error: { code: '42P01', connection: false } });
      expect(JSON.stringify(e2.cause)).not.toContain('비공개-값');
    } finally {
      await database.close();
    }
  }, 60_000);

  it('잘못된 비밀번호·닫힌 포트: 503, 메시지·cause 에 비밀번호·호스트·사용자 없음', async () => {
    const wrong = `wrong-${randomBytes(8).toString('hex')}`;
    const cases = [
      `postgres://app_owner:${wrong}@127.0.0.1:${port}/org_test`,
      `postgres://app_owner:${wrong}@127.0.0.1:1/org_test`,
      `postgres://app_owner:${wrong}@[bad/org_test`,
    ];
    for (const url of cases) {
      const database = createDatabase({ url, connectionTimeoutMillis: 3000 });
      const source = postgresSource({
        database,
        DatasetError,
        tables: { x: 'select 1', y: sql`select ${'값'}::text as v`, z: (db) => db.select().from(users) },
      });
      for (const t of ['y', 'z']) {
        const e2 = (await source.read(t).catch((x: unknown) => x)) as DatasetError;
        expect(e2.status).toBe(503);
        expect(JSON.stringify(e2.cause)).not.toContain(wrong);
        expect(JSON.stringify(e2.cause)).not.toMatch(/select/i);
      }
      const e = (await source.read('x').catch((x: unknown) => x)) as DatasetError;
      await database.close().catch(() => {});
      expect(e).toBeInstanceOf(DatasetError);
      expect(e.status).toBe(503);
      expect(e.message).toBe('데이터베이스에 연결하지 못했습니다.');
      const dump = `${e.message} ${JSON.stringify(e.cause)}`;
      expect(dump).not.toContain(wrong);
      expect(dump).not.toContain('app_owner');
      expect(dump).not.toContain('127.0.0.1');
    }
  }, 60_000);

  it('runMigrations 실패 메시지에 비밀번호가 없다', async () => {
    const wrong = `wrong-${randomBytes(8).toString('hex')}`;
    const e = (await runMigrations({ url: `postgres://app_owner:${wrong}@127.0.0.1:${port}/org_test`, migrationsFolder: MIGRATIONS }).catch(
      (x: unknown) => x,
    )) as MigrationError;
    expect(e).toBeInstanceOf(MigrationError);
    expect(e.message).toContain('28P01');
    expect(e.message).not.toContain(wrong);
    expect(e.message).not.toContain('app_owner');
    await expect(runMigrations({ url: '', migrationsFolder: MIGRATIONS })).rejects.toThrow(/DATABASE_URL/);
    await expect(runMigrations({ url: ownerUrl, migrationsFolder: join(tmpdir(), 'no-such-folder') })).rejects.toThrow(/_journal/);
  }, 60_000);

  it('CLI(wiax-db-migrate): 성공 0, 실패 1, 출력에 연결 정보 없음', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'wiax-db-cli-'));
    try {
      cpSync(MIGRATIONS, join(cwd, 'drizzle'), { recursive: true });
      const ok = spawnSync(process.execPath, [CLI], { cwd, encoding: 'utf8', env: { ...process.env, DATABASE_URL: ownerUrl } });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain('새로 적용 0개');
      expect(ok.stdout + ok.stderr).not.toContain(ownerSecret);
      const wrong = `wrong-${randomBytes(8).toString('hex')}`;
      const bad = spawnSync(process.execPath, [CLI], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: `postgres://app_owner:${wrong}@127.0.0.1:${port}/org_test` },
      });
      expect(bad.status).toBe(1);
      expect(bad.stdout + bad.stderr).not.toContain(wrong);
      const none = spawnSync(process.execPath, [CLI], { cwd, encoding: 'utf8', env: { ...process.env, DATABASE_URL: '' } });
      expect(none.status).toBe(1);
      expect(none.stderr).toContain('DATABASE_URL');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 60_000);
});
