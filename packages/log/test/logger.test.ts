import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger, type LoggerOptions } from '../src/logger.ts';

const HOOK = 'https://chat.googleapis.com/v1/spaces/FAKE-SPACE/messages?key=fake-key-123&token=fake-token-456';

let dir: string;
let clock: Date;
let lines: string[];

function setup(extra: Partial<LoggerOptions> = {}, env: Record<string, string | undefined> = {}) {
  const fetchMock = vi.fn(async (..._args: Parameters<typeof fetch>) => new Response('{}', { status: 200 }));
  const logger = createLogger({
    service: 'test-dashboard',
    dir,
    env,
    now: () => clock,
    fetch: fetchMock as unknown as typeof fetch,
    console: { log: (l: string) => lines.push(l), error: (l: string) => lines.push(l) },
    ...extra,
  });
  return { logger, fetchMock };
}

function read(day: string): string[] {
  return readFileSync(join(dir, `app-${day}.log`), 'utf8').trimEnd().split('\n');
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wiax-log-'));
  clock = new Date(2026, 11, 21, 10, 3, 12);
  lines = [];
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe('파일 로그', () => {
  it('날짜별 파일에 한 줄 텍스트로 쓴다 (시각 레벨 분류 메시지 key=value)', () => {
    const { logger } = setup();
    logger.warn('data', '빈 결과', { dataset: 'sample', rows: 0 });
    expect(read('2026-12-21')).toEqual(['2026-12-21 10:03:12 WARN  data   빈 결과 dataset=sample rows=0']);
    expect(lines).toEqual(['2026-12-21 10:03:12 WARN  data   빈 결과 dataset=sample rows=0']);
  });

  it('날짜가 바뀌면 새 파일', () => {
    const { logger } = setup();
    logger.info('job', '하루 전');
    clock = new Date(2026, 11, 22, 0, 0, 1);
    logger.info('job', '다음 날');
    expect(read('2026-12-21')).toEqual(['2026-12-21 10:03:12 INFO  job    하루 전']);
    expect(read('2026-12-22')).toEqual(['2026-12-22 00:00:01 INFO  job    다음 날']);
  });

  it('debug 는 파일에 쓰지 않는다', () => {
    const { logger } = setup();
    logger.debug('server', '자세히');
    expect(existsSync(join(dir, 'app-2026-12-21.log'))).toBe(false);
    expect(lines).toHaveLength(1);
  });

  it('기본 시계(가짜 타이머)와 LOG_DIR 환경 값', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 2, 3, 4, 5));
    const logger = createLogger({ env: { LOG_DIR: dir }, console: false });
    logger.info('job', '완료');
    expect(logger.dir).toBe(dir);
    expect(read('2026-01-02')).toEqual(['2026-01-02 03:04:05 INFO  job    완료']);
  });

  it('14일 보관: 오늘 포함 14일보다 오래된 app-*.log 만 지운다', () => {
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-01', '2025-01-01']) writeFileSync(join(dir, `app-${d}.log`), 'x\n');
    writeFileSync(join(dir, 'other.txt'), 'keep');
    const { logger } = setup();
    logger.info('job', '정리');
    // 12-21 기준: 12-08 ~ 12-21 (14일) 보관, 12-07 이전 삭제
    expect(readdirSync(dir).sort()).toEqual(['app-2026-12-08.log', 'app-2026-12-21.log', 'other.txt']);
  });

  it('정리는 하루 한 번(날짜가 바뀔 때) 다시 한다', () => {
    const { logger } = setup();
    logger.info('job', '첫 줄');
    writeFileSync(join(dir, 'app-2026-12-08.log'), 'x\n');
    clock = new Date(2026, 11, 21, 23, 0, 0);
    logger.info('job', '같은 날');
    expect(existsSync(join(dir, 'app-2026-12-08.log'))).toBe(true);
    clock = new Date(2026, 11, 22, 0, 0, 0);
    logger.info('job', '다음 날');
    expect(existsSync(join(dir, 'app-2026-12-08.log'))).toBe(false);
  });

  it('파일을 쓸 수 없으면 콘솔에만 남기고 던지지 않는다', () => {
    const blocker = join(dir, 'not-a-dir');
    writeFileSync(blocker, 'file');
    const { logger } = setup({ dir: join(blocker, 'logs') });
    expect(() => logger.info('job', '하나')).not.toThrow();
    logger.info('job', '둘');
    expect(lines.filter((l) => l.includes('INFO  job'))).toHaveLength(2);
    // 안내는 한 번만
    expect(lines.filter((l) => l.includes('로그 파일을 쓸 수 없어'))).toHaveLength(1);
  });

  it('exception: 오류 이름·메시지·위치와 cause(DatasetError 의 경로)를 남긴다', () => {
    const { logger } = setup();
    class DatasetError extends Error {
      constructor(public status: number, message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'DatasetError';
      }
    }
    const enoent = Object.assign(new Error("ENOENT: no such file, stat '/srv/app/x/snapshot.json'"), { code: 'ENOENT' });
    logger.exception('server', '요청 처리 실패', new DatasetError(503, '스냅샷 파일이 없습니다.', { cause: { path: '/srv/app/x/snapshot.json', error: enoent } }), {}, { alert: false });
    const [line] = read('2026-12-21');
    expect(line).toContain('ERROR server 요청 처리 실패 error=DatasetError msg="스냅샷 파일이 없습니다." status=503 at=');
    expect(line).toContain('cause_path=/srv/app/x/snapshot.json cause_error=Error');
    expect(line).toContain('cause_code=ENOENT');
  });

  it('exception: ZodError 모양의 cause 는 이슈 위치·문구만', () => {
    const { logger } = setup();
    const zod = Object.assign(new Error('zod'), { name: 'ZodError', issues: [{ path: [0, 'actual'], message: '숫자가 아닙니다' }] });
    logger.exception('server', '실패', new Error('계약 위반', { cause: zod }), {}, { alert: false });
    expect(read('2026-12-21')[0]).toContain('cause_error=ZodError cause_issues="0.actual: 숫자가 아닙니다"');
  });
});

