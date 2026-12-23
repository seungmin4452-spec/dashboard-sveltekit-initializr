import { createHash, webcrypto } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { memoryStore, sha256Hex } from '@wiax/dashboard-auth';
import { beforeAll, describe, expect, it } from 'vitest';
import { authMode, createStarterAuth, jsonLogger, missingAuthConfig, SESSION_COOKIE } from './auth.ts';
import { composeHandle, SECURITY_HEADERS } from './security.ts';

/**
 * 스타터 웹 로그인 시험. Google 은 모의(토큰 엔드포인트 = 가짜 fetch, JWKS = 로컬 RSA 공개 키). 실제 Google 은 부르지 않는다.
 */

const ORIGIN = 'https://dash.example.com';
const BASE = '/starter';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const CLIENT_SECRET = `test-secret-${Math.random().toString(36).slice(2)}`;
const ENV = {
  STARTER_AUTH: 'google',
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
  ALLOWED_DOMAIN: 'example.com',
  ADMIN_EMAILS: '',
  ORIGIN,
};

/** 브라우저처럼 쿠키를 들고 다니는 병 */
class Browser {
  jar = new Map<string, string>();
  event(path: string, init: RequestInit & { routeId?: string | null } = {}): RequestEvent {
    const url = new URL(path, ORIGIN);
    const store = new Map(this.jar);
    const cookies = {
      get: (name: string) => store.get(name),
      getAll: () => [...store].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string, opts: { maxAge?: number } = {}) => {
        store.set(name, value);
        if (opts.maxAge === 0 || value === '') this.jar.delete(name);
        else this.jar.set(name, value);
      },
      delete: (name: string) => {
        store.delete(name);
        this.jar.delete(name);
      },
      serialize: (name: string, value: string) => `${name}=${value}; Path=${BASE}`,
      parse: () => ({}),
    };
    return {
      url,
      request: new Request(url, init),
      cookies,
      locals: {},
      route: { id: init.routeId === undefined ? '/' : init.routeId },
    } as unknown as RequestEvent;
  }
}

const page = async () => new Response('page', { headers: { 'content-type': 'text/html' } });

// --- 모의 Google ---------------------------------------------------------------
let keys: webcrypto.CryptoKeyPair;
const b64url = (v: string | Uint8Array) => Buffer.from(v).toString('base64url');

async function signIdToken(claims: Record<string, unknown>): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1' }));
  const body = b64url(JSON.stringify(claims));
  const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

interface Grant {
  claims: Record<string, unknown>;
}

function mockGoogle() {
  const codes = new Map<string, Grant & { challenge: string; nonce: string }>();
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body ?? ''));
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (form.get('client_id') !== CLIENT_ID || form.get('client_secret') !== CLIENT_SECRET) return json(401, { error: 'invalid_client' });
    if (form.get('redirect_uri') !== `${ORIGIN}${BASE}/login/google/callback`) return json(400, { error: 'redirect_uri_mismatch' });
    const grant = codes.get(form.get('code') ?? '');
    if (!grant) return json(400, { error: 'invalid_grant' });
    if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== grant.challenge) return json(400, { error: 'invalid_grant' });
    const now = Math.floor(Date.now() / 1000);
    const idToken = await signIdToken({ iss: 'https://accounts.google.com', aud: CLIENT_ID, iat: now, exp: now + 3600, nonce: grant.nonce, ...grant.claims });
    return json(200, { id_token: idToken, token_type: 'Bearer' });
  }) as typeof fetch;
  return {
    google: { fetch: fetchFn, jwks: async () => keys.publicKey, endpoints: { token: 'https://mock.invalid/token' } },
    /** 사용자가 Google 에서 동의한 것처럼: 인가 주소의 값으로 코드를 발급한다 */
    consent(authorizationUrl: string, grant: Grant) {
      const u = new URL(authorizationUrl);
      const code = `4/${Math.random().toString(36).slice(2)}`;
      codes.set(code, { ...grant, challenge: u.searchParams.get('code_challenge') ?? '', nonce: u.searchParams.get('nonce') ?? '' });
      return { code, state: u.searchParams.get('state') ?? '' };
    },
  };
}

function capture() {
  const lines: string[] = [];
  return { lines, logger: jsonLogger((_level, line) => lines.push(line)) };
}

