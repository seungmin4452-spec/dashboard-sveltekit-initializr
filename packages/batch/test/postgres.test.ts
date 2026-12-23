/**
 * 실제 Postgres(Docker 컨테이너) 시험: COPY·mart 교체·advisory lock 경합·롤백·감사 기록.
 * Docker 데몬이 없으면 건너뛴다. 127.0.0.1 임의 포트, 비밀번호는 이 시험 안에서 만든 무작위 값, 끝나면 컨테이너를 지운다.
 * 테이블은 db 기능 조각의 실제 마이그레이션(templates/features/db/files/drizzle)으로 만든다
 * (staging.sample · mart.sample · audit.events).
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { recordAudit } from '@wiax/dashboard-db';
import { runMigrations } from '@wiax/dashboard-db/migrate';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineJob, type BatchSource } from '../src/job.ts';
import { lockKeys } from '../src/lock.ts';
import { runJob, type BatchAuditEntry, type RunOptions } from '../src/pipeline.ts';
import { envSecrets } from '../src/redact.ts';
import { collectLog, goodRows, sample } from './fake.ts';

const IMAGE = 'postgres:17-alpine';
const MIGRATIONS = fileURLToPath(new URL('../../../templates/features/db/files/drizzle', import.meta.url));

function docker(args: string[]) {
  return spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000 });
}
const hasDocker = docker(['info', '--format', '{{.ServerVersion}}']).status === 0;

const name = `wiax-batch-test-${randomBytes(4).toString('hex')}`;
const superSecret = randomBytes(18).toString('base64url');
let url = '';
let pool: pg.Pool;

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

async function rows<T extends pg.QueryResultRow>(text: string): Promise<T[]> {
  return (await pool.query<T>(text)).rows;
}

const source = (data: unknown[]): BatchSource => ({ kind: 'test', extract: () => data as Record<string, unknown>[] });
const sampleJob = (data: unknown[] | BatchSource, extra: object = {}) =>
  defineJob({
    name: 'pg-sample',
    source: Array.isArray(data) ? source(data) : data,
    contract: sample,
    staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
    mart: { table: 'mart.sample' },
    ...extra,
  });

function options(log = collectLog()): RunOptions<pg.PoolClient> {
  return {
    connect: () => pool.connect(),
    // 앱 조각과 같은 연결: recordAudit(drizzle({ client }), entry)
    audit: (entry: BatchAuditEntry, client) => recordAudit(drizzle({ client }), entry),
    log: log.log,
    secrets: [...envSecrets({ DATABASE_URL: url })],
  };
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
    const port = Number(mapped.split(':').at(-1));
    url = `postgres://postgres:${superSecret}@127.0.0.1:${port}/org_test`;
    await waitReady(url);
    await runMigrations({ url, migrationsFolder: MIGRATIONS });
    pool = new pg.Pool({ connectionString: url, max: 5 });
  }, 180_000);

  afterAll(async () => {
    await pool?.end().catch(() => {});
    if (hasDocker) docker(['rm', '-f', name]);
  });

  it('COPY → mart 교체 → 감사 기록 batch.run', async () => {
    const result = await runJob(sampleJob(goodRows), options());
    expect(result).toMatchObject({ status: 'success', loaded: 3, replaced: 3 });
    expect(await rows('select month, target::float8 as target, actual::float8 as actual from mart.sample order by month')).toEqual([
      { month: '2026-01', target: 100, actual: 90 },
      { month: '2026-02', target: 120, actual: 130.5 },
      { month: '2026-03', target: 110, actual: 99 },
    ]);
    expect(await rows('select count(*)::int as n from staging.sample')).toEqual([{ n: 3 }]);
    const [ev] = await rows<{ action: string; actor_id: string; entity: string; entity_id: string; after: Record<string, unknown> }>(
      "select action, actor_id, entity, entity_id, after from audit.events where action like 'batch.%' order by id desc limit 1",
    );
    expect(ev).toMatchObject({ action: 'batch.run', actor_id: 'batch', entity: 'mart.sample', entity_id: 'pg-sample' });
    expect(ev!.after).toMatchObject({ total: 3, loaded: 3, replaced: 3, source: 'test' });
  }, 60_000);

  it('다시 실행하면 통째로 교체한다 (이전 행은 사라짐)', async () => {
    const result = await runJob(sampleJob([{ month: '2027-01', target: 1, actual: 2 }]), options());
    expect(result.status).toBe('success');
    expect(await rows('select month from mart.sample')).toEqual([{ month: '2027-01' }]);
  }, 60_000);

  it('롤백: mart 제약 위반(NOT NULL)이면 staging·mart 모두 이전 그대로, 감사 기록 batch.fail', async () => {
    const before = await rows('select month from mart.sample order by month');
    const stagingBefore = await rows('select month from staging.sample order by month');
    const log = collectLog();
    // num 은 빈 값을 null 로 바꾼다 → staging 은 받지만 mart.target NOT NULL 에서 실패
    const result = await runJob(sampleJob([{ month: '2028-01', target: '', actual: 1 }]), options(log));
    expect(result).toMatchObject({ status: 'failed', stage: 'replace', error: { code: '23502' } });
    expect(await rows('select month from mart.sample order by month')).toEqual(before);
    expect(await rows('select month from staging.sample order by month')).toEqual(stagingBefore);
    const [ev] = await rows<{ action: string; after: { stage: string } }>(
      "select action, after from audit.events where action like 'batch.%' order by id desc limit 1",
    );
    expect(ev).toMatchObject({ action: 'batch.fail', after: { stage: 'replace' } });
    expect(log.text()).not.toContain(superSecret);
  }, 60_000);

  it('롤백: 계약 위반(fail)이면 COPY 를 되돌리고 mart 그대로', async () => {
    const before = await rows('select month from mart.sample order by month');
    const result = await runJob(sampleJob([...goodRows, { month: '2026-09', target: 'abc', actual: 1 }]), options());
    expect(result).toMatchObject({ status: 'failed', stage: 'validate', invalid: 1 });
    expect(await rows('select month from mart.sample order by month')).toEqual(before);
  }, 60_000);

  it('롤백: 스트림 중간 오류(COPY 도중 CopyFail) 뒤에도 연결이 정상이고 mart 그대로', async () => {
    const before = await rows('select month from mart.sample order by month');
    async function* broken() {
      for (let i = 0; i < 5000; i++) yield { month: `2030-${String((i % 12) + 1).padStart(2, '0')}`, target: i, actual: i };
      throw new Error('upstream closed');
    }
    const result = await runJob(sampleJob({ kind: 'test', extract: () => broken() }), options());
    expect(result).toMatchObject({ status: 'failed', stage: 'extract', total: 5000 });
    expect(await rows('select month from mart.sample order by month')).toEqual(before);
    // 같은 풀로 다음 실행이 정상 동작
    expect((await runJob(sampleJob(goodRows), options())).status).toBe('success');
  }, 60_000);

  it('잠금 경합: 다른 세션이 같은 잠금을 쥐고 있으면 건너뛴다(종료 코드 2), 풀리면 다시 돈다', async () => {
    const holder = await pool.connect();
    const [k1, k2] = lockKeys('mart.sample');
    try {
      await holder.query('select pg_advisory_lock($1::int4, $2::int4)', [k1, k2]);
      const log = collectLog();
      const result = await runJob(sampleJob(goodRows), options(log));
      expect(result).toMatchObject({ status: 'skipped', exitCode: 2 });
      expect(log.lines.map((l) => l.event)).toEqual(['batch.skip']);
    } finally {
      await holder.query('select pg_advisory_unlock($1::int4, $2::int4)', [k1, k2]);
      holder.release();
    }
    expect((await runJob(sampleJob(goodRows), options())).status).toBe('success');
  }, 60_000);

  it('동시에 두 번 실행하면 하나만 적재하고 하나는 건너뛴다', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    async function* slow() {
      await gate;
      yield* goodRows;
    }
    const first = runJob(sampleJob({ kind: 'test', extract: () => slow() }), options());
    // 첫 실행이 잠금을 잡을 때까지 기다린다
    for (let i = 0; i < 50; i++) {
      const [held] = await rows<{ n: number }>("select count(*)::int as n from pg_locks where locktype = 'advisory' and granted");
      if (held!.n > 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const second = await runJob(sampleJob(goodRows), options());
    release();
    expect(second.status).toBe('skipped');
    expect((await first).status).toBe('success');
    expect(await rows("select count(*)::int as n from pg_locks where locktype = 'advisory'")).toEqual([{ n: 0 }]);
  }, 60_000);

  it('따옴표·쉼표·줄바꿈이 든 값도 COPY 로 그대로 들어간다', async () => {
    const tricky = 'a"b,c\nd';
    await pool.query('create table if not exists staging.text_probe (v text)');
    await pool.query('create table if not exists mart.text_probe (v text)');
    const { z } = await import('zod');
    const result = await runJob(
      defineJob({
        name: 'probe',
        source: source([{ v: tricky }, { v: '' }, { v: null }]),
        contract: z.object({ v: z.string().nullable() }),
        staging: { table: 'staging.text_probe', columns: ['v'] },
        mart: { table: 'mart.text_probe' },
      }),
      options(),
    );
    expect(result.status).toBe('success');
    expect(await rows('select v from mart.text_probe order by v nulls last')).toEqual([{ v: '' }, { v: tricky }, { v: null }]);
  }, 60_000);
});