describe('Chat 알림', () => {
  it('주소가 없으면 알림 생략 줄만 남기고 fetch 하지 않는다', async () => {
    const { logger, fetchMock } = setup();
    logger.error('server', '실패');
    await logger.flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(read('2026-12-21')).toEqual([
      '2026-12-21 10:03:12 ERROR server 실패',
      '2026-12-21 10:03:12 INFO  alert  알림 생략(CHAT_WEBHOOK_URL 없음) subject="ERROR server"',
    ]);
  });

  it('error 이상은 웹훅으로 보낸다(본문 형식)', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: HOOK });
    logger.error('data', '원본 없음', { dataset: 'sample' });
    await logger.flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(HOOK);
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(String(init?.body))).toEqual({ text: '🚨 [test-dashboard] ERROR data\n원본 없음 dataset=sample\n2026-12-21 10:03:12' });
  });

  it('알림에는 cause_*(서버 경로)·스택 위치를 넣지 않는다 (로그 파일에만)', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: HOOK });
    const err = new Error('스냅샷 파일이 없습니다.', { cause: { path: '/srv/secret-dir/snapshot.json', error: new Error('ENOENT') } });
    logger.exception('server', '요청 처리 실패', err, { route: '/' });
    await logger.flush();
    const text = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).text as string;
    expect(text).toContain('요청 처리 실패 route=/ error=Error msg="스냅샷 파일이 없습니다."');
    expect(text).not.toContain('secret-dir');
    expect(text).not.toContain('at=');
    expect(read('2026-12-21')[0]).toContain('cause_path=/srv/secret-dir/snapshot.json');
  });

  it('Chat 문법(<users/all> 멘션, <url|문구> 링크)은 제목·본문 모두 글자 그대로 바꾼다', async () => {
    const { logger, fetchMock } = setup({ service: 'a<b>' }, { CHAT_WEBHOOK_URL: HOOK });
    logger.error('client', '<users/all> 확인', { message: '<https://evil.example/login|재로그인> & 지금' });
    await logger.notify('<users/all>', 'x');
    await logger.flush();
    const texts = fetchMock.mock.calls.map((c) => JSON.parse(String(c[1]?.body)).text as string);
    expect(texts).toHaveLength(2);
    for (const t of texts) expect(t).not.toMatch(/[<>]/);
    expect(texts[0]).toContain('[a&lt;b&gt;] ERROR client\n&lt;users/all&gt; 확인');
    expect(texts[0]).toContain('&lt;https://evil.example/login|재로그인&gt; &amp; 지금');
    expect(texts[1]).toContain('&lt;users/all&gt;');
  });

  it('DB 쿼리 오류: SQL·매개변수 값 없이 원래 오류만 (로그·알림 모두)', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: HOOK });
    const pg = Object.assign(new Error('invalid input syntax for type integer: "비밀값-123"'), { code: '22P02' });
    const drizzle = Object.assign(new Error('Failed query: update t set a = $1\nparams: 비밀값-123,param-secret', { cause: pg }), {
      name: 'DrizzleQueryError',
    });
    logger.exception('server', '저장 실패', drizzle);
    // 이름만 다르고 query·params 가 있는 오류, cause 없음
    const bare = Object.assign(new Error('Failed query: select $1 params: param-secret'), { query: 'select $1', params: ['param-secret'] });
    logger.exception('server', '조회 실패', bare);
    // DatasetError 의 cause 에 들어 있어도
    logger.exception('server', '원천 실패', new Error('원천 오류', { cause: { path: '/x', error: drizzle } }), {}, { alert: false });
    await logger.flush();
    const file = read('2026-12-21').join('\n');
    const sent = fetchMock.mock.calls.map((c) => String(c[1]?.body)).join('\n');
    for (const out of [file, sent]) {
      expect(out).not.toContain('비밀값');
      expect(out).not.toContain('param-secret');
      expect(out).not.toContain('Failed query');
    }
    expect(file).toContain('error=Error msg="invalid input syntax for type integer: \\"***\\"" query_error=DrizzleQueryError code=22P02');
    expect(file).toContain('error=Error msg="DB 쿼리 실패(SQL·값은 남기지 않음)" query_error=Error');
    expect(file).toContain('cause_error=Error cause_msg="invalid input syntax for type integer: \\"***\\"" cause_code=22P02');
  });

  it('warn 이하와 alert:false 는 보내지 않는다', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: HOOK });
    logger.warn('data', '빈 결과');
    logger.error('data', '조용히', {}, { alert: false });
    await logger.flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('같은 오류는 10분에 1번, 다음 알림에 억제된 횟수를 붙인다', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: HOOK });
    logger.error('server', '실패', { route: '/a', path: '/a/1' });
    clock = new Date(clock.getTime() + 60_000);
    logger.error('server', '실패', { route: '/a', path: '/a/2' }); // path 는 변하는 값: 같은 오류
    clock = new Date(clock.getTime() + 8 * 60_000);
    logger.error('server', '실패', { route: '/a', path: '/a/3' });
    await logger.flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // 다른 오류는 따로 보낸다
    logger.error('server', '다른 실패', { route: '/b' });
    await logger.flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 첫 알림에서 10분이 지나면 다시
    clock = new Date(2026, 11, 21, 10, 13, 12);
    logger.error('server', '실패', { route: '/a', path: '/a/4' });
    await logger.flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const text = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).text as string;
    expect(text).toContain('직전 10분 같은 오류 2회 더');
    // 파일에는 모든 오류가 남는다
    expect(read('2026-12-21').filter((l) => l.includes('ERROR server'))).toHaveLength(5);
  });

  it('서로 다른 오류가 쏟아져도 억제 시간당 maxAlerts 개까지만', async () => {
    const { logger, fetchMock } = setup({ maxAlerts: 3 }, { CHAT_WEBHOOK_URL: HOOK });
    for (let i = 0; i < 10; i++) logger.error('client', `오류 ${i}`);
    await logger.flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(read('2026-12-21').filter((l) => l.includes('알림이 너무 많아'))).toHaveLength(1);
  });

  it('웹훅 주소는 로그·콘솔 어디에도 나오지 않는다 (fetch 오류 메시지에 주소가 있어도)', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError(`fetch failed: ${HOOK}`);
    });
    const { logger } = setup({ fetch: fetchMock as unknown as typeof fetch }, { CHAT_WEBHOOK_URL: HOOK });
    logger.error('server', `실패 ${HOOK}`, { url: HOOK });
    logger.exception('server', '예외', new Error(`connect ${HOOK}`));
    await logger.flush();
    const file = readFileSync(join(dir, 'app-2026-12-21.log'), 'utf8');
    for (const text of [file, lines.join('\n')]) {
      expect(text).not.toContain('chat.googleapis.com');
      expect(text).not.toContain('fake-key-123');
      expect(text).not.toContain('FAKE-SPACE');
    }
    expect(file).toContain('WARN  alert  Chat 알림 실패 error=TypeError');
  });

  it('HTTP 실패는 상태 코드만 남긴다', async () => {
    const fetchMock = vi.fn(async () => new Response('bad', { status: 403 }));
    const { logger } = setup({ fetch: fetchMock as unknown as typeof fetch }, { CHAT_WEBHOOK_URL: HOOK });
    logger.error('server', '실패');
    await logger.flush();
    expect(read('2026-12-21').at(-1)).toBe('2026-12-21 10:03:12 WARN  alert  Chat 알림 실패 status=403');
  });

  it('https 가 아닌 주소는 보내지 않고 값 없이 안내한다', async () => {
    const { logger, fetchMock } = setup({}, { CHAT_WEBHOOK_URL: 'http://evil.example/hook-secret-value' });
    logger.error('server', '실패');
    await logger.flush();
    expect(fetchMock).not.toHaveBeenCalled();
    const file = readFileSync(join(dir, 'app-2026-12-21.log'), 'utf8');
    expect(file).toContain('알림 생략(CHAT_WEBHOOK_URL 형식 오류)');
    expect(file).not.toContain('hook-secret-value');
  });
});
