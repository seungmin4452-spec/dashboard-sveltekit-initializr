import { describe, expect, it, vi } from 'vitest';
import { defineJob, type BatchSource } from '../src/job.ts';
import type { BatchAuditEntry, BatchNotice } from '../src/index.ts';
import { BATCH_EXIT, runJob, runJobs } from '../src/pipeline.ts';
import { collectLog, FakeClient, goodRows, sample } from './fake.ts';

const rowsSource = (rows: unknown[]): BatchSource => ({ kind: 'test', extract: () => rows as Record<string, unknown>[] });

function job(rows: unknown[], extra: Partial<Parameters<typeof defineJob>[0]> = {}) {
  return defineJob({
    name: 'test-sample',
    source: rowsSource(rows),
    contract: sample,
    staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
    mart: { table: 'mart.sample' },
    ...extra,
  });
}

function setup(fake = new FakeClient()) {
  const log = collectLog();
  const audits: BatchAuditEntry[] = [];
  const notices: BatchNotice[] = [];
  const options = {
    connect: async () => fake,
    log: log.log,
    audit: async (entry: BatchAuditEntry) => {
      audits.push(entry);
    },
    notify: (n: BatchNotice) => {
      notices.push(n);
    },
  };
  return { fake, log, audits, notices, options };
}

