import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { DatasetError, defineDashboard, fixture, jsonSnapshot, key, num, text } from './index.ts';

const schema = z.object({ code: key, name: text, ton: num });

describe('defineDashboard', () => {
  test('원천 값을 계약대로 정규화한다', async () => {
    const dash = defineDashboard({
      name: '테스트',
      datasets: { cust: { schema, source: fixture(() => ({ cust: [{ code: 1, name: null, ton: '12.5', extra: 'x' }] })) } },
    });
    const res = await dash.dataset('cust');
    expect(res.rows).toEqual([{ code: '1', name: '', ton: 12.5 }]);
    expect(res.meta).toMatchObject({ id: 'cust', dashboard: '테스트', origin: 'fixture', count: 1 });
  });

  test('계약 위반은 502, 없는 데이터셋은 404', async () => {
    const dash = defineDashboard({
      name: '테스트',
      datasets: { cust: { schema, source: fixture(() => ({ cust: [{ code: '', ton: 'abc' }] })) } },
    });
    await expect(dash.dataset('cust')).rejects.toMatchObject({ status: 502 });
    await expect(dash.dataset('nope')).rejects.toBeInstanceOf(DatasetError);
    await expect(dash.dataset('toString')).rejects.toMatchObject({ status: 404 });
  });

  test('JSON 스냅샷 원천은 source·updated 를 그대로 쓴다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dash-'));
    const file = join(dir, 'snap.json');
    await writeFile(file, JSON.stringify({ source: 'bq.dev', updated: '2026-12-01T00:00:00Z', cust: [{ code: 'A', ton: 3 }] }));
    const dash = defineDashboard({ name: 't', datasets: { cust: { schema, source: jsonSnapshot(file) } } });
    const res = await dash.dataset('cust');
    expect(res.meta.origin).toBe('bq.dev');
    expect(res.rows[0]).toEqual({ code: 'A', name: '', ton: 3 });
    const missing = defineDashboard({ name: 't', datasets: { cust: { schema, source: jsonSnapshot(join(dir, 'x.json')) } } });
    await expect(missing.dataset('cust')).rejects.toMatchObject({ status: 503 });
  });
});
