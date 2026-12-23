import type { JWTPayload } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth, type AuthOptions } from '../src/auth.ts';
import { sha256Hex } from '../src/crypto.ts';
import { memoryStore, type AuthStore } from '../src/store.ts';
import type { AuthLogger, LocalsUser } from '../src/types.ts';
import { Browser, CLIENT_ID, CLIENT_SECRET, mockGoogle, okResolve, type MockGoogle } from './helpers.ts';

const ORIGIN = 'https://dash.example.com';
const APP = `${ORIGIN}/feed`;
let google: MockGoogle;

beforeAll(async () => {
  google = await mockGoogle();
});
afterAll(async () => {
  await google.close();
});

function setup(over: Partial<AuthOptions<undefined>> = {}) {
  const lines: string[] = [];
  const logger: AuthLogger = {
    info: (m, f) => lines.push(`info ${m} ${JSON.stringify(f ?? {})}`),
    warn: (m, f) => lines.push(`warn ${m} ${JSON.stringify(f ?? {})}`),
    error: (m, f) => lines.push(`error ${m} ${JSON.stringify(f ?? {})}`),
  };
  let clock = Date.now();
  const store = memoryStore();
  const auth = createAuth<undefined>({
    store,
    google: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, endpoints: google.endpoints },
    allowedDomains: 'example.com',
    adminEmails: 'Boss@Example.com',
    basePath: '/feed',
    origin: ORIGIN,
    logger,
    now: () => new Date(clock),
    ...over,
  });
  return {
    auth,
    store,
    lines,
    browser: new Browser(),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

type Ctx = ReturnType<typeof setup>;

const claimsFor = (email: string, extra: JWTPayload = {}): JWTPayload => ({
  sub: `sub-${email}`,
  email,
  email_verified: true,
  hd: email.split('@')[1],
  name: '홍길동',
  ...extra,
});

/** 로그인 시작 → (Google 에서 동의) → 콜백 직전까지. 콜백 URL 을 돌려준다 */
function startAndConsent(ctx: Ctx, claims: JWTPayload | ((nonce: string) => JWTPayload), opts: { redirectTo?: string; forge?: 'other-key' | 'none-alg'; state?: string } = {}) {
  const startUrl = `${APP}/login/google${opts.redirectTo ? `?redirectTo=${encodeURIComponent(opts.redirectTo)}` : ''}`;
  const res = ctx.auth.startLogin(ctx.browser.event(startUrl));
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.get('location')!);
  const p = loc.searchParams;
  const nonce = p.get('nonce')!;
  const c = typeof claims === 'function' ? claims(nonce) : { nonce, ...claims };
  const code = google.issueCode({ claims: c, challenge: p.get('code_challenge')!, redirectUri: p.get('redirect_uri')!, forge: opts.forge });
  return `${APP}/login/google/callback?state=${encodeURIComponent(opts.state ?? p.get('state')!)}&code=${encodeURIComponent(code)}`;
}

async function login(ctx: Ctx, email: string, opts: Parameters<typeof startAndConsent>[2] = {}) {
  const cb = startAndConsent(ctx, claimsFor(email), opts);
  return ctx.auth.callback(ctx.browser.event(cb));
}

async function request(ctx: Ctx, url: string, init: RequestInit & { isRemoteRequest?: boolean } = {}) {
  const locals: { user?: LocalsUser } = {};
  const res = await ctx.auth.handle({ event: ctx.browser.event(url, { ...init, locals }), resolve: okResolve } as never);
  return { res, locals };
}