describe('runJob (가짜 연결)', () => {
  it('성공: 잠금 → BEGIN → TRUNCATE → COPY → DELETE/INSERT → 감사 → COMMIT → 잠금 해제', async () => {
    const { fake, audits, notices, options, log } = setup();
    const result = await runJob(job(goodRows), options);
    expect(result).toMatchObject({ status: 'success', exitCode: 0, total: 3, loaded: 3, invalid: 0, replaced: 3 });
    expect(fake.queries).toEqual([
      expect.stringContaining('pg_try_advisory_lock'),
      'BEGIN',
      'SET LOCAL statement_timeout = 600000',
      'TRUNCATE "staging"."sample"',
      'COPY',
      'DELETE FROM "mart"."sample"',
      'INSERT INTO "mart"."sample" ("month", "target", "actual") SELECT "month", "target", "actual" FROM "staging"."sample"',
      'COMMIT',
      expect.stringContaining('pg_advisory_unlock'),
    ]);
    // 계약으로 정규화된 값('120' → 120)이 COPY 된다
    expect(fake.copied).toBe('"2026-01",100,90\n"2026-02",120,130.5\n"2026-03",110,99\n');
    expect(audits).toEqual([
      expect.objectContaining({ action: 'batch.run', entity: 'mart.sample', entityId: 'test-sample', actorId: 'batch' }),
    ]);
    expect(notices).toEqual([]);
    expect(fake.released).toEqual([undefined]);
    expect(log.lines.map((l) => l.event)).toEqual(['batch.start', 'batch.success']);
  });

  it('잠금 경합: 이미 돌고 있으면 원천을 읽지 않고 건너뛴다 (종료 코드 2, 로그·알림·감사)', async () => {
    const extract = vi.fn(() => goodRows);
    const { fake, audits, notices, options, log } = setup(new FakeClient({ locked: true }));
    const result = await runJob(job([], { source: { kind: 'test', extract } }), options);
    expect(result.status).toBe('skipped');
    expect(result.exitCode).toBe(BATCH_EXIT.skipped);
    expect(extract).not.toHaveBeenCalled();
    expect(fake.queries).toHaveLength(1);
    expect(audits.map((a) => a.action)).toEqual(['batch.skip']);
    expect(notices).toEqual([expect.objectContaining({ level: 'warn', status: 'skipped' })]);
    expect(log.lines).toEqual([expect.objectContaining({ level: 'warn', event: 'batch.skip' })]);
    expect(fake.released).toEqual([undefined]);
  });

  it('계약 위반(정책 fail 기본): 롤백하고 mart 를 건드리지 않는다. 위반 값은 로그·알림·감사에 없다', async () => {
    const secretValue = 'SECRET-CELL-VALUE-9876';
    const rows = [...goodRows, { month: '2026-04', target: secretValue, actual: 1 }, { month: '', target: 1, actual: 1 }];
    const { fake, audits, notices, options, log } = setup();
    const result = await runJob(job(rows), options);
    expect(result).toMatchObject({ status: 'failed', exitCode: 1, stage: 'validate', total: 5, invalid: 2 });
    expect(result.invalidSamples).toEqual([
      { row: 4, issues: [{ path: 'target', code: 'custom' }] },
      { row: 5, issues: [{ path: 'month', code: 'custom' }] },
    ]);
    expect(fake.queries).toContain('ROLLBACK');
    expect(fake.queries).not.toContain('DELETE FROM "mart"."sample"');
    expect(fake.queries).not.toContain('COMMIT');
    expect(audits.map((a) => a.action)).toEqual(['batch.fail']);
    expect(notices[0]).toMatchObject({ level: 'error', status: 'failed' });
    expect(notices[0]!.text).toContain('계약 검증');
    const everything = JSON.stringify({ result, audits, notices, log: log.lines });
    expect(everything).not.toContain(secretValue);
  });

  it('계약 위반(정책 skip): 비율 안이면 위반 행만 빼고 적재, 넘으면 실패', async () => {
    const rows = [...goodRows, { month: '2026-04', target: 'x', actual: 1 }];
    const ok = await runJob(job(rows, { invalid: { policy: 'skip', maxRatio: 0.5 } }), setup().options);
    expect(ok).toMatchObject({ status: 'success', loaded: 3, invalid: 1 });

    const tooMany = await runJob(job(rows, { invalid: { policy: 'skip', maxRatio: 0.1 } }), setup().options);
    expect(tooMany).toMatchObject({ status: 'failed', stage: 'validate' });

    const count = await runJob(job([...rows, { month: '' }], { invalid: { policy: 'skip', maxCount: 1 } }), setup().options);
    expect(count).toMatchObject({ status: 'failed', stage: 'validate', invalid: 2 });
  });

  it('원천이 0행이면 mart 를 비우지 않고 실패 (allowEmpty 로 허용)', async () => {
    const empty = await runJob(job([]), setup().options);
    expect(empty).toMatchObject({ status: 'failed', stage: 'validate' });
    const allowed = await runJob(job([], { allowEmpty: true }), setup().options);
    expect(allowed.status).toBe('success');
  });

  it('추출 실패: 단계 extract, 비밀값(서비스 계정 경로·토큰·연결 문자열)은 가려진다', async () => {
    const path = '/run/secrets/gcp-sa.json';
    const source: BatchSource = {
      kind: 'test',
      async extract() {
        throw new Error(
          `The file at ${path} could not be read. token ya29.a0AfB_byFAKE and postgres://app:pw-123456@db:5432/org`,
        );
      },
    };
    const s = setup();
    const result = await runJob(job([], { source }), { ...s.options, secrets: [path] });
    expect(result).toMatchObject({ status: 'failed', stage: 'extract' });
    const everything = JSON.stringify({ result, audits: s.audits, notices: s.notices, log: s.log.lines });
    for (const leaked of [path, 'gcp-sa.json', 'ya29.a0AfB_byFAKE', 'pw-123456', 'app:pw']) expect(everything).not.toContain(leaked);
    expect(s.fake.queries).toContain('ROLLBACK');
  });

  it('스트림 중간 실패도 롤백한다', async () => {
    async function* broken() {
      yield goodRows[0]!;
      throw new Error('stream broke');
    }
    const s = setup();
    const result = await runJob(job([], { source: { kind: 'test', extract: () => broken() } }), s.options);
    expect(result).toMatchObject({ status: 'failed', stage: 'extract', total: 1 });
    expect(s.fake.queries).toContain('ROLLBACK');
  });

  it('mart 교체 실패: 단계 replace, 롤백', async () => {
    const s = setup(new FakeClient({ failOn: /^INSERT INTO/, failError: Object.assign(new Error('null value in column "target"'), { code: '23502' }) }));
    const result = await runJob(job(goodRows), s.options);
    expect(result).toMatchObject({ status: 'failed', stage: 'replace', error: { code: '23502' } });
    expect(s.fake.queries.at(-2)).toBe('ROLLBACK');
  });

  it('감사 기록 실패도 전체 롤백 (성공 기록은 같은 트랜잭션)', async () => {
    const s = setup();
    let calls = 0;
    const result = await runJob(job(goodRows), {
      ...s.options,
      audit: async () => {
        calls++;
        if (calls === 1) throw new Error('audit down');
      },
    });
    expect(result).toMatchObject({ status: 'failed', stage: 'audit' });
    expect(s.fake.queries).toContain('ROLLBACK');
    expect(s.fake.queries).not.toContain('COMMIT');
  });

  it('연결 실패: 단계 connect, 알림', async () => {
    const s = setup();
    const result = await runJob(job(goodRows), {
      ...s.options,
      connect: async () => {
        throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED', syscall: 'connect' });
      },
    });
    expect(result).toMatchObject({ status: 'failed', stage: 'connect', error: { message: 'connect ECONNREFUSED' } });
    expect(JSON.stringify(s.log.lines)).not.toContain('10.0.0.5');
    expect(s.notices).toHaveLength(1);
  });

  it('ROLLBACK 이 실패하면 연결을 풀에 돌려주지 않고 닫는다', async () => {
    const s = setup(new FakeClient({ failOn: /^(INSERT INTO|ROLLBACK)/ }));
    await runJob(job(goodRows), s.options);
    expect(s.fake.released).toEqual([true]);
  });

  it('알림 함수가 던져도 결과는 그대로', async () => {
    const s = setup(new FakeClient({ locked: true }));
    const result = await runJob(job(goodRows), {
      ...s.options,
      notify: () => {
        throw new Error('notify down');
      },
    });
    expect(result.status).toBe('skipped');
  });

  it('staging 열 매핑과 mart.select', async () => {
    const s = setup();
    await runJob(
      defineJob({
        name: 'mapped',
        source: rowsSource(goodRows),
        contract: sample,
        staging: { table: 'staging.sample', columns: { month: 'month', actual: 'actual' } },
        mart: { table: 'mart.sample', columns: ['month', 'target', 'actual'], select: 'SELECT month, 0, actual FROM staging.sample' },
      }),
      s.options,
    );
    expect(s.fake.copied.split('\n')[0]).toBe('"2026-01",90');
    expect(s.fake.queries).toContain('INSERT INTO "mart"."sample" ("month", "target", "actual") SELECT month, 0, actual FROM staging.sample');
  });

  it('runJobs: 실패가 있으면 1, 건너뜀만 있으면 2, 모두 성공이면 0', async () => {
    const ok = job(goodRows);
    const bad = defineJob({ ...ok, name: 'bad', source: rowsSource([]) });
    expect((await runJobs([ok], setup().options)).exitCode).toBe(0);
    expect((await runJobs([ok, bad], setup().options)).exitCode).toBe(1);
    expect((await runJobs([ok], setup(new FakeClient({ locked: true })).options)).exitCode).toBe(2);
  });
});