beforeAll(async () => {
  keys = (await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as webcrypto.CryptoKeyPair;
});

// --- 시험 -----------------------------------------------------------------------

describe('설정', () => {
  it('STARTER_AUTH: 비었거나 off 면 꺼짐, google 이면 켜짐, 그 밖은 invalid (공백·대소문자 무시)', () => {
    expect(authMode({})).toBe('off');
    expect(authMode({ STARTER_AUTH: '' })).toBe('off');
    expect(authMode({ STARTER_AUTH: '  ' })).toBe('off');
    expect(authMode({ STARTER_AUTH: 'off' })).toBe('off');
    expect(authMode({ STARTER_AUTH: ' OFF ' })).toBe('off');
    expect(authMode({ STARTER_AUTH: ' google ' })).toBe('google');
    expect(authMode({ STARTER_AUTH: 'Google' })).toBe('google');
    for (const v of ['on', 'true', '1', 'gogle', 'google,off']) expect(authMode({ STARTER_AUTH: v }), v).toBe('invalid');
  });

  it('빠진 설정은 키 이름만 돌려준다', () => {
    expect(missingAuthConfig(ENV)).toEqual([]);
    expect(missingAuthConfig({ STARTER_AUTH: 'google' })).toEqual(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ALLOWED_DOMAIN']);
    expect(missingAuthConfig({ ...ENV, ALLOWED_DOMAIN: 'not a domain' })).toEqual(['ALLOWED_DOMAIN']);
    expect(missingAuthConfig({ ...ENV, ORIGIN: 'https://x.example.com/path' })).toEqual(['ORIGIN']);
    expect(missingAuthConfig({ ...ENV, ORIGIN: '' })).toEqual([]);
  });
});

describe('꺼짐 (기본)', () => {
  it('모든 경로가 그대로 통과, 로그인 라우트용 auth 없음', async () => {
    const s = createStarterAuth({}, { basePath: BASE });
    expect(s.mode).toBe('off');
    expect(s.auth).toBeNull();
    const b = new Browser();
    const res = await composeHandle(s.handle)({ event: b.event(`${BASE}/api/metadata`), resolve: page });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('page');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });
});

describe('잘못된 STARTER_AUTH 값 (fail closed)', () => {
  it('보호 경로는 503, /health·/_app 은 열림, 로그인 라우트 없음, 경고 로그 한 줄(값은 잘라서)', async () => {
    const { lines, logger } = capture();
    const s = createStarterAuth({ ...ENV, STARTER_AUTH: ' on' }, { basePath: BASE, logger });
    expect(s.mode).toBe('invalid');
    expect(s.ready).toBe(false);
    expect(s.auth).toBeNull();
    const handle = composeHandle(s.handle);
    const b = new Browser();

    const html = await handle({ event: b.event(`${BASE}/`), resolve: page });
    expect(html.status).toBe(503);
    expect(html.headers.get('x-frame-options')).toBe('DENY');
    const api = await handle({ event: b.event(`${BASE}/api/metadata`), resolve: page });
    expect(api.status).toBe(503);
    expect(api.headers.get('content-type')).toContain('application/json');
    expect((await handle({ event: b.event(`${BASE}/login`), resolve: page })).status).toBe(503);
    expect((await handle({ event: b.event(`${BASE}/health`), resolve: page })).status).toBe(200);
    expect((await handle({ event: b.event(`${BASE}/_app/immutable/x.js`), resolve: page })).status).toBe(200);

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]);
    expect(entry).toMatchObject({ event: 'starter.auth', level: 'warn', value: 'on' });
    expect(lines[0]).not.toContain(CLIENT_SECRET);
  });

  it('긴 값은 20자로 잘라 로그에 남긴다', () => {
    const { lines, logger } = capture();
    createStarterAuth({ STARTER_AUTH: `x${'y'.repeat(100)}` }, { basePath: BASE, logger });
    createStarterAuth({ STARTER_AUTH: 'a\n"b' }, { basePath: BASE, logger });
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).value).toBe(`x${'y'.repeat(19)}…`);
    // 줄바꿈·따옴표는 JSON 이스케이프되어 로그 한 줄을 깨지 않는다
    expect(lines[1]).not.toContain('\n');
    expect(JSON.parse(lines[1]).value).toBe('a\n"b');
  });

  it('함수형 basePath 로도 /health 를 연다', async () => {
    const s = createStarterAuth({ STARTER_AUTH: 'yes' }, { basePath: () => BASE, logger: capture().logger });
    const b = new Browser();
    expect((await s.handle({ event: b.event(`${BASE}/health`), resolve: page })).status).toBe(200);
    expect((await s.handle({ event: b.event(`${BASE}/`), resolve: page })).status).toBe(503);
  });
});