describe('로그인 시작', () => {
  it('Google 로 302: state·nonce·PKCE(S256)·hd·리디렉트 URI(ORIGIN+base+콜백)', () => {
    const ctx = setup();
    const res = ctx.auth.startLogin(ctx.browser.event(`${APP}/login/google?redirectTo=%2Ffeed%2Fgrid`));
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const loc = new URL(res.headers.get('location')!);
    expect(`${loc.origin}${loc.pathname}`).toBe(google.endpoints.authorization);
    const p = loc.searchParams;
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('redirect_uri')).toBe(`${ORIGIN}/feed/login/google/callback`);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('hd')).toBe('example.com');
    expect(loc.toString()).not.toContain(CLIENT_SECRET);
    const flow = ctx.browser.lastSet('wiax_session_login')!;
    expect(flow.opts).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true, path: '/feed', maxAge: 600 });
    // 쿠키에는 verifier 가 서명과 함께 있지만 Google 로 가는 주소에는 challenge 만
    expect(loc.toString()).not.toContain(JSON.parse(Buffer.from(flow.value.split('.')[0]!, 'base64url').toString()).v);
  });

  it('설정이 없으면 로그인 화면으로 config 오류 (비밀값 없이 경고 로그)', () => {
    for (const over of [{ google: { clientId: '', clientSecret: '' } }, { allowedDomains: '' }]) {
      const ctx = setup(over as Partial<AuthOptions<undefined>>);
      expect(ctx.auth.configured).toBe(false);
      const res = ctx.auth.startLogin(ctx.browser.event(`${APP}/login/google`));
      expect(res.headers.get('location')).toBe('/feed/login?error=config');
    }
  });

  it('http 로컬에서는 Secure 없이, ORIGIN 이 없으면 요청 주소로 리디렉트 URI', () => {
    const ctx = setup({ origin: undefined });
    const res = ctx.auth.startLogin(ctx.browser.event('http://localhost:5173/feed/login/google'));
    const loc = new URL(res.headers.get('location')!);
    expect(loc.searchParams.get('redirect_uri')).toBe('http://localhost:5173/feed/login/google/callback');
    expect(ctx.browser.lastSet('wiax_session_login')!.opts.secure).toBe(false);
  });
});

