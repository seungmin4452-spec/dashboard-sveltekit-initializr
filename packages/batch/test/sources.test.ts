import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { bigquerySource, normalizeBigQueryValue, type BigQueryClientLike } from '../src/bigquery.ts';
import { defineJob } from '../src/job.ts';
import { runJob } from '../src/pipeline.ts';
import { rowsFromValues, sheetsSource, SheetsSourceError, type SheetsClientLike } from '../src/sheets.ts';
import { collectLog, FakeClient, sample } from './fake.ts';

async function collect(source: { extract(): unknown }) {
  const out: unknown[] = [];
  for await (const row of (await source.extract()) as AsyncIterable<unknown>) out.push(row);
  return out;
}

class BigQueryDate {
  constructor(public value: string) {}
}
class Big {
  constructor(private v: string) {}
  toFixed() {
    return this.v;
  }
  toString() {
    return this.v;
  }
}

describe('bigquerySource (모의 클라이언트)', () => {
  it('스트림 행을 평범한 값으로 바꿔 내준다', async () => {
    const createQueryStream = vi.fn(() =>
      Readable.from([
        { month: '2026-01', target: new Big('100.50'), actual: 90, day: new BigQueryDate('2026-01-31') },
        { month: '2026-02', target: null, actual: 3, day: null },
      ]),
    );
    const client: BigQueryClientLike = { createQueryStream };
    const rows = await collect(bigquerySource({ query: 'SELECT 1', params: { y: 2026 }, location: 'asia-northeast3', client }));
    expect(rows).toEqual([
      { month: '2026-01', target: '100.50', actual: 90, day: '2026-01-31' },
      { month: '2026-02', target: null, actual: 3, day: null },
    ]);
    expect(createQueryStream).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'SELECT 1', params: { y: 2026 }, location: 'asia-northeast3', wrapIntegers: false }),
    );
  });

  it('normalizeBigQueryValue: 중첩·배열·Buffer', () => {
    expect(normalizeBigQueryValue({ a: [new BigQueryDate('d')], b: Buffer.from('hi') })).toEqual({ a: ['d'], b: 'aGk=' });
  });

  it('빈 쿼리는 정의할 때 오류', () => {
    expect(() => bigquerySource({ query: ' ' })).toThrow(TypeError);
  });

  it('파이프라인과 함께: 숫자 문자열(NUMERIC)이 계약으로 숫자가 된다', async () => {
    const client: BigQueryClientLike = { createQueryStream: () => Readable.from([{ month: '2026-01', target: new Big('1.5'), actual: 2 }]) };
    const fake = new FakeClient();
    const result = await runJob(
      defineJob({
        name: 'bq',
        source: () => bigquerySource({ query: 'SELECT 1', client }),
        contract: sample,
        staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
        mart: { table: 'mart.sample' },
      }),
      { connect: async () => fake, log: collectLog().log },
    );
    expect(result.status).toBe('success');
    expect(fake.copied).toBe('"2026-01",1.5,2\n');
  });

  it('쿼리 오류는 extract 단계 실패', async () => {
    const client: BigQueryClientLike = {
      createQueryStream: () =>
        new Readable({
          read() {
            this.destroy(new Error('Access Denied: Project p: User does not have bigquery.jobs.create permission'));
          },
        }),
    };
    const result = await runJob(
      defineJob({
        name: 'bq',
        source: () => bigquerySource({ query: 'SELECT 1', client }),
        contract: sample,
        staging: { table: 'staging.sample', columns: ['month'] },
        mart: { table: 'mart.sample' },
      }),
      { connect: async () => new FakeClient(), log: collectLog().log },
    );
    expect(result).toMatchObject({ status: 'failed', stage: 'extract' });
  });
});

describe('sheetsSource (모의 클라이언트)', () => {
  const values = [
    ['기준월', '목표', '실적', '메모'],
    ['2026-01', 100, 90, 'a'],
    ['', '', ''],
    [' 2026-02 ', '120', ''],
  ];

  it('rowsFromValues: 머리글 매핑, 빈 행 건너뜀, 빈 칸 null, 매핑에 없는 열은 버림', () => {
    expect(rowsFromValues(values, { 기준월: 'month', 목표: 'target', 실적: 'actual' })).toEqual([
      { month: '2026-01', target: 100, actual: 90 },
      { month: '2026-02', target: '120', actual: null },
    ]);
    expect(rowsFromValues([['a', 'b'], [1]])).toEqual([{ a: 1, b: null }]);
    expect(rowsFromValues([])).toEqual([]);
  });

  it('머리글 문제', () => {
    expect(() => rowsFromValues([['a', 'a']])).toThrow(SheetsSourceError);
    expect(() => rowsFromValues([['a', '']])).toThrow(SheetsSourceError);
    expect(() => rowsFromValues([['a']], { 없음: 'x' })).toThrow(/머리글이 없습니다/);
  });

  it('values.get 을 서식 없는 값으로 부른다', async () => {
    const get = vi.fn(async () => ({ data: { values } }));
    const client: SheetsClientLike = { spreadsheets: { values: { get } } };
    const source = sheetsSource({ spreadsheetId: 'sheet-id-1', range: '실적!A1:D', columns: { 기준월: 'month' }, client });
    expect(await source.extract()).toEqual([{ month: '2026-01' }, { month: '2026-02' }]);
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({ spreadsheetId: 'sheet-id-1', range: '실적!A1:D', valueRenderOption: 'UNFORMATTED_VALUE' }),
    );
  });

  it('ID·범위가 없으면 실행할 때 오류 (값은 메시지에 없음)', async () => {
    await expect(sheetsSource({ spreadsheetId: undefined, range: 'A1' }).extract()).rejects.toThrow(SheetsSourceError);
    await expect(sheetsSource({ spreadsheetId: 'x', range: ' ' }).extract()).rejects.toThrow(/범위/);
  });

  it('values 가 없으면 0행 → 파이프라인은 mart 를 비우지 않고 실패', async () => {
    const client: SheetsClientLike = { spreadsheets: { values: { get: async () => ({ data: {} }) } } };
    const result = await runJob(
      defineJob({
        name: 'sh',
        source: () => sheetsSource({ spreadsheetId: 'x', range: 'A1:C', client }),
        contract: sample,
        staging: { table: 'staging.sample', columns: ['month'] },
        mart: { table: 'mart.sample' },
      }),
      { connect: async () => new FakeClient(), log: collectLog().log },
    );
    expect(result).toMatchObject({ status: 'failed', stage: 'validate' });
  });
});