describe('켜짐 + 설정 없음 (fail closed)', () => {
  const { lines, logger } = capture();
  // client secret 만 있고 나머지가 빠진 상태: 비밀값이 응답·로그에 나오면 안 된다
  const s = createStarterAuth({ STARTER_AUTH: 'google', GOOGLE_CLIENT_SECRET: CLIENT_SECRET }, { basePath: BASE, logger });
  const handle = composeHandle(s.handle);

  it('화면·API 는 503, 비밀값 미노출', async () => {
    expect(s.ready).toBe(false);
    const b = new Browser();
    const html = await handle({ event: b.event(`${BASE}/`), resolve: page });
    expect(html.status).toBe(503);
    const api = await handle({ event: b.event(`${BASE}/api/starter.zip?slug=x`), resolve: page });
    expect(api.status).toBe(503);
    expect(api.headers.get('content-type')).toContain('application/json');
    const body = (await html.text()) + (await api.text());
    expect(body).not.toContain(CLIENT_SECRET);
    expect(body).not.toContain('GOOGLE_');
    expect(api.headers.get('x-content-type-options')).toBe('nosniff');
    expect(lines.join('\n')).toContain('"missing":["GOOGLE_CLIENT_ID","ALLOWED_DOMAIN"]');
    expect(lines.join('\n')).not.toContain(CLIENT_SECRET);
  });

  it('/login 은 열려 설정 없음 안내, 로그인 시작은 config 오류로 되돌림', async () => {
    const b = new Browser();
    expect((await handle({ event: b.event(`${BASE}/login`), resolve: page })).status).toBe(200);
    const start = s.auth!.startLogin(b.event(`${BASE}/login/google`));
    expect(start.status).toBe(302);
    expect(start.headers.get('location')).toBe(`${BASE}/login?error=config`);
  });

  it('/health 는 열린다', async () => {
    const b = new Browser();
    const res = await handle({ event: b.event(`${BASE}/health`, { routeId: '/health' }), resolve: async () => new Response('ok') });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });
});