describe('콜백', () => {
  it('성공: 새 세션(32바이트 토큰, 저장소에는 sha256 해시만), 쿠키 속성, 돌아갈 경로', async () => {
    const ctx = setup();
    const res = await login(ctx, 'Kim@Example.com', { redirectTo: '/feed/grid?page=2' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/feed/grid?page=2');
    const cookie = ctx.browser.lastSet('wiax_session')!;
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie.opts).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true, path: '/feed', maxAge: 7 * 86400 });
    expect(await ctx.store.findSession(cookie.value)).toBeNull();
    const found = await ctx.store.findSession(sha256Hex(cookie.value));
    expect(found?.user).toMatchObject({ email: 'kim@example.com', role: 'user', name: '홍길동' });
    // 임시 쿠키는 지워진다
    expect(ctx.browser.jar.has('wiax_session_login')).toBe(false);
    // 다음 요청: locals.user
    const { res: page, locals } = await request(ctx, `${APP}/`);
    expect(page.status).toBe(200);
    expect(locals.user).toEqual({ id: found!.user.id, role: 'user', email: 'kim@example.com', name: '홍길동' });
  });

  it('ADMIN_EMAILS(대소문자 무시)면 admin, 목록에서 빠져도 자동 강등하지 않음', async () => {
    const ctx = setup();
    await login(ctx, 'boss@example.com');
    const [boss] = await ctx.store.listUsers();
    expect(boss!.role).toBe('admin');
    expect(ctx.lines.some((l) => l.includes('grantedAdmin'))).toBe(true);
    const ctx2 = { ...ctx, auth: createAuth<undefined>({ store: ctx.store, google: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, endpoints: google.endpoints }, allowedDomains: 'example.com', adminEmails: '', basePath: '/feed', origin: ORIGIN, logger: { info() {}, warn() {}, error() {} } }) };
    await login(ctx2, 'boss@example.com');
    expect((await ctx.store.getUser(boss!.id))!.role).toBe('admin');
  });

  it.each([
    ['다른 Workspace(hd)', claimsFor('a@other.com')],
    ['hd 없음(개인 gmail)', { ...claimsFor('a@gmail.com'), hd: undefined }],
    ['hd 는 맞지만 이메일 도메인이 다름', { ...claimsFor('a@other.com'), hd: 'example.com' }],
    ['이메일은 맞지만 hd 가 다름', { ...claimsFor('a@example.com'), hd: 'other.com' }],
  ])('도메인 거부: %s', async (_label, claims) => {
    const ctx = setup();
    const res = await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, claims)));
    expect(res.headers.get('location')).toBe('/feed/login?error=domain');
    expect(ctx.browser.jar.has('wiax_session')).toBe(false);
    expect(await ctx.store.listUsers()).toEqual([]);
  });

  it.each([false, 'true', undefined])('email_verified=%s 거부', async (verified) => {
    const ctx = setup();
    const res = await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, { ...claimsFor('a@example.com'), email_verified: verified })));
    expect(res.headers.get('location')).toBe('/feed/login?error=unverified');
  });

  it('여러 도메인 허용(쉼표)', async () => {
    const ctx = setup({ allowedDomains: 'example.com, example.co.kr' });
    const res = await login(ctx, 'a@example.co.kr');
    expect(res.headers.get('location')).toBe('/feed/');
  });

  it('state 불일치 · 임시 쿠키 없음 · 만료 · 위조 쿠키 거부', async () => {
    const ctx = setup();
    let res = await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, claimsFor('a@example.com'), { state: 'x'.repeat(43) })));
    expect(res.headers.get('location')).toBe('/feed/login?error=state');

    const cb = startAndConsent(ctx, claimsFor('a@example.com'));
    const saved = ctx.browser.jar.get('wiax_session_login')!;
    ctx.browser.jar.delete('wiax_session_login');
    res = await ctx.auth.callback(ctx.browser.event(cb));
    expect(res.headers.get('location')).toBe('/feed/login?error=state');

    const [body, mac] = saved.split('.');
    const flow = JSON.parse(Buffer.from(body!, 'base64url').toString());
    ctx.browser.jar.set('wiax_session_login', `${Buffer.from(JSON.stringify({ ...flow, r: '//evil.example' })).toString('base64url')}.${mac}`);
    res = await ctx.auth.callback(ctx.browser.event(cb));
    expect(res.headers.get('location')).toBe('/feed/login?error=state');

    const cb2 = startAndConsent(ctx, claimsFor('a@example.com'));
    ctx.advance(11 * 60_000);
    res = await ctx.auth.callback(ctx.browser.event(cb2));
    expect(res.headers.get('location')).toBe('/feed/login?error=state');
    expect(ctx.lines.filter((l) => l.startsWith('warn 로그인 거부')).map((l) => JSON.parse(l.slice(l.indexOf('{'))).detail)).toEqual([
      'mismatch',
      'no-flow',
      'no-flow',
      'expired',
    ]);
  });

  it('nonce 불일치 거부', async () => {
    const ctx = setup();
    const res = await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, () => ({ ...claimsFor('a@example.com'), nonce: 'other-nonce' }))));
    expect(res.headers.get('location')).toBe('/feed/login?error=state');
    expect(ctx.lines.join('\n')).toContain('"detail":"nonce"');
  });

  it.each([
    ['다른 키로 서명', {}, 'other-key'],
    ['alg none', {}, 'none-alg'],
    ['aud 다름', { aud: 'someone-else' }, undefined],
    ['iss 다름', { iss: 'https://evil.example' }, undefined],
    ['만료됨', { exp: Math.floor(Date.now() / 1000) - 3600, iat: Math.floor(Date.now() / 1000) - 7200 }, undefined],
  ] as const)('ID 토큰 거부: %s', async (_label, extra, forge) => {
    const ctx = setup();
    const res = await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, { ...claimsFor('a@example.com'), ...extra }, { forge })));
    expect(res.headers.get('location')).toBe('/feed/login?error=token');
  });

  it('Google 이 취소·오류를 돌려주면 denied/google, 코드 교환 실패는 google', async () => {
    const ctx = setup();
    startAndConsent(ctx, claimsFor('a@example.com'));
    let res = await ctx.auth.callback(ctx.browser.event(`${APP}/login/google/callback?error=access_denied&state=x`));
    expect(res.headers.get('location')).toBe('/feed/login?error=denied');
    const cb = startAndConsent(ctx, claimsFor('a@example.com'));
    const url = new URL(cb);
    url.searchParams.set('code', 'unknown-code');
    res = await ctx.auth.callback(ctx.browser.event(url.toString()));
    expect(res.headers.get('location')).toBe('/feed/login?error=google');
  });

  it('토큰 요청에 PKCE verifier · client secret · 같은 리디렉트 URI 를 보낸다', async () => {
    const ctx = setup();
    await login(ctx, 'a@example.com');
    const form = google.tokenRequests.at(-1)!;
    expect(form.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(form.get('redirect_uri')).toBe(`${ORIGIN}/feed/login/google/callback`);
    expect(form.get('grant_type')).toBe('authorization_code');
  });

  it('돌아갈 경로가 앱 밖이면 base 로', async () => {
    const ctx = setup();
    for (const bad of ['//evil.example', 'https://evil.example', '/other', '/feed/login']) {
      const res = await login(ctx, 'a@example.com', { redirectTo: bad });
      expect(res.headers.get('location')).toBe('/feed/');
    }
  });

  it('세션 고정 방지: 로그인 때 들고 온 세션은 지우고 새 토큰', async () => {
    const ctx = setup();
    await login(ctx, 'a@example.com');
    const first = ctx.browser.jar.get('wiax_session')!;
    await login(ctx, 'a@example.com');
    const second = ctx.browser.jar.get('wiax_session')!;
    expect(second).not.toBe(first);
    expect(await ctx.store.findSession(sha256Hex(first))).toBeNull();
    expect(await ctx.store.findSession(sha256Hex(second))).not.toBeNull();
  });

  it('로그에 비밀값·코드·토큰·이메일이 없다', async () => {
    const ctx = setup();
    const cb = startAndConsent(ctx, claimsFor('secret.person@example.com'));
    await ctx.auth.callback(ctx.browser.event(cb));
    await ctx.auth.callback(ctx.browser.event(startAndConsent(ctx, claimsFor('x@other.com'))));
    const text = ctx.lines.join('\n');
    const code = new URL(cb).searchParams.get('code')!;
    expect(text).not.toContain(CLIENT_SECRET);
    expect(text).not.toContain(code);
    expect(text).not.toContain(ctx.browser.jar.get('wiax_session')!);
    expect(text).not.toContain('secret.person');
    expect(text).not.toContain('other.com');
    expect(text).toContain('info 로그인');
  });
});

