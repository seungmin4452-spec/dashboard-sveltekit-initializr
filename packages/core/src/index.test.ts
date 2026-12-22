import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { DatasetError, defineDashboard, fixture, jsonSnapshot, key, num, text, type Source } from './index.ts';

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

describe('invalidate', () => {
  /** 원천 호출 횟수를 세는 원천 */
  function counting(rows: unknown[]): Source & { calls: Record<string, number> } {
    const calls: Record<string, number> = {};
    return {
      kind: 'counting',
      calls,
      async read(table) {
        calls[table] = (calls[table] ?? 0) + 1;
        return { rows, origin: 'counting', updated: '2026-12-01T00:00:00Z' };
      },
    };
  }

  function setup() {
    const src = counting([{ code: 'A', ton: 1 }]);
    const dash = defineDashboard({
      name: 't',
      datasets: {
        a: { schema, source: src, cacheSeconds: 60 },
        b: { schema, source: src, cacheSeconds: 60 },
      },
    });
    return { src, dash };
  }

  test('캐시가 살아 있으면 원천을 다시 읽지 않는다', async () => {
    const { src, dash } = setup();
    await dash.dataset('a');
    await dash.dataset('a');
    expect(src.calls.a).toBe(1);
  });

  test('id 를 주면 그 데이터셋만 비우고, 다른 데이터셋 캐시는 유지한다', async () => {
    const { src, dash } = setup();
    await dash.dataset('a');
    await dash.dataset('b');
    dash.invalidate('a');
    await dash.dataset('a');
    await dash.dataset('b');
    expect(src.calls).toEqual({ a: 2, b: 1 });
  });

  test('id 를 생략하면 전체를 비운다', async () => {
    const { src, dash } = setup();
    await dash.dataset('a');
    await dash.dataset('b');
    dash.invalidate();
    await dash.dataset('a');
    await dash.dataset('b');
    expect(src.calls).toEqual({ a: 2, b: 2 });
  });

  test('알 수 없는 id 는 오류 없이 무시한다', async () => {
    const { src, dash } = setup();
    await dash.dataset('a');
    expect(() => dash.invalidate('nope')).not.toThrow();
    await dash.dataset('a');
    expect(src.calls.a).toBe(1);
  });
});

describe('응답 메시지에 서버 경로·파일 내용을 넣지 않는다 (보안 M3)', () => {
  async function failure(source: Source): Promise<DatasetError> {
    const dash = defineDashboard({ name: 't', datasets: { cust: { schema, source } } });
    const error = await dash.dataset('cust').then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DatasetError);
    return error as DatasetError;
  }

  async function tempDir() {
    return mkdtemp(join(tmpdir(), 'dash-secret-dir-'));
  }

  function expectNoLeak(error: DatasetError, path: string, content?: string) {
    expect(error.message).not.toContain(path);
    expect(error.message).not.toContain('dash-secret-dir-');
    expect(error.message).not.toMatch(/[A-Za-z]:\\|\/tmp\/|\.json/);
    if (content) expect(error.message).not.toContain(content);
    expect(error.cause).toMatchObject({ path });
  }

  test('파일 없음: 503, 경로는 cause 에만', async () => {
    const file = join(await tempDir(), 'missing.json');
    const error = await failure(jsonSnapshot(file));
    expect(error.status).toBe(503);
    expect(error.message).toBe('스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.');
    expectNoLeak(error, file);
    expect((error.cause as { error: unknown }).error).toBeInstanceOf(Error);
  });

  test('읽기 실패: 503, 원래 오류는 cause 에만', async () => {
    // stat 은 되고 readFile 은 실패하는 경로: 디렉터리 (EISDIR)
    const file = join(await tempDir(), 'snap.json');
    await mkdir(file);
    const error = await failure(jsonSnapshot(file));
    expect(error.status).toBe(503);
    expect(error.message).toBe('스냅샷 파일을 읽지 못했습니다.');
    expectNoLeak(error, file);
    expect((error.cause as { error: unknown }).error).toBeInstanceOf(Error);
  });

  test('JSON 깨짐: 502, 파일 앞부분이 메시지에 섞이지 않는다', async () => {
    const file = join(await tempDir(), 'snap.json');
    await writeFile(file, 'month,customer,ton\n2026-01,SECRET-CUSTOMER,12\n');
    const error = await failure(jsonSnapshot(file));
    expect(error.status).toBe(502);
    expect(error.message).toBe('스냅샷 파일 형식이 올바르지 않습니다. 배치를 다시 실행하세요.');
    expectNoLeak(error, file, 'month');
    expect(error.message).not.toContain('SECRET');
    expect((error.cause as { error: unknown }).error).toBeInstanceOf(SyntaxError);
  });

  test('JSON 이 객체가 아니면(null·배열) 502', async () => {
    const file = join(await tempDir(), 'snap.json');
    await writeFile(file, 'null');
    const error = await failure(jsonSnapshot(file));
    expect(error.status).toBe(502);
    expectNoLeak(error, file);
  });

  test('계약 위반: 위치는 남기고 원천 값은 메시지에 넣지 않는다', async () => {
    const error = await failure(fixture(() => ({ cust: [{ code: 'A', ton: 'SECRET-VALUE' }] })));
    expect(error.status).toBe(502);
    expect(error.message).toContain('0.ton');
    expect(error.message).not.toContain('SECRET-VALUE');
    expect(error.cause).toBeInstanceOf(z.ZodError);
  });
});
