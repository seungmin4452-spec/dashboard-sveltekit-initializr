import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sample } from '#lib/contracts.ts';
import job, { sampleQuery, sampleSource } from './bigquery-sample.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('bigquery-sample 작업', () => {
  it('정의: staging.sample → mart.sample, 계약 sample', () => {
    expect(job.name).toBe('bigquery-sample');
    expect(job.contract).toBe(sample);
    expect(job.staging.table).toBe('staging.sample');
    expect(job.mart.table).toBe('mart.sample');
  });

  it('테이블 이름은 project.dataset.table 만 허용', () => {
    expect(sampleQuery('my-proj.sales.monthly')).toContain('`my-proj.sales.monthly`');
    for (const bad of ['', 'sales.monthly', 'p.d.t` ; DROP', 'p.d.t`--']) expect(() => sampleQuery(bad)).toThrow();
  });

  it('가짜 BigQuery 결과가 계약을 통과한다 (실제 BigQuery 호출 없음)', async () => {
    vi.stubEnv('BIGQUERY_SAMPLE_TABLE', 'my-proj.sales.monthly');
    const client = { createQueryStream: () => Readable.from([{ month: '2026-01', target: '100', actual: 90 }]) };
    const rows: unknown[] = [];
    for await (const row of (await sampleSource(client).extract()) as AsyncIterable<unknown>) rows.push(sample.parse(row));
    expect(rows).toEqual([{ month: '2026-01', target: 100, actual: 90 }]);
  });
});