describe('handle (접근 제한)', () => {
  it('비로그인: 화면은 로그인으로 302(돌아갈 경로), API 는 401 JSON, 공개 경로는 통과', async () => {
    const ctx = setup();
    let { res } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/feed/login');
    ({ res } = await request(ctx, `${APP}/grid?page=2`));
    expect(res.headers.get('location')).toBe(`/feed/login?redirectTo=${encodeURIComponent('/feed/grid?page=2')}`);
    ({ res } = await request(ctx, `${APP}/api/datasets/sample`));
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: '로그인이 필요합니다.' });
    ({ res } = await request(ctx, `${APP}/logout`, { method: 'POST' }));
    expect(res.status).toBe(401);
    for (const open of ['/health', '/login', '/login/google', '/login/google/callback', '/api/client-errors', '/_app/immutable/x.js']) {
      ({ res } = await request(ctx, `${APP}${open}`));
      expect(res.status, open).toBe(200);
    }
    ({ res } = await request(ctx, `${APP}/loginx`));
    expect(res.status).toBe(302);
    ({ res } = await request(ctx, `${APP}/healthz`));
    expect(res.status).toBe(302);
  });

  it('/admin 은 admin 만: user 403, admin 통과', async () => {
    const ctx = setup();
    await login(ctx, 'user@example.com');
    let { res } = await request(ctx, `${APP}/admin`);
    expect(res.status).toBe(403);
    expect(res.headers.get('content-type')).toContain('text/html');
    ({ res } = await request(ctx, `${APP}/admin`, { method: 'POST' }));
    expect(res.status).toBe(403);
    await login(ctx, 'boss@example.com');
    ({ res } = await request(ctx, `${APP}/admin`));
    expect(res.status).toBe(200);
  });

  it('잘못된 쿠키·없는 세션은 쿠키를 지우고 로그인으로', async () => {
    const ctx = setup();
    ctx.browser.jar.set('wiax_session', 'not a token');
    let { res } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(302);
    expect(res.headers.get('set-cookie')).toContain('wiax_session=;');
    ctx.browser.jar.set('wiax_session', 'A'.repeat(43));
    ({ res } = await request(ctx, `${APP}/grid`));
    expect(res.status).toBe(302);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('세션 만료(7일 미사용) → 삭제·로그인으로, 사용 중이면 연장(1시간 간격), 30일 상한', async () => {
    const ctx = setup();
    await login(ctx, 'a@example.com');
    const token = ctx.browser.jar.get('wiax_session')!;
    const id = sha256Hex(token);
    const created = (await ctx.store.findSession(id))!.session;

    ctx.advance(30 * 60_000);
    await request(ctx, `${APP}/`);
    expect((await ctx.store.findSession(id))!.session.expiresAt).toEqual(created.expiresAt);

    ctx.advance(31 * 60_000);
    await request(ctx, `${APP}/`);
    const touched = (await ctx.store.findSession(id))!.session;
    expect(touched.expiresAt.getTime()).toBeGreaterThan(created.expiresAt.getTime());
    expect(ctx.browser.lastSet('wiax_session')!.value).toBe(token);

    // 매일 쓰면 30일에서 끝난다
    for (let day = 0; day < 31; day++) {
      ctx.advance(86400_000);
      await request(ctx, `${APP}/`);
    }
    const { res } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(302);
    expect(await ctx.store.findSession(id)).toBeNull();
  });

  it('7일 쓰지 않으면 만료', async () => {
    const ctx = setup();
    await login(ctx, 'a@example.com');
    ctx.advance(7 * 86400_000 + 1000);
    const { res, locals } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(302);
    expect(locals.user).toBeUndefined();
  });

  it('저장소 오류: 보호 경로는 503(원인은 describeError 로그), 공개 경로는 통과', async () => {
    const broken = { ...memoryStore(), findSession: async () => { throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:5432'), { code: 'ECONNREFUSED' }); } } as AuthStore<undefined>;
    const ctx = setup({ store: broken, describeError: () => ({ name: 'Error', code: 'ECONNREFUSED', message: '가림' }) });
    ctx.browser.jar.set('wiax_session', 'A'.repeat(43));
    let { res } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('10.0.0.1');
    ({ res } = await request(ctx, `${APP}/api/datasets/sample`));
    expect(res.status).toBe(503);
    ({ res } = await request(ctx, `${APP}/health`));
    expect(res.status).toBe(200);
    expect(ctx.lines.join('\n')).not.toContain('10.0.0.1');
    expect(ctx.lines.join('\n')).toContain('ECONNREFUSED');
  });

  it('브라우저가 보낸 locals.user 같은 값은 쓰지 않는다(매 요청 새로 채움)', async () => {
    const ctx = setup();
    const locals = { user: { id: 'x', role: 'admin' } } as { user?: LocalsUser };
    const res = await ctx.auth.handle({ event: ctx.browser.event(`${APP}/admin`, { locals }), resolve: okResolve } as never);
    expect(res.status).toBe(302);
    expect(locals.user).toBeUndefined();
  });

  it('인코딩한 경로도 SvelteKit 라우팅과 같게 판정: %61dmin · /%73lug/admin 은 admin 판정', async () => {
    const ctx = setup();
    // 비로그인: 보호 경로로 302, 돌아갈 경로는 디코딩 기준으로 검사
    let { res } = await request(ctx, `${ORIGIN}/%66eed/%61dmin/x`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/feed/login?redirectTo=${encodeURIComponent('/%66eed/%61dmin/x')}`);
    // 인코딩한 공개 경로는 공개(같은 라우트)
    ({ res } = await request(ctx, `${APP}/%68ealth`));
    expect(res.status).toBe(200);
    await login(ctx, 'user@example.com');
    for (const url of [`${APP}/%61dmin`, `${APP}/%61dmin/x`, `${ORIGIN}/%66eed/admin`, `${ORIGIN}/%66eed/%61dmin`, `${APP}/%41dmin`.replace('%41', '%61')]) {
      ({ res } = await request(ctx, url));
      expect(res.status, url).toBe(403);
    }
    ({ res } = await request(ctx, `${APP}/%61dmin`, { method: 'POST' }));
    expect(res.status).toBe(403);
    // %25 는 kit 처럼 풀지 않는다: /%2561dmin 은 /admin 이 아니다
    ({ res } = await request(ctx, `${APP}/%2561dmin`));
    expect(res.status).toBe(200);
    await login(ctx, 'boss@example.com');
    ({ res } = await request(ctx, `${APP}/%61dmin`));
    expect(res.status).toBe(200);
  });

  it('base 를 인코딩한 경로(/%73lug/admin)', async () => {
    const ctx = setup({ basePath: '/slug' });
    await login(ctx, 'user@example.com');
    let { res } = await request(ctx, `${ORIGIN}/%73lug/admin`);
    expect(res.status).toBe(403);
    ({ res } = await request(ctx, `${ORIGIN}/sl%75g/%61dmin/users`));
    expect(res.status).toBe(403);
    ({ res } = await request(ctx, `${ORIGIN}/slug/admin`));
    expect(res.status).toBe(403);
  });

  it('잘못된 인코딩(%E0%A4%A)은 보호 경로: 비로그인 302·401, 로그인해도 400', async () => {
    const ctx = setup();
    let { res } = await request(ctx, `${APP}/%E0%A4%A`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/feed/login?redirectTo=${encodeURIComponent('/feed/')}`);
    ({ res } = await request(ctx, `${APP}/health/%E0%A4%A`));
    expect(res.status).toBe(302);
    ({ res } = await request(ctx, `${APP}/_app/%E0%A4%A`));
    expect(res.status).toBe(302);
    ({ res } = await request(ctx, `${APP}/api/%E0%A4%A`));
    expect(res.status).toBe(401);
    ({ res } = await request(ctx, `${APP}/login/%E0%A4%A`, { method: 'POST' }));
    expect(res.status).toBe(401);
    await login(ctx, 'boss@example.com');
    ({ res } = await request(ctx, `${APP}/admin/%E0%A4%A`));
    expect(res.status).toBe(400);
  });

  it('원격 함수 요청은 경로와 무관하게 로그인 필요(비로그인 401 JSON), /_app/remote 는 공개 아님', async () => {
    const ctx = setup();
    // x-sveltekit-pathname 으로 url.pathname 이 공개 경로가 된 원격 요청
    for (const p of ['/login', '/health', '/_app/immutable/x.js', '/']) {
      const { res } = await request(ctx, `${APP}${p}`, { isRemoteRequest: true });
      expect(res.status, p).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: '로그인이 필요합니다.' });
    }
    let { res } = await request(ctx, `${APP}/_app/remote/abc/q`);
    expect(res.status).toBe(401);
    ({ res } = await request(ctx, `${APP}/_app/remote/abc/q`, { method: 'POST' }));
    expect(res.status).toBe(401);
    ({ res } = await request(ctx, `${APP}/_%61pp/remote/abc/q`));
    expect(res.status).toBe(401);
    await login(ctx, 'user@example.com');
    ({ res } = await request(ctx, `${APP}/login`, { isRemoteRequest: true }));
    expect(res.status).toBe(200);
    ({ res } = await request(ctx, `${APP}/admin`, { isRemoteRequest: true }));
    expect(res.status).toBe(403);
  });

  it('base 가 비어 있는 앱(루트)', async () => {
    const ctx = setup({ basePath: '' });
    const { res } = await request(ctx, `${ORIGIN}/grid`);
    expect(res.headers.get('location')).toBe('/login?redirectTo=%2Fgrid');
  });
});