describe('켜짐 + 설정 있음', () => {
  it('비로그인: 화면은 /login 으로 302, API 는 401 JSON, 공개 경로는 통과', async () => {
    const s = createStarterAuth(ENV, { basePath: BASE, logger: capture().logger });
    expect(s.ready).toBe(true);
    const handle = composeHandle(s.handle);
    const b = new Browser();

    const home = await handle({ event: b.event(`${BASE}/`), resolve: page });
    expect(home.status).toBe(302);
    expect(home.headers.get('location')).toBe(`${BASE}/login`);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(home.headers.get(k)).toBe(v);

    const deep = await handle({ event: b.event(`${BASE}/?slug=sales&features=`), resolve: page });
    expect(deep.headers.get('location')).toBe(`${BASE}/login?redirectTo=${encodeURIComponent(`${BASE}/?slug=sales&features=`)}`);

    for (const path of ['/api/metadata', '/api/preview?slug=x', '/api/starter.zip?slug=x']) {
      const res = await handle({ event: b.event(`${BASE}${path}`), resolve: page });
      expect(res.status, path).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: '로그인이 필요합니다.' });
    }

    for (const path of ['/login', '/login?error=domain', '/_app/immutable/x.js']) {
      expect((await handle({ event: b.event(`${BASE}${path}`), resolve: page })).status, path).toBe(200);
    }
    const health = await handle({ event: b.event(`${BASE}/health`, { routeId: '/health' }), resolve: page });
    expect(health.status).toBe(200);
  });

  it('메모리 세션으로 로그인된 요청은 통과하고 locals.user 가 채워진다', async () => {
    const store = memoryStore();
    const s = createStarterAuth(ENV, { basePath: BASE, store, logger: capture().logger });
    const now = new Date();
    const { user } = await store.upsertUser({ profile: { sub: 'g-1', email: 'kim@example.com', name: '김' }, grantAdmin: false, now });
    const token = 'A'.repeat(43);
    await store.createSession({ id: sha256Hex(token), userId: user.id, expiresAt: new Date(now.getTime() + 3600_000), createdAt: now, lastSeenAt: now });

    const b = new Browser();
    b.jar.set(SESSION_COOKIE, token);
    const event = b.event(`${BASE}/api/metadata`);
    const res = await composeHandle(s.handle)({ event, resolve: page });
    expect(res.status).toBe(200);
    expect(event.locals.user).toMatchObject({ id: user.id, role: 'user', email: 'kim@example.com' });

    // 다른 쿠키 이름이나 모르는 토큰은 로그인으로 보지 않는다
    const other = new Browser();
    other.jar.set('wiax_session', token);
    expect((await composeHandle(s.handle)({ event: other.event(`${BASE}/api/metadata`), resolve: page })).status).toBe(401);
    const bad = new Browser();
    bad.jar.set(SESSION_COOKIE, 'B'.repeat(43));
    expect((await composeHandle(s.handle)({ event: bad.event(`${BASE}/`), resolve: page })).status).toBe(302);
  });

  it('모의 Google 로 로그인 → 돌아가기 → 로그아웃 (로그에 이메일 없음)', async () => {
    const g = mockGoogle();
    const { lines, logger } = capture();
    const s = createStarterAuth(ENV, { basePath: BASE, google: g.google, logger });
    const auth = s.auth!;
    const handle = composeHandle(s.handle);
    const b = new Browser();

    const start = auth.startLogin(b.event(`${BASE}/login/google?redirectTo=${encodeURIComponent(`${BASE}/?slug=sales`)}`));
    expect(start.status).toBe(302);
    const location = start.headers.get('location')!;
    const authUrl = new URL(location);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(`${ORIGIN}${BASE}/login/google/callback`);
    expect(authUrl.searchParams.get('hd')).toBe('example.com');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location).not.toContain(CLIENT_SECRET);

    const { code, state } = g.consent(location, { claims: { sub: 'g-1', email: 'Kim@Example.com', email_verified: true, hd: 'example.com', name: '김' } });
    const cb = await auth.callback(b.event(`${BASE}/login/google/callback?code=${encodeURIComponent(code)}&state=${state}`));
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe(`${BASE}/?slug=sales`);
    expect(b.jar.get(SESSION_COOKIE)).toMatch(/^[A-Za-z0-9_-]{43,}$/);

    const event = b.event(`${BASE}/`);
    const home = await handle({ event, resolve: page });
    expect(home.status).toBe(200);
    expect(event.locals.user?.email).toBe('kim@example.com');

    const to = await auth.logout(b.event(`${BASE}/?/logout`, { method: 'POST' }));
    expect(to).toBe(`${BASE}/login?loggedOut=1`);
    expect(b.jar.has(SESSION_COOKIE)).toBe(false);
    expect((await handle({ event: b.event(`${BASE}/`), resolve: page })).status).toBe(302);

    const log = lines.join('\n');
    expect(log).toContain('"event":"starter.auth"');
    expect(log).toContain('로그인');
    expect(log.toLowerCase()).not.toContain('kim@example.com');
    expect(log).not.toContain(CLIENT_SECRET);
    expect(log).not.toContain(code);
  });

  it('다른 도메인 계정은 거부 (고정 오류 코드로 /login)', async () => {
    const g = mockGoogle();
    const s = createStarterAuth(ENV, { basePath: BASE, google: g.google, logger: capture().logger });
    const b = new Browser();
    const start = s.auth!.startLogin(b.event(`${BASE}/login/google`));
    const { code, state } = g.consent(start.headers.get('location')!, { claims: { sub: 'g-2', email: 'lee@gmail.com', email_verified: true } });
    const cb = await s.auth!.callback(b.event(`${BASE}/login/google/callback?code=${encodeURIComponent(code)}&state=${state}`));
    expect(cb.headers.get('location')).toBe(`${BASE}/login?error=domain`);
    expect(b.jar.has(SESSION_COOKIE)).toBe(false);
  });

  it('base 경로를 요청마다 구하는 함수도 받는다 (운영: new URL(resolve("/"), event.url).pathname)', async () => {
    const s = createStarterAuth(ENV, { basePath: (event) => new URL('./', new URL(`${BASE}/`, event.url)).pathname, logger: capture().logger });
    const res = await s.handle({ event: new Browser().event(`${BASE}/`), resolve: page });
    expect(res.headers.get('location')).toBe(`${BASE}/login`);
  });
});
