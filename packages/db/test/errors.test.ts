import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { connectionSecrets, DatabaseConfigError, isConnectionError, redactConnection, safeDbError } from '../src/errors.ts';

const SECRET = 'S3cr3t-p@ss:w/rd';
const URL_WITH_SECRET = `postgres://app_owner:${encodeURIComponent(SECRET)}@db.internal.example:5432/org_feed`;

describe('connectionSecrets', () => {
  it('연결 문자열 전체·사용자·비밀번호(인코딩 전후)를 긴 것부터', () => {
    const s = connectionSecrets(URL_WITH_SECRET);
    expect(s[0]).toBe(URL_WITH_SECRET);
    expect(s).toContain(SECRET);
    expect(s).toContain(encodeURIComponent(SECRET));
    expect(s).toContain('app_owner');
    expect(connectionSecrets(undefined)).toEqual([]);
    expect(connectionSecrets('not a url')).toEqual(['not a url']);
  });
});

describe('redactConnection', () => {
  it('연결 문자열·호스트:포트·IP·인증 메시지의 사용자/DB 이름을 가린다', () => {
    const text = `failed ${URL_WITH_SECRET} at 10.0.0.12:5432 and localhost:5432 for user "app_owner" database "org_feed" [::1]:5432`;
    const out = redactConnection(text, connectionSecrets(URL_WITH_SECRET));
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(encodeURIComponent(SECRET));
    expect(out).not.toContain('app_owner');
    expect(out).not.toContain('10.0.0.12');
    expect(out).not.toContain('localhost:5432');
    expect(out).not.toContain('org_feed');
    expect(out).not.toContain('::1');
  });

  it('테이블 이름(mart.sample)과 SQL 오류 내용은 남긴다', () => {
    expect(redactConnection('relation "mart.sample" does not exist')).toBe('relation "mart.sample" does not exist');
  });
});

describe('safeDbError', () => {
  it('URL 파싱 오류: input(연결 문자열 전체)을 버리고 고정 문구', () => {
    let error: unknown;
    try {
      new URL(`postgres://u:${SECRET}@[bad`);
    } catch (e) {
      error = e;
    }
    const safe = safeDbError(error, connectionSecrets(`postgres://u:${SECRET}@[bad`));
    expect(safe).toEqual({ name: 'TypeError', code: 'ERR_INVALID_URL', message: 'DATABASE_URL 형식이 올바르지 않습니다.', connection: true });
    expect(JSON.stringify(safe)).not.toContain(SECRET);
  });

  it('Node 연결 오류: 메시지(주소 포함) 대신 syscall·code 만', () => {
    const error = Object.assign(new Error('connect ECONNREFUSED 10.1.2.3:5432'), {
      code: 'ECONNREFUSED',
      syscall: 'connect',
      address: '10.1.2.3',
      port: 5432,
    });
    const safe = safeDbError(error);
    expect(safe).toEqual({ name: 'Error', code: 'ECONNREFUSED', message: 'connect ECONNREFUSED', connection: true });
  });

  it('여러 주소 연결 실패(AggregateError)는 첫 오류로 요약', () => {
    const inner = Object.assign(new Error('connect ECONNREFUSED ::1:5432'), { code: 'ECONNREFUSED', syscall: 'connect' });
    const safe = safeDbError(new AggregateError([inner]));
    expect(safe.code).toBe('ECONNREFUSED');
    expect(safe.connection).toBe(true);
    expect(safe.message).not.toContain('5432');
  });

  it('인증 실패(28P01): 연결 오류, 사용자 이름 가림', () => {
    const error = Object.assign(new Error('password authentication failed for user "app_owner"'), {
      name: 'error',
      code: '28P01',
      severity: 'FATAL',
    });
    const safe = safeDbError(error, connectionSecrets(URL_WITH_SECRET));
    expect(safe.connection).toBe(true);
    expect(safe.code).toBe('28P01');
    expect(safe.message).not.toContain('app_owner');
  });

  it('조회 오류(42P01): 연결 오류가 아니고 메시지를 남긴다', () => {
    const error = Object.assign(new Error('relation "mart.nothing" does not exist'), { code: '42P01' });
    expect(safeDbError(error)).toEqual({ name: 'Error', code: '42P01', message: 'relation "mart.nothing" does not exist', connection: false });
  });

  it('pg-pool 연결 대기 시간 초과는 연결 오류', () => {
    expect(isConnectionError(new Error('timeout exceeded when trying to connect'))).toBe(true);
  });

  it('DATABASE_URL 없음은 연결 오류, 고정 문구', () => {
    const safe = safeDbError(new DatabaseConfigError());
    expect(safe.connection).toBe(true);
    expect(safe.message).toContain('DATABASE_URL');
  });

  it('DrizzleQueryError(SQL·매개변수 포함)는 원래 오류까지 벗겨 요약한다', () => {
    const inner = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED', syscall: 'connect' });
    const wrapped = new DrizzleQueryError('select * from app.x where note = $1', ['민감한 입력 값'], inner);
    const safe = safeDbError(wrapped);
    expect(safe).toEqual({ name: 'Error', code: 'ECONNREFUSED', message: 'connect ECONNREFUSED', connection: true });
    const q = new DrizzleQueryError('insert into app.x values ($1)', ['민감한 입력 값'], Object.assign(new Error('duplicate key value violates unique constraint "x_pkey"'), { code: '23505' }));
    const s2 = safeDbError(q);
    expect(s2.code).toBe('23505');
    expect(s2.connection).toBe(false);
    expect(JSON.stringify(s2)).not.toContain('민감한 입력 값');
    expect(JSON.stringify(s2)).not.toContain('insert into');
  });

  it('긴 메시지는 500자로 자른다', () => {
    expect(safeDbError(new Error('x'.repeat(2000))).message).toHaveLength(500);
  });
});