describe('로그아웃 · 역할 변경', () => {
  it('로그아웃: 세션 삭제, 쿠키 비움, 다음 요청은 로그인으로', async () => {
    const ctx = setup();
    await login(ctx, 'a@example.com');
    const token = ctx.browser.jar.get('wiax_session')!;
    const { locals } = await request(ctx, `${APP}/`);
    const where = await ctx.auth.logout(ctx.browser.event(`${APP}/logout`, { method: 'POST', locals }));
    expect(where).toBe('/feed/login?loggedOut=1');
    expect(await ctx.store.findSession(sha256Hex(token))).toBeNull();
    expect(ctx.browser.jar.has('wiax_session')).toBe(false);
    // 지운 토큰을 다시 보내도 통하지 않는다
    ctx.browser.jar.set('wiax_session', token);
    const { res } = await request(ctx, `${APP}/`);
    expect(res.status).toBe(302);
  });

  it('역할 변경: admin 만, 자기 자신 강등 금지, 같은 트랜잭션 콜백, 없는 사용자', async () => {
    const ctx = setup();
    await login(ctx, 'boss@example.com');
    await login(ctx, 'kim@example.com');
    const users = await ctx.auth.listUsers();
    const boss = users.find((u) => u.email === 'boss@example.com')!;
    const kim = users.find((u) => u.email === 'kim@example.com')!;
    const asBoss: LocalsUser = { id: boss.id, role: 'admin', email: boss.email, name: null };
    const asKim: LocalsUser = { id: kim.id, role: 'user', email: kim.email, name: null };

    expect(await ctx.auth.changeRole({ actor: asKim, userId: kim.id, role: 'admin' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await ctx.auth.changeRole({ actor: undefined, userId: kim.id, role: 'admin' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await ctx.auth.changeRole({ actor: asBoss, userId: boss.id, role: 'user' })).toEqual({ ok: false, reason: 'self' });
    expect(await ctx.auth.changeRole({ actor: asBoss, userId: kim.id, role: 'root' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await ctx.auth.changeRole({ actor: asBoss, userId: crypto.randomUUID(), role: 'admin' })).toEqual({ ok: false, reason: 'not-found' });

    const audits: unknown[] = [];
    const r = await ctx.auth.changeRole({ actor: asBoss, userId: kim.id, role: 'admin', inTransaction: async (_tx, change) => void audits.push(change) });
    expect(r.ok).toBe(true);
    expect(audits).toHaveLength(1);
    expect((await ctx.store.getUser(kim.id))!.role).toBe('admin');

    // 콜백이 실패하면 역할도 바뀌지 않는다
    await expect(
      ctx.auth.changeRole({ actor: asBoss, userId: kim.id, role: 'user', inTransaction: async () => { throw new Error('audit 실패'); } }),
    ).rejects.toThrow('audit 실패');
    expect((await ctx.store.getUser(kim.id))!.role).toBe('admin');

    // 바뀐 역할은 다음 요청에 바로 반영된다(세션에 역할을 복사해 두지 않음)
    const { locals } = await request(ctx, `${APP}/`);
    expect(locals.user?.role).toBe('admin');
  });
});

describe('메모리 저장소', () => {
  it('같은 이메일에 새 Google 계정(sub)이 오면 행을 넘겨받고 역할·세션 초기화', async () => {
    const store = memoryStore();
    const now = new Date();
    const first = await store.upsertUser({ profile: { sub: 'a', email: 'x@example.com', name: null }, grantAdmin: true, now });
    expect(first.user.role).toBe('admin');
    await store.createSession({ id: 'h'.repeat(64), userId: first.user.id, expiresAt: new Date(now.getTime() + 1000), createdAt: now, lastSeenAt: now });
    const second = await store.upsertUser({ profile: { sub: 'b', email: 'x@example.com', name: null }, grantAdmin: false, now });
    expect(second).toMatchObject({ replacedAccount: true, created: false, user: { id: first.user.id, role: 'user' } });
    expect(await store.findSession('h'.repeat(64))).toBeNull();
  });

  it('세션 상한을 넘으면 오래된 것부터 지운다, 만료 정리', async () => {
    const store = memoryStore({ maxSessions: 2 });
    const now = new Date();
    const { user } = await store.upsertUser({ profile: { sub: 'a', email: 'x@example.com', name: null }, grantAdmin: false, now });
    for (const [i, id] of ['1', '2', '3'].entries()) {
      await store.createSession({ id, userId: user.id, expiresAt: new Date(now.getTime() + i * 1000), createdAt: now, lastSeenAt: new Date(now.getTime() + i) });
    }
    expect(await store.findSession('1')).toBeNull();
    expect(await store.deleteExpiredSessions(new Date(now.getTime() + 1000))).toBe(1);
    expect(await store.findSession('3')).not.toBeNull();
  });
});
