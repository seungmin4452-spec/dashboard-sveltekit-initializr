import type { RequestEvent } from '@sveltejs/kit';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Category, Fields, Level } from '../src/format.ts';
import { createLogger, errorFields, type Logger } from '../src/logger.ts';
import { createClientErrorEndpoint, createHandle, createHandleError, pickClientFields } from '../src/sveltekit.ts';

interface Entry {
  level: Level;
  category: Category;
  message: string;
  fields: Fields;
}

function memoryLogger(): Logger & { entries: Entry[] } {
  const entries: Entry[] = [];
  const log = (level: Level, category: Category, message: string, fields: Fields = {}) => {
    entries.push({ level, category, message, fields });
  };
  return {
    entries,
    service: 'test',
    dir: '',
    log,
    debug: (c, m, f) => log('debug', c, m, f),
    info: (c, m, f) => log('info', c, m, f),
    warn: (c, m, f) => log('warn', c, m, f),
    error: (c, m, f) => log('error', c, m, f),
    exception: (c, m, e, f = {}, o = {}) => log(o.level ?? 'error', c, m, { ...f, ...errorFields(e) }),
    notify: async () => {},
    flush: async () => {},
  };
}

function fakeEvent(init: {
  url?: string;
  method?: string;
  route?: string | null;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  locals?: Record<string, unknown>;
  address?: string;
}): RequestEvent {
  const url = new URL(init.url ?? 'http://app.test/kpi/api/datasets/sample?token=secret-q');
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers: init.headers,
    body: init.body ?? null,
    // @ts-expect-error Node fetch: 스트림 본문
    duplex: 'half',
  });
  return {
    url,
    request,
    route: { id: init.route === undefined ? '/api/datasets/[id]' : init.route },
    locals: init.locals ?? {},
    getClientAddress: () => init.address ?? '10.0.0.1',
  } as unknown as RequestEvent;
}

class DatasetError extends Error {
  constructor(public status: number, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DatasetError';
  }
}

describe('createHandle', () => {
  it('5xx 응답만 api ERROR 로 남기고 쿼리·헤더는 남기지 않는다', async () => {
    const logger = memoryLogger();
    const handle = createHandle({ logger });
    const event = fakeEvent({ headers: { cookie: 'sid=abc', authorization: 'Bearer zzz' } });
    await handle({ event, resolve: async () => new Response('{}', { status: 200 }) });
    expect(logger.entries).toEqual([]);
    await handle({ event, resolve: async () => new Response('{}', { status: 503 }) });
    expect(logger.entries).toEqual([
      {
        level: 'error',
        category: 'api',
        message: '요청 실패',
        fields: { method: 'GET', route: '/api/datasets/[id]', path: '/kpi/api/datasets/sample', status: 503 },
      },
    ]);
    expect(JSON.stringify(logger.entries)).not.toMatch(/secret-q|sid=abc|zzz/);
  });

  it('locals.user 의 id·role 만 붙인다 (이메일 제외)', async () => {
    const logger = memoryLogger();
    const handle = createHandle({ logger });
    const event = fakeEvent({ locals: { user: { id: 'u12', role: 'admin', email: 'a@example.com' } } });
    await handle({ event, resolve: async () => new Response(null, { status: 500 }) });
    expect(logger.entries[0].fields).toMatchObject({ user: 'u12', role: 'admin' });
    expect(JSON.stringify(logger.entries)).not.toContain('a@example.com');
  });
});

