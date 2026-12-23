import { afterEach, describe, expect, it, vi } from 'vitest';
import { sample } from '#lib/contracts.ts';
import job, { sampleSource } from './sheets-sample.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sheets-sample 작업', () => {
  it('정의: staging.sample → mart.sample, 계약 sample', () => {
    expect(job.name).toBe('sheets-sample');
    expect(job.contract).toBe(sample);
    expect(job.mart.table).toBe('mart.sample');
  });

  it('가짜 시트 값이 머리글 매핑·계약을 통과한다 (실제 Sheets 호출 없음)', async () => {
    vi.stubEnv('SHEETS_SAMPLE_SPREADSHEET_ID', 'test-sheet');
    vi.stubEnv('SHEETS_SAMPLE_RANGE', '실적!A1:C');
    const values = [
      ['기준월', '목표', '실적'],
      ['2026-01', 100, '90'],
      ['', '', ''],
    ];
    const client = { spreadsheets: { values: { get: async () => ({ data: { values } }) } } };
    const rows = (await sampleSource(client).extract()) as unknown[];
    expect(rows.map((row) => sample.parse(row))).toEqual([{ month: '2026-01', target: 100, actual: 90 }]);
  });

  it('시트 ID 가 없으면 추출할 때 오류', async () => {
    vi.stubEnv('SHEETS_SAMPLE_SPREADSHEET_ID', '');
    await expect(Promise.resolve(sampleSource().extract())).rejects.toThrow();
  });
});
