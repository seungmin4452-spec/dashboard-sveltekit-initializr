import { describe, expect, it, vi } from 'vitest';
import { BatchArgsError, parseBatchArgs, selectJobs } from '../src/cli.ts';
import { csvField, csvLine, CsvValueError } from '../src/csv.ts';
import { BatchDefinitionError, defineJob, qualifiedTable } from '../src/job.ts';
import { LOCK_NAMESPACE, lockKeys } from '../src/lock.ts';
import { chatNotifier, chatSafe } from '../src/notify.ts';
import { envSecrets, maskQuotedValues, redactSecrets, safeError } from '../src/redact.ts';
import { invalidLimitExceeded } from '../src/validate.ts';
import { collectLog, sample } from './fake.ts';

describe('csv', () => {
  it('NULL·문자열·숫자·날짜·객체', () => {
    expect(csvLine([null, undefined, '', 'a"b,c\nd', 1.5, 10n, true, new Date('2026-01-02T03:04:05Z'), { a: 1 }])).toBe(
      ',,"","a""b,c\nd",1.5,10,true,2026-01-02T03:04:05.000Z,"{""a"":1}"\n',
    );
  });
  it('넣을 수 없는 값', () => {
    expect(() => csvField(Number.NaN)).toThrow(CsvValueError);
    expect(() => csvField('a\u0000b')).toThrow(CsvValueError);
    expect(() => csvField(new Date('x'))).toThrow(CsvValueError);
  });
});

describe('defineJob', () => {
  const base = {
    name: 'ok-job',
    source: { kind: 't', extract: () => [] },
    contract: sample,
    staging: { table: 'staging.sample', columns: ['month'] },
    mart: { table: 'mart.sample' },
  };
  it('올바른 정의는 그대로', () => {
    expect(defineJob(base)).toBe(base);
  });
  it.each([
    [{ name: 'Bad Name' }],
    [{ staging: { table: 'sample', columns: ['month'] } }],
    [{ staging: { table: 'staging.sample"; drop table x; --', columns: ['month'] } }],
    [{ staging: { table: 'staging.sample', columns: ['Month'] } }],
    [{ staging: { table: 'staging.sample', columns: [] } }],
    [{ mart: { table: 'mart.sample', columns: ['a', 'b'] } }],
    [{ mart: { table: 'mart.sample', select: 'select 1; drop table x' } }],
    [{ invalid: { policy: 'skip' as const, maxRatio: 2 } }],
    [{ maxRows: 0 }],
  ])('잘못된 정의 %#', (patch) => {
    expect(() => defineJob({ ...base, ...patch } as never)).toThrow(BatchDefinitionError);
  });
  it('qualifiedTable 은 따옴표로 감싼다', () => {
    expect(qualifiedTable('mart.sample')).toBe('"mart"."sample"');
  });
});

describe('invalidLimitExceeded', () => {
  it('정책별', () => {
    expect(invalidLimitExceeded({ policy: 'fail' }, 0, 10)).toBeUndefined();
    expect(invalidLimitExceeded({ policy: 'fail' }, 1, 10)).toMatch(/fail/);
    expect(invalidLimitExceeded({ policy: 'skip' }, 1, 100)).toBeUndefined(); // 기본 5%
    expect(invalidLimitExceeded({ policy: 'skip' }, 6, 100)).toMatch(/비율/);
    expect(invalidLimitExceeded({ policy: 'skip', maxCount: 10 }, 9, 10)).toBeUndefined();
    expect(invalidLimitExceeded({ policy: 'skip', maxCount: 10 }, 11, 20)).toMatch(/상한/);
  });
});

describe('lockKeys', () => {
  it('이름마다 고정된 int4 두 개', () => {
    const [a, b] = lockKeys('mart.sample');
    expect(a).toBe(LOCK_NAMESPACE);
    expect(Number.isInteger(b) && b >= -(2 ** 31) && b < 2 ** 31).toBe(true);
    expect(lockKeys('mart.sample')).toEqual([a, b]);
    expect(lockKeys('mart.other')[1]).not.toBe(b);
  });
});

describe('parseBatchArgs · selectJobs', () => {
  it('--batch 가 없으면 null', () => {
    expect(parseBatchArgs([])).toBeNull();
    expect(parseBatchArgs(['--port', '3000'])).toBeNull();
  });
  it('이름 형식', () => {
    expect(parseBatchArgs(['--batch'])).toEqual({ jobs: [] });
    expect(parseBatchArgs(['--batch', 'a', 'b,c', 'a'])).toEqual({ jobs: ['a', 'b', 'c'] });
    expect(parseBatchArgs(['--batch=x,y'])).toEqual({ jobs: ['x', 'y'] });
    expect(() => parseBatchArgs(['--batch', '../etc'])).toThrow(BatchArgsError);
    expect(() => parseBatchArgs(['--batch', '--force'])).toThrow(BatchArgsError);
  });
  it('고르기', () => {
    const all = [{ name: 'b' }, { name: 'a' }];
    expect(selectJobs(all, []).map((j) => j.name)).toEqual(['a', 'b']);
    expect(selectJobs(all, ['b']).map((j) => j.name)).toEqual(['b']);
    expect(() => selectJobs(all, ['c'])).toThrow(/있는 작업: a, b/);
    expect(() => selectJobs([{ name: 'a' }, { name: 'a' }], [])).toThrow(BatchDefinitionError);
  });
});