describe('locals.datasetError (라우트가 잡아서 응답으로 바꾼 오류)', () => {
  const caught = () =>
    new DatasetError(503, '스냅샷 파일이 없습니다.', {
      cause: { path: '/srv/secret-dir/snapshot.json', error: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
    });

  it('handle: 5xx 줄에 오류·cause_* 를 붙인다 (status 는 응답 값)', async () => {
    const logger = memoryLogger();
    const event = fakeEvent({ locals: { datasetError: caught() } });
    await createHandle({ logger })({ event, resolve: async () => new Response('{}', { status: 502 }) });
    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0].fields).toMatchObject({
      route: '/api/datasets/[id]',
      error: 'DatasetError',
      msg: '스냅샷 파일이 없습니다.',
      status: 502,
      cause_path: '/srv/secret-dir/snapshot.json',
      cause_code: 'ENOENT',
    });
  });

  it('handleError(app 5xx): 같은 줄에 cause_* 를 붙이고 handle 은 다시 남기지 않는다', async () => {
    const logger = memoryLogger();
    const handle = createHandle({ logger });
    const handleError = createHandleError({ logger });
    const event = fakeEvent({ route: '/', locals: {} });
    await handle({
      event,
      resolve: async (e) => {
        (e.locals as Record<string, unknown>).datasetError = caught();
        await handleError({ kind: 'app', error: { status: 503, message: '스냅샷 파일이 없습니다.' }, event: { ...e } as RequestEvent });
        return new Response(null, { status: 503 });
      },
    });
    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0].fields).toMatchObject({ kind: 'app', status: 503, cause_path: '/srv/secret-dir/snapshot.json' });
  });

  it('Error 가 아닌 값·없음도 던지지 않는다', async () => {
    const logger = memoryLogger();
    const handle = createHandle({ logger });
    await handle({ event: fakeEvent({ locals: { datasetError: 'x' } }), resolve: async () => new Response(null, { status: 500 }) });
    await handle({ event: fakeEvent({ locals: undefined }), resolve: async () => new Response(null, { status: 500 }) });
    expect(logger.entries[0].fields).toMatchObject({ error: 'string', msg: 'x' });
    expect(logger.entries).toHaveLength(2);
  });

  it('실제 로거: 파일에는 cause_path, 알림·응답에는 없다', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wiax-log-hook-'));
    try {
      const fetchMock = vi.fn(async (..._a: Parameters<typeof fetch>) => new Response('{}'));
      const logger = createLogger({
        dir,
        console: false,
        env: { CHAT_WEBHOOK_URL: 'https://hooks.example.test/fake' },
        fetch: fetchMock as unknown as typeof fetch,
      });
      const response = await createHandle({ logger })({
        event: fakeEvent({ locals: { datasetError: caught() } }),
        resolve: async () => Response.json({ error: '스냅샷 파일이 없습니다.' }, { status: 503 }),
      });
      await logger.flush();
      const [file] = readdirSync(dir);
      expect(readFileSync(join(dir, file), 'utf8')).toContain('cause_path=/srv/secret-dir/snapshot.json');
      expect(String(fetchMock.mock.calls[0][1]?.body)).not.toContain('secret-dir');
      expect(await response.text()).not.toContain('secret-dir');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('createHandleError', () => {
  it('처리되지 않은 예외: server ERROR + cause, 응답은 기본값(undefined)', async () => {
    const logger = memoryLogger();
    const handleError = createHandleError({ logger });
    const event = fakeEvent({});
    const result = await handleError({ kind: 'unknown', error: new TypeError('x is undefined'), event });
    expect(result).toBeUndefined();
    expect(logger.entries[0]).toMatchObject({
      level: 'error',
      category: 'server',
      message: '요청 처리 실패',
      fields: { route: '/api/datasets/[id]', path: '/kpi/api/datasets/sample', error: 'TypeError', msg: 'x is undefined' },
    });
  });

  it('DatasetError: cause(서버 경로)는 로그에만, 응답은 status·message 만', async () => {
    const logger = memoryLogger();
    const handleError = createHandleError({ logger });
    const err = new DatasetError(503, '스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.', {
      cause: { path: '/srv/app/secret-dir/snapshot.json', error: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
    });
    const result = await handleError({ kind: 'unknown', error: err, event: fakeEvent({}) });
    expect(result).toEqual({ status: 503, message: '스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.' });
    expect(JSON.stringify(result)).not.toContain('secret-dir');
    expect(logger.entries[0].fields).toMatchObject({ cause_path: '/srv/app/secret-dir/snapshot.json', cause_code: 'ENOENT', status: 503 });
  });

  it('DatasetError 4xx 는 warn', async () => {
    const logger = memoryLogger();
    const result = await createHandleError({ logger })({ kind: 'unknown', error: new DatasetError(404, '알 수 없는 데이터셋'), event: fakeEvent({}) });
    expect(result).toEqual({ status: 404, message: '알 수 없는 데이터셋' });
    expect(logger.entries[0]).toMatchObject({ level: 'warn', category: 'api' });
  });

  it('error(5xx) 앱 오류는 api ERROR, 404 는 남기지 않는다', async () => {
    const logger = memoryLogger();
    const handleError = createHandleError({ logger });
    await handleError({ kind: 'framework', error: { status: 404, message: 'Not Found' }, event: fakeEvent({}) });
    await handleError({ kind: 'app', error: { status: 400, message: '잘못된 요청' }, event: fakeEvent({}) });
    expect(logger.entries).toEqual([]);
    await handleError({ kind: 'app', error: { status: 503, message: '데이터를 불러오지 못했습니다.' }, event: fakeEvent({}) });
    expect(logger.entries[0]).toMatchObject({ level: 'error', category: 'api', fields: { status: 503, kind: 'app' } });
  });

  it('handleError 가 남긴 요청은 handle 이 다시 남기지 않는다', async () => {
    const logger = memoryLogger();
    const handle = createHandle({ logger });
    const handleError = createHandleError({ logger });
    const event = fakeEvent({});
    await handle({
      event,
      resolve: async (e) => {
        // SvelteKit 은 handleError 에 다른 event 객체를 넘길 수 있다(request·locals 는 같다)
        await handleError({ kind: 'unknown', error: new Error('boom'), event: { ...e } as RequestEvent });
        return new Response(null, { status: 500 });
      },
    });
    expect(logger.entries).toHaveLength(1);
  });

  it('로거가 던져도 handleError 는 던지지 않는다', async () => {
    const logger = memoryLogger();
    logger.exception = () => {
      throw new Error('disk');
    };
    await expect(Promise.resolve(createHandleError({ logger })({ kind: 'unknown', error: new Error('x'), event: fakeEvent({}) }))).resolves.toBeUndefined();
  });
});

describe('createClientErrorEndpoint', () => {
  const post = (body: string, extra: Partial<Parameters<typeof fakeEvent>[0]> = {}) =>
    fakeEvent({
      url: 'http://app.test/kpi/api/client-errors',
      method: 'POST',
      route: '/api/client-errors',
      headers: { 'content-type': 'application/json', origin: 'http://app.test', ...(extra.headers ?? {}) },
      body,
      ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'headers')),
    });

  it('허용 필드만, 길이를 잘라 client WARN 으로 남기고(알림 없음) 204', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger });
    const res = await endpoint(
      post(
        JSON.stringify({
          kind: 'error',
          message: 'm'.repeat(500),
          source: 'http://app.test/kpi/_app/x.js?v=1&token=t',
          line: 12,
          page: '/kpi/?token=secret',
          user: 'spoofed-admin',
          cookie: 'sid=1',
        }),
      ),
    );
    expect(res.status).toBe(204);
    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0]).toMatchObject({ level: 'warn', category: 'client' });
    const { fields } = logger.entries[0];
    expect(fields).toEqual({ kind: 'error', message: `${'m'.repeat(300)}…`, source: 'http://app.test/kpi/_app/x.js', line: 12, page: '/kpi/' });
    expect(JSON.stringify(logger.entries)).not.toMatch(/spoofed|sid=1|secret/);
  });

  it('배열은 최대 maxItems 개, 모르는 kind 는 버린다', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger, maxItems: 3 });
    const items = [{ kind: 'click' }, ...Array.from({ length: 5 }, (_, i) => ({ kind: 'rejection', message: `r${i}` }))];
    expect((await endpoint(post(JSON.stringify(items)))).status).toBe(204);
    expect(logger.entries.map((e) => e.fields.message)).toEqual(['r0', 'r1']);
  });

  it('사용자는 서버 locals 에서만 붙인다', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger });
    await endpoint(post(JSON.stringify({ kind: 'error', message: 'x' }), { locals: { user: { id: 'u1', role: 'viewer' } } }));
    expect(logger.entries[0].fields).toMatchObject({ user: 'u1', role: 'viewer' });
  });

  it('본문 크기 제한: content-length 또는 실제 크기가 넘으면 413', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger, maxBytes: 100 });
    const big = JSON.stringify({ kind: 'error', message: 'x'.repeat(200) });
    expect((await endpoint(post(big))).status).toBe(413);
    // content-length 없이 스트림으로 와도
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    expect((await endpoint(post(stream as unknown as string))).status).toBe(413);
    expect(logger.entries).toEqual([]);
  });

  it('JSON 이 아니면 400', async () => {
    const logger = memoryLogger();
    expect((await createClientErrorEndpoint({ logger })(post('not json'))).status).toBe(400);
  });

  it('Origin 은 호스트만 비교한다 (adapter-node 가 ORIGIN 없이 https 로 가정해도 로컬 http 허용)', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger });
    const event = fakeEvent({
      url: 'https://127.0.0.1:4173/kpi/api/client-errors',
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:4173' },
      body: '{"kind":"error","message":"x"}',
    });
    expect((await endpoint(event)).status).toBe(204);
    const other = fakeEvent({ url: 'https://127.0.0.1:4173/x', method: 'POST', headers: { origin: 'http://127.0.0.1:9999' }, body: '{}' });
    expect((await endpoint(other)).status).toBe(403);
    const nullOrigin = fakeEvent({ url: 'https://127.0.0.1:4173/x', method: 'POST', headers: { origin: 'null' }, body: '{}' });
    expect((await endpoint(nullOrigin)).status).toBe(403);
  });

  it('다른 출처 요청은 403', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger });
    expect((await endpoint(post('{"kind":"error"}', { headers: { origin: 'http://evil.test' } }))).status).toBe(403);
    expect((await endpoint(post('{"kind":"error"}', { headers: { 'sec-fetch-site': 'cross-site' } }))).status).toBe(403);
    expect(logger.entries).toEqual([]);
  });

  it('Origin·Sec-Fetch-Site 가 둘 다 없으면 403, Sec-Fetch-Site same-origin 만 있으면 허용', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger });
    const url = 'http://app.test/kpi/api/client-errors';
    const body = '{"kind":"error","message":"x"}';
    const none = fakeEvent({ url, method: 'POST', headers: { 'content-type': 'application/json' }, body });
    expect((await endpoint(none)).status).toBe(403);
    expect(logger.entries).toEqual([]);
    const siteOnly = fakeEvent({ url, method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body });
    expect((await endpoint(siteOnly)).status).toBe(204);
  });

  it('alert: true 면 client ERROR (logger 가 알림을 보낸다)', async () => {
    const logger = memoryLogger();
    const endpoint = createClientErrorEndpoint({ logger, alert: true });
    expect((await endpoint(post('{"kind":"error","message":"x"}'))).status).toBe(204);
    expect(logger.entries).toEqual([expect.objectContaining({ level: 'error', category: 'client', message: '프론트 오류' })]);
  });

  it('기본(알림 꺼짐): 실제 로거로 웹훅을 부르지 않는다', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wiax-log-client-'));
    try {
      const fetchMock = vi.fn(async () => new Response('{}'));
      const logger = createLogger({
        dir,
        env: { CHAT_WEBHOOK_URL: 'https://chat.googleapis.com/v1/spaces/FAKE/messages?key=k&token=t' },
        fetch: fetchMock as unknown as typeof fetch,
        console: false,
      });
      const endpoint = createClientErrorEndpoint({ logger });
      expect((await endpoint(post('{"kind":"error","message":"<users/all> 긴급"}'))).status).toBe(204);
      await logger.flush();
      expect(fetchMock).not.toHaveBeenCalled();
      const text = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('');
      expect(text).toContain('WARN  client 프론트 오류');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('빈도 제한: 주소당·전체 분당 횟수를 넘으면 429, 1분 뒤 풀린다', async () => {
    const logger = memoryLogger();
    let t = 0;
    const endpoint = createClientErrorEndpoint({ logger, perClientPerMinute: 2, totalPerMinute: 3, now: () => t });
    const body = '{"kind":"error","message":"x"}';
    expect((await endpoint(post(body, { address: 'a' }))).status).toBe(204);
    expect((await endpoint(post(body, { address: 'a' }))).status).toBe(204);
    expect((await endpoint(post(body, { address: 'a' }))).status).toBe(429);
    expect((await endpoint(post(body, { address: 'b' }))).status).toBe(204);
    expect((await endpoint(post(body, { address: 'c' }))).status).toBe(429);
    expect(logger.entries.filter((e) => e.category === 'client' && e.message === '프론트 오류')).toHaveLength(3);
    expect(logger.entries.filter((e) => e.message.includes('빈도 제한'))).toHaveLength(1);
    t = 60_000;
    expect((await endpoint(post(body, { address: 'a' }))).status).toBe(204);
  });
});

describe('pickClientFields', () => {
  it('status·line 은 범위 안의 정수만', () => {
    expect(pickClientFields({ kind: 'app', status: 503, line: -1, message: '' })).toEqual({ kind: 'app', status: 503 });
    expect(pickClientFields({ kind: 'app', status: '9999', line: '12' })).toEqual({ kind: 'app', line: 12 });
    expect(pickClientFields({ kind: 'nope' })).toBeUndefined();
  });
});
