import { DatasetError, defineDashboard, type Source as CoreSource } from '@wiax/dashboard-core';
import { num, key } from '@wiax/dashboard-core/contract';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDatabase, type Database } from '../src/connection.ts';
import { connectionSecrets, safeDbError } from '../src/errors.ts';
import { postgresSource } from '../src/source.ts';

const SECRET = 'very-secret-value-123';
const URL_WITH_SECRET = `postgres://owner:${SECRET}@db.example:5432/org_test`;

/** 풀·db 를 흉내 내는 가짜 Database */
function fakeDatabase(handlers: { query?: (text: string) => unknown; execute?: (q: unknown) => unknown }): Database {
  const secrets = connectionSecrets(URL_WITH_SECRET);
  return {
    pool: { query: async (text: string) => handlers.query!(text) } as unknown as Database['pool'],
    db: { execute: async (q: unknown) => handlers.execute!(q) } as unknown as Database['db'],
    configured: true,
    secrets: () => secrets,
    describe: (e) => safeDbError(e, secrets),
    close: async () => {},
  };
}

describe('postgresSource', () => {
  it('core Source 와 같은 모양이고 defineDashboard 에 그대로 쓸 수 있다', async () => {
    const database = fakeDatabase({ execute: () => ({ rows: [{ month: '2026-01', target: '100.5', actual: 90 }] }) });
    const source: CoreSource = postgresSource({
      database,
      DatasetError,
      tables: { sample: sql`select month, target, actual from mart.sample` },
    });
    const dashboard = defineDashboard({
      name: '시험',
      datasets: { sample: { source, schema: z.object({ month: key, target: num, actual: num }) } },
    });
    const res = await dashboard.dataset('sample');
    expect(res.rows).toEqual([{ month: '2026-01', target: 100.5, actual: 90 }]);
    expect(res.meta.origin).toBe('postgres');
    expect(dashboard.catalog()[0]?.source).toBe('postgres');
  });

  it('문자열 쿼리는 pool.query, 함수는 db 를 받는다, updated 옵션', async () => {
    const seen: string[] = [];
    const database = fakeDatabase({
      query: (text) => {
        seen.push(text);
        return { rows: [{ a: 1 }] };
      },
    });
    const source = postgresSource({
      database,
      DatasetError,
      tables: { t1: 'select 1 as a', t2: async (db) => (db === database.db ? [{ b: 2 }] : []) },
      updated: (table) => (table === 't1' ? '2026-01-01T00:00:00.000Z' : undefined),
    });
    expect(await source.read('t1')).toEqual({ rows: [{ a: 1 }], origin: 'postgres', updated: '2026-01-01T00:00:00.000Z' });
    const r2 = await source.read('t2');
    expect(r2.rows).toEqual([{ b: 2 }]);
    expect(Number.isNaN(Date.parse(r2.updated))).toBe(false);
    expect(seen).toEqual(['select 1 as a']);
  });

  it('정의되지 않은 테이블은 500 (프로토타입 키도 거부)', async () => {
    const source = postgresSource({ database: fakeDatabase({}), DatasetError, tables: {} });
    await expect(source.read('nothing')).rejects.toMatchObject({ status: 500 });
    await expect(source.read('constructor')).rejects.toBeInstanceOf(DatasetError);
  });

  it('연결 실패는 503 일반 문구, cause 에 가린 요약만 (비밀번호·호스트 없음)', async () => {
    const database = fakeDatabase({
      execute: () => {
        throw Object.assign(new Error(`password authentication failed for user "owner" ${URL_WITH_SECRET}`), { code: '28P01' });
      },
    });
    const source = postgresSource({ database, DatasetError, tables: { sample: sql`select 1` } });
    const error = await source.read('sample').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatasetError);
    expect((error as DatasetError).status).toBe(503);
    expect((error as DatasetError).message).toBe('데이터베이스에 연결하지 못했습니다.');
    const cause = (error as DatasetError).cause as { table: string; error: { code: string; message: string } };
    expect(cause.table).toBe('sample');
    expect(cause.error.code).toBe('28P01');
    const dump = JSON.stringify(cause) + (error as Error).message;
    expect(dump).not.toContain(SECRET);
    expect(dump).not.toContain('db.example');
    expect(dump).not.toContain('"owner"');
  });

  it('조회 실패는 502 일반 문구, cause 에 SQLSTATE 와 메시지', async () => {
    const database = fakeDatabase({
      query: () => {
        throw Object.assign(new Error('relation "mart.nope" does not exist'), { code: '42P01' });
      },
    });
    const source = postgresSource({ database, DatasetError, tables: { x: 'select * from mart.nope' } });
    const error = (await source.read('x').catch((e: unknown) => e)) as DatasetError;
    expect(error.status).toBe(502);
    expect(error.message).toBe('데이터베이스 조회에 실패했습니다.');
    expect(error.cause).toEqual({ table: 'x', error: { name: 'Error', code: '42P01', message: 'relation "mart.nope" does not exist', connection: false } });
  });

  it('결과가 배열이 아니면 502', async () => {
    const source = postgresSource({ database: fakeDatabase({}), DatasetError, tables: { x: async () => ({}) as unknown[] } });
    await expect(source.read('x')).rejects.toMatchObject({ status: 502 });
  });

  it('DATABASE_URL 이 없으면 503 (풀을 만들지 않는다)', async () => {
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const database = createDatabase();
      expect(database.configured).toBe(false);
      const source = postgresSource({ database, DatasetError, tables: { x: 'select 1' } });
      const error = (await source.read('x').catch((e: unknown) => e)) as DatasetError;
      expect(error.status).toBe(503);
      expect((error.cause as { error: { name: string } }).error.name).toBe('DatabaseConfigError');
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL = saved;
    }
  });
});