describe('redact', () => {
  const env = {
    GOOGLE_APPLICATION_CREDENTIALS: 'C:\\secrets\\dept-sa-key.json',
    CHAT_WEBHOOK_URL: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=FAKEKEY123&token=FAKETOKEN456',
    DATABASE_URL: 'postgres://app_user:Pa%40ss-word99@db.internal:5432/org',
  };
  it('envSecrets 는 경로·파일 이름·주소·DB 사용자·비밀번호(디코딩 포함)를 모은다', () => {
    const s = envSecrets(env);
    expect(s).toEqual(expect.arrayContaining([env.GOOGLE_APPLICATION_CREDENTIALS, 'dept-sa-key.json', env.CHAT_WEBHOOK_URL, 'Pa@ss-word99', 'app_user']));
  });
  it('값과 형태 모두 가린다', () => {
    const text = [
      `open ${env.GOOGLE_APPLICATION_CREDENTIALS} failed`,
      'file /var/run/other-sa.json',
      env.CHAT_WEBHOOK_URL,
      'password Pa@ss-word99',
      'Authorization: Bearer eyJhbGciOi.abc.def',
      'ya29.c.FAKE_ACCESS_TOKEN',
      '"private_key": "-----BEGIN PRIVATE KEY-----\\nMIIFAKE\\n-----END PRIVATE KEY-----\\n"',
      'batch@proj-1.iam.gserviceaccount.com',
      'postgres://u:p@h:5432/d',
      'https://example.com/x?sig=abc',
    ].join(' | ');
    const out = redactSecrets(text, envSecrets(env));
    for (const leaked of ['dept-sa-key', 'other-sa', 'FAKEKEY123', 'FAKETOKEN456', 'Pa@ss', 'eyJhbGciOi', 'FAKE_ACCESS_TOKEN', 'MIIFAKE', 'batch@proj-1', 'u:p@h', 'sig=abc']) {
      expect(out).not.toContain(leaked);
    }
  });
  it('safeError: 시스템 오류는 syscall code 만, Drizzle 오류는 cause 로 벗긴다', () => {
    const sys = Object.assign(new Error('ENOENT: no such file, open /secrets/sa.json'), { code: 'ENOENT', syscall: 'open', path: '/secrets/sa.json' });
    expect(safeError(sys)).toEqual({ name: 'Error', code: 'ENOENT', message: 'open ENOENT' });
    const inner = Object.assign(new Error('duplicate key'), { code: '23505' });
    const wrapped = Object.assign(new Error('Failed query: insert … params: secret-param'), { query: 'insert', params: ['secret-param'], cause: inner });
    expect(safeError(wrapped)).toEqual({ name: 'Error', code: '23505', message: 'duplicate key' });
    expect(safeError('plain').message).toBe('plain');
    const named = Object.assign(new Error('Failed query: select … params: 시크릿'), { name: 'DrizzleQueryError', cause: inner });
    expect(safeError(named).message).toBe('duplicate key');
  });

  it('safeError: pg 메시지의 따옴표 안 값은 가리고 식별자는 남긴다', () => {
    const pg = Object.assign(new Error('invalid input syntax for type integer: "주민번호-123"'), { code: '22P02' });
    expect(safeError(pg)).toEqual({ name: 'Error', code: '22P02', message: 'invalid input syntax for type integer: "***"' });
    const enumErr = Object.assign(new Error("invalid input value for enum role: 'boss'"), { code: '22P02' });
    expect(safeError(enumErr).message).toBe("invalid input value for enum role: '***'");
    const rel = Object.assign(new Error('relation "mart.sample" does not exist'), { code: '42P01' });
    expect(safeError(rel).message).toBe('relation "mart.sample" does not exist');
    expect(maskQuotedValues('dup Key (email)=(a@b.c) already exists')).toBe('dup Key (email)=(***) already exists');
    expect(maskQuotedValues('bad: "a\\"b" end')).toBe('bad: "***" end');
  });
});

describe('chatNotifier', () => {
  const url = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=FAKEKEY&token=FAKETOKEN';
  it('주소가 없으면 아무것도 보내지 않는다', async () => {
    const fetch = vi.fn();
    await chatNotifier({ url: '', fetch })({ level: 'error', job: 'j', status: 'failed', text: 'x' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('보내고, 실패해도 주소를 로그에 남기지 않는다', async () => {
    const log = collectLog();
    const fetch = vi.fn(async () => new Response('bad', { status: 500 }));
    await chatNotifier({ url, fetch, log: log.log, service: 'sales-dashboard' })({ level: 'error', job: 'j', status: 'failed', text: `실패 ${url}` });
    expect(fetch).toHaveBeenCalledOnce();
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.text).toMatch(/^\[sales-dashboard\] 실패/);
    expect(body.text).not.toContain('FAKEKEY');
    expect(log.lines).toEqual([expect.objectContaining({ event: 'batch.notify', fields: expect.objectContaining({ status: 500 }) })]);
    expect(log.text()).not.toContain('FAKE');

    const failing = vi.fn(async () => {
      throw new TypeError(`fetch failed ${url}`);
    });
    const log2 = collectLog();
    await chatNotifier({ url, fetch: failing, log: log2.log })({ level: 'error', job: 'j', status: 'failed', text: 'x' });
    expect(log2.text()).not.toContain('FAKE');
  });
  it('Chat 문법(<users/all>, <url|문구>)은 글자 그대로 보이게 바꾼다', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 200 }));
    await chatNotifier({ url, fetch, service: 'a<b>' })({ level: 'error', job: 'j', status: 'failed', text: '<users/all> <https://evil.example|로그인> & x' });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const text = JSON.parse(String(init.body)).text as string;
    expect(text).not.toMatch(/[<>]/);
    expect(text).toBe('[a&lt;b&gt;] &lt;users/all&gt; &lt;https://evil.example|로그인&gt; &amp; x');
    expect(chatSafe('&lt;')).toBe('&amp;lt;');
  });
});
