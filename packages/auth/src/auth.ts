/**
 * SvelteKit 연결: hooks(handle)의 세션 확인·접근 제한, 로그인 시작·콜백, 로그아웃, 역할 변경.
 * kit 은 타입으로만 쓴다(응답은 표준 Response 로 만든다).
 */
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { parseAdminEmails, parseAllowedDomains, parseOrigin } from './config.ts';
import { deriveKey, pkceChallenge, randomToken, safeEqual, sha256Hex, sign, unsign } from './crypto.ts';
import { createGoogleClient, GoogleAuthError, profileFromClaims, type GoogleConfig } from './google.ts';
import { appPath, decodePathname, normalizeBase, safeRedirect } from './redirect.ts';
import type { AuthStore, RoleChange } from './store.ts';
import { consoleLogger, isRole, type AuthLogger, type AuthUser, type LocalsUser, type LoginError, type Role } from './types.ts';

/** 요청에 쓰는 이벤트 (SvelteKit RequestEvent 중 이 패키지가 쓰는 부분) */
export type AuthEvent = Pick<RequestEvent, 'url' | 'request' | 'cookies' | 'locals'> & Partial<Pick<RequestEvent, 'isRemoteRequest'>>;

export interface AuthPaths {
  /** 로그인 화면 (기본 /login) */
  login: string;
  /** 로그인 시작: Google 로 보낸다 (기본 /login/google) */
  start: string;
  /** Google 이 돌려보내는 주소 (기본 /login/google/callback). Google 콘솔에 등록한다 */
  callback: string;
}

export interface SessionPolicy {
  /** 쓰지 않으면 만료되는 시간(초). 기본 7일 */
  idleSeconds: number;
  /** 로그인 후 최대 시간(초). 이 시간이 지나면 다시 로그인. 기본 30일 */
  absoluteSeconds: number;
  /** 만료 연장을 저장소에 쓰는 최소 간격(초). 기본 1시간 */
  refreshSeconds: number;
}

export interface AuthOptions<Tx = unknown> {
  store: AuthStore<Tx>;
  /** GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET (비어 있으면 로그인 시작이 config 오류) */
  google: Partial<Pick<GoogleConfig, 'clientId' | 'clientSecret'>> & Omit<GoogleConfig, 'clientId' | 'clientSecret'>;
  /** ALLOWED_DOMAIN (쉼표 구분 문자열 또는 배열). 비면 아무도 로그인할 수 없다 */
  allowedDomains: string | string[] | undefined;
  /** ADMIN_EMAILS (쉼표 구분 문자열 또는 배열). 로그인할 때 목록에 있으면 admin */
  adminEmails?: string | string[] | undefined;
  /** 앱 base 경로('' 또는 '/slug'). 요청마다 정해야 하면 함수 */
  basePath: string | ((event: AuthEvent) => string);
  /** 외부 주소(ORIGIN, 예: https://dash.example.com). 리디렉트 URI 를 만든다. 없으면 요청 주소(dev) */
  origin?: string | null;
  paths?: Partial<AuthPaths>;
  /**
   * 로그인 없이 여는 앱 경로(접두사, 경로 단위 일치). 기본 /login, /health, /api/client-errors, /_app.
   * 원격 함수 요청(`event.isRemoteRequest`, `/_app/remote/...`)은 이 목록과 무관하게 언제나 로그인이 필요하다.
   */
  publicPaths?: string[];
  /** admin 만 여는 앱 경로(접두사). 기본 /admin */
  adminPaths?: string[];
  /** 로그인이 필요할 때 이동 대신 401 JSON 을 줄 앱 경로(접두사). 기본 /api */
  apiPaths?: string[];
  /** 세션 쿠키 이름 (기본 wiax_session). 한 도메인에 여러 앱이 있으면 앱마다 다르게 */
  cookieName?: string;
  session?: Partial<SessionPolicy>;
  /** 로그인 중 임시 쿠키 서명용 비밀값. 기본: GOOGLE_CLIENT_SECRET 에서 HKDF 로 뽑은 키 */
  secret?: string;
  logger?: AuthLogger;
  /** 저장소 오류를 로그용으로 (예: database.describe). 기본: 이름·코드만 */
  describeError?: (error: unknown) => unknown;
  /** 시험용 시계 */
  now?: () => Date;
}

export type ChangeRoleResult<Tx> =
  | { ok: true; change: RoleChange }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'self' | 'not-found' };

interface FlowState {
  s: string;
  n: string;
  v: string;
  r: string;
  e: number;
}

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43,128}$/;
const FLOW_SECONDS = 600;
const DEFAULT_PUBLIC = ['/login', '/health', '/api/client-errors', '/_app'];
/** 원격 함수 엔드포인트(`<base>/_app/remote/...`). 공개 접두사 `/_app` 에 걸려도 공개가 아니다 */
const REMOTE_PREFIX = ['/_app/remote'];

function matches(path: string, prefixes: string[]): boolean {
  return prefixes.some((p) => {
    const prefix = p.replace(/\/+$/, '') || '/';
    if (prefix === '/') return true;
    return path === prefix || path.startsWith(`${prefix}/`);
  });
}

function list(value: string | string[] | undefined, parse: (v: string) => string[]): string[] {
  if (Array.isArray(value)) return parse(value.join(','));
  return parse(value ?? '');
}

function defaultDescribe(error: unknown): unknown {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return { name: error.name, ...(typeof code === 'string' ? { code } : {}) };
  }
  return { name: typeof error };
}

function noStore(headers: HeadersInit = {}): Headers {
  const h = new Headers(headers);
  h.set('cache-control', 'no-store');
  return h;
}

export function toLocalsUser(user: AuthUser): LocalsUser {
  return { id: user.id, role: user.role, email: user.email, name: user.name };
}

export function createAuth<Tx = unknown>(options: AuthOptions<Tx>) {
  const store = options.store;
  const logger = options.logger ?? consoleLogger;
  const describe = options.describeError ?? defaultDescribe;
  const now = options.now ?? (() => new Date());
  const paths: AuthPaths = { login: '/login', start: '/login/google', callback: '/login/google/callback', ...options.paths };
  const publicPaths = options.publicPaths ?? DEFAULT_PUBLIC;
  const adminPaths = options.adminPaths ?? ['/admin'];
  const apiPaths = options.apiPaths ?? ['/api'];
  const cookieName = options.cookieName ?? 'wiax_session';
  const flowCookie = `${cookieName}_login`;
  const policy: SessionPolicy = { idleSeconds: 7 * 86400, absoluteSeconds: 30 * 86400, refreshSeconds: 3600, ...options.session };
  const allowedDomains = list(options.allowedDomains, parseAllowedDomains);
  const adminEmails = list(options.adminEmails, parseAdminEmails);
  const origin = parseOrigin(options.origin ?? undefined);
  const clientId = (options.google.clientId ?? '').trim();
  const clientSecret = (options.google.clientSecret ?? '').trim();
  const configured = !!clientId && !!clientSecret && allowedDomains.length > 0;
  const google = configured ? createGoogleClient({ ...options.google, clientId, clientSecret }) : undefined;
  const secret = options.secret ?? clientSecret;
  const flowKey = secret ? deriveKey(secret, 'login-flow-cookie') : undefined;

  const baseOf = (event: AuthEvent) => normalizeBase(typeof options.basePath === 'function' ? options.basePath(event) : options.basePath);
  const cookiePath = (base: string) => base || '/';
  const secure = (event: AuthEvent) => event.url.protocol === 'https:';
  const redirectUri = (event: AuthEvent, base: string) => `${origin ?? event.url.origin}${base}${paths.callback}`;
  const target = (event: AuthEvent, input: unknown, base = baseOf(event)) =>
    safeRedirect(input, { base, deny: [paths.login] });

  function loginLocation(base: string, query: Record<string, string> = {}): string {
    const qs = new URLSearchParams(query).toString();
    return `${base}${paths.login}${qs ? `?${qs}` : ''}`;
  }

  function sessionCookieOptions(event: AuthEvent, base: string, maxAge: number) {
    return { path: cookiePath(base), httpOnly: true, sameSite: 'lax' as const, secure: secure(event), maxAge: Math.max(0, Math.floor(maxAge)) };
  }

  function redirectResponse(location: string, extraCookies: string[] = []): Response {
    const headers = noStore({ location });
    for (const c of extraCookies) headers.append('set-cookie', c);
    return new Response(null, { status: 302, headers });
  }

  function wantsJson(event: AuthEvent, path: string): boolean {
    if (event.isRemoteRequest === true || matches(path, apiPaths) || matches(path, REMOTE_PREFIX)) return true;
    const method = event.request.method;
    if (method !== 'GET' && method !== 'HEAD') return true;
    const accept = event.request.headers.get('accept') ?? '';
    return accept.includes('application/json') && !accept.includes('text/html');
  }

  function jsonResponse(status: number, error: string, cookies: string[] = []): Response {
    const headers = noStore({ 'content-type': 'application/json; charset=utf-8' });
    for (const c of cookies) headers.append('set-cookie', c);
    return new Response(JSON.stringify({ error }), { status, headers });
  }

  function htmlResponse(status: number, message: string, base: string, cookies: string[] = []): Response {
    const headers = noStore({ 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' });
    for (const c of cookies) headers.append('set-cookie', c);
    const home = `${base}/`.replace(/[&<>"']/g, '');
    const body = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${status}</title><main style="padding:48px;font-family:sans-serif"><h1>${status}</h1><p>${message}</p><p><a href="${home}">처음으로</a></p></main></html>`;
    return new Response(body, { status, headers });
  }

  /** handle: 세션 쿠키 → locals.user, 로그인·권한이 필요한 경로를 막는다 */
  const handle: Handle = async ({ event, resolve }) => {
    const base = baseOf(event);
    // SvelteKit 은 디코딩한 경로로 라우트를 고른다(`/slug/%61dmin` → /admin). 판정도 같은 경로로 한다.
    // 디코딩에 실패하면(잘못된 인코딩) 어떤 라우트인지 모르므로 공개로 보지 않는다(API·admin 판정만 원래 경로로).
    const decoded = decodePathname(event.url.pathname);
    const malformed = decoded === null;
    const path = appPath(decoded ?? event.url.pathname, base);
    // 원격 함수 요청은 x-sveltekit-pathname 헤더로 url.pathname 이 화면 경로로 바뀐다 → 경로와 무관하게 로그인 필요
    const remote = event.isRemoteRequest === true || matches(path, REMOTE_PREFIX);
    const isPublic = !malformed && !remote && matches(path, publicPaths);
    const locals = event.locals as { user?: LocalsUser };
    delete locals.user;
    const outCookies: string[] = [];
    const clearSession = () => {
      const opts = sessionCookieOptions(event, base, 0);
      event.cookies.delete(cookieName, opts);
      outCookies.push(event.cookies.serialize(cookieName, '', opts));
    };

    const token = event.cookies.get(cookieName);
    if (token) {
      if (!TOKEN_FORMAT.test(token)) clearSession();
      else {
        try {
          const id = sha256Hex(token);
          const found = await store.findSession(id);
          const t = now();
          if (found && found.session.expiresAt.getTime() > t.getTime()) {
            locals.user = toLocalsUser(found.user);
            if (t.getTime() - found.session.lastSeenAt.getTime() >= policy.refreshSeconds * 1000) {
              const limit = found.session.createdAt.getTime() + policy.absoluteSeconds * 1000;
              const expiresAt = new Date(Math.min(t.getTime() + policy.idleSeconds * 1000, limit));
              await store.touchSession(id, { expiresAt, lastSeenAt: t });
              event.cookies.set(cookieName, token, sessionCookieOptions(event, base, (expiresAt.getTime() - t.getTime()) / 1000));
            }
          } else {
            if (found) await store.deleteSession(id);
            clearSession();
          }
        } catch (error) {
          logger.error('세션 확인 실패', { error: describe(error) });
          if (!isPublic) {
            return wantsJson(event, path)
              ? jsonResponse(503, '로그인 상태를 확인하지 못했습니다.')
              : htmlResponse(503, '로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도하세요.', base);
          }
        }
      }
    }

    if (!isPublic) {
      if (!locals.user) {
        if (wantsJson(event, path)) return jsonResponse(401, '로그인이 필요합니다.', outCookies);
        const back = `${event.url.pathname}${event.url.search}`;
        const query: Record<string, string> = path === '/' && !event.url.search ? {} : { redirectTo: target(event, back, base) };
        return redirectResponse(loginLocation(base, query), outCookies);
      }
      if (malformed) {
        return wantsJson(event, path) ? jsonResponse(400, '잘못된 주소입니다.', outCookies) : htmlResponse(400, '잘못된 주소입니다.', base, outCookies);
      }
      if (matches(path, adminPaths) && locals.user.role !== 'admin') {
        return wantsJson(event, path)
          ? jsonResponse(403, '관리자만 쓸 수 있습니다.', outCookies)
          : htmlResponse(403, '관리자만 볼 수 있는 화면입니다.', base, outCookies);
      }
    }
    return resolve(event);
  };

  function fail(event: AuthEvent, base: string, reason: LoginError, detail?: string): Response {
    logger.warn('로그인 거부', { reason, ...(detail ? { detail } : {}) });
    return redirectResponse(loginLocation(base, { error: reason }));
  }

  /** GET 로그인 시작: 임시 값(state·nonce·PKCE verifier·돌아갈 경로)을 서명 쿠키에 두고 Google 로 보낸다 */
  function startLogin(event: AuthEvent): Response {
    const base = baseOf(event);
    if (!google || !flowKey) {
      logger.warn('로그인 설정 없음', {
        clientId: !!clientId,
        clientSecret: !!clientSecret,
        allowedDomain: allowedDomains.length > 0,
      });
      return redirectResponse(loginLocation(base, { error: 'config' }));
    }
    const flow: FlowState = {
      s: randomToken(),
      n: randomToken(),
      v: randomToken(),
      r: target(event, event.url.searchParams.get('redirectTo'), base),
      e: now().getTime() + FLOW_SECONDS * 1000,
    };
    event.cookies.set(flowCookie, sign(flow, flowKey), sessionCookieOptions(event, base, FLOW_SECONDS));
    const location = google.authorizationUrl({
      redirectUri: redirectUri(event, base),
      state: flow.s,
      nonce: flow.n,
      codeChallenge: pkceChallenge(flow.v),
      hostedDomain: allowedDomains.length === 1 ? allowedDomains[0] : undefined,
    });
    return redirectResponse(location);
  }

  function readFlow(cookies: Cookies): FlowState | null {
    if (!flowKey) return null;
    const value = unsign(cookies.get(flowCookie), flowKey) as Partial<FlowState> | null;
    if (!value || typeof value !== 'object') return null;
    const { s, n, v, r, e } = value;
    if (typeof s !== 'string' || typeof n !== 'string' || typeof v !== 'string' || typeof r !== 'string' || typeof e !== 'number') return null;
    return { s, n, v, r, e };
  }

  /** GET 콜백: state·PKCE·ID 토큰(nonce 포함)·회사 계정을 확인하고 새 세션을 만든다 */
  async function callback(event: AuthEvent): Promise<Response> {
    const base = baseOf(event);
    const flow = readFlow(event.cookies);
    event.cookies.delete(flowCookie, sessionCookieOptions(event, base, 0));
    if (!google) return fail(event, base, 'config');

    const params = event.url.searchParams;
    const googleError = params.get('error');
    if (googleError) return fail(event, base, googleError === 'access_denied' ? 'denied' : 'google', /^[a-z_]{1,40}$/.test(googleError) ? googleError : 'other');
    if (!flow) return fail(event, base, 'state', 'no-flow');
    if (flow.e < now().getTime()) return fail(event, base, 'state', 'expired');
    const state = params.get('state') ?? '';
    if (!state || state.length > 512 || !safeEqual(state, flow.s)) return fail(event, base, 'state', 'mismatch');
    const code = params.get('code') ?? '';
    if (!code || code.length > 4096) return fail(event, base, 'google', 'no-code');

    let profile;
    try {
      const idToken = await google.exchangeCode(code, flow.v, redirectUri(event, base));
      const claims = await google.verifyIdToken(idToken, flow.n);
      profile = profileFromClaims(claims, allowedDomains);
    } catch (error) {
      if (error instanceof GoogleAuthError) return fail(event, base, error.reason, error.detail);
      logger.error('로그인 처리 오류', { error: defaultDescribe(error) });
      return fail(event, base, 'google');
    }

    const t = now();
    try {
      const grantAdmin = adminEmails.includes(profile.email);
      const result = await store.upsertUser({ profile, grantAdmin, now: t });
      // 세션 고정 방지: 들고 온 세션은 지우고 언제나 새 토큰을 만든다
      const old = event.cookies.get(cookieName);
      if (old && TOKEN_FORMAT.test(old)) await store.deleteSession(sha256Hex(old));
      const token = randomToken(32);
      const expiresAt = new Date(t.getTime() + Math.min(policy.idleSeconds, policy.absoluteSeconds) * 1000);
      await store.createSession({ id: sha256Hex(token), userId: result.user.id, expiresAt, createdAt: t, lastSeenAt: t });
      event.cookies.set(cookieName, token, sessionCookieOptions(event, base, (expiresAt.getTime() - t.getTime()) / 1000));
      (event.locals as { user?: LocalsUser }).user = toLocalsUser(result.user);
      logger.info('로그인', {
        user: result.user.id,
        role: result.user.role,
        ...(result.created ? { created: true } : {}),
        ...(result.grantedAdmin ? { grantedAdmin: true } : {}),
        ...(result.replacedAccount ? { replacedAccount: true } : {}),
      });
      void store.deleteExpiredSessions(t).catch((error) => logger.warn('만료 세션 정리 실패', { error: describe(error) }));
    } catch (error) {
      logger.error('로그인 저장 실패', { error: describe(error) });
      return redirectResponse(loginLocation(base, { error: 'server' }));
    }
    // 쿠키는 서명돼 있지만 돌아갈 경로는 쓰기 직전에 한 번 더 검사한다
    return redirectResponse(target(event, flow.r, base));
  }

  /** 로그아웃 (POST form action 에서 부른다): 세션을 지우고 쿠키를 비운다. 돌아갈 로그인 화면 경로를 돌려준다 */
  async function logout(event: AuthEvent): Promise<string> {
    const base = baseOf(event);
    const token = event.cookies.get(cookieName);
    if (token && TOKEN_FORMAT.test(token)) {
      try {
        await store.deleteSession(sha256Hex(token));
      } catch (error) {
        logger.error('로그아웃 세션 삭제 실패', { error: describe(error) });
        throw error;
      }
    }
    event.cookies.delete(cookieName, sessionCookieOptions(event, base, 0));
    const user = (event.locals as { user?: LocalsUser }).user;
    if (user) logger.info('로그아웃', { user: user.id, role: user.role });
    delete (event.locals as { user?: LocalsUser }).user;
    return loginLocation(base, { loggedOut: '1' });
  }

  /**
   * 역할 변경 (admin 만). 자기 자신은 내릴 수 없다(마지막 관리자가 사라지는 것 방지).
   * inTransaction 은 역할 변경과 같은 트랜잭션에서 불린다 — 감사 기록(recordAudit)을 여기서.
   */
  async function changeRole(input: {
    actor: LocalsUser | undefined | null;
    userId: string;
    role: unknown;
    inTransaction?: (tx: Tx, change: RoleChange) => Promise<void>;
  }): Promise<ChangeRoleResult<Tx>> {
    const { actor, userId, role } = input;
    if (!actor || actor.role !== 'admin') return { ok: false, reason: 'forbidden' };
    if (!isRole(role) || typeof userId !== 'string' || !userId || userId.length > 64) return { ok: false, reason: 'invalid' };
    if (actor.id === userId && role !== 'admin') return { ok: false, reason: 'self' };
    const change = await store.setRole(userId, role as Role, input.inTransaction);
    if (!change) return { ok: false, reason: 'not-found' };
    logger.info('역할 변경', { actor: actor.id, user: userId, from: change.before.role, to: change.after.role });
    return { ok: true, change };
  }

  return {
    handle,
    startLogin,
    callback,
    logout,
    changeRole,
    /** 사용자 목록 (관리 화면) */
    listUsers: () => store.listUsers(),
    /** 로그인 설정(GOOGLE_CLIENT_ID·SECRET·ALLOWED_DOMAIN)이 다 있는지 */
    configured,
    /** 허용 도메인 (화면 안내용) */
    allowedDomains: [...allowedDomains],
    paths: { ...paths },
    cookieName,
    /** 요청의 base 경로 */
    base: baseOf,
    /** 돌아갈 경로 검사(같은 앱 상대 경로만, 아니면 `<base>/`) */
    redirectTarget: (event: AuthEvent, input: unknown) => target(event, input),
    /** Google 콘솔에 등록할 리디렉트 URI (ORIGIN 이 없으면 이 요청의 주소 기준) */
    redirectUri: (event: AuthEvent) => redirectUri(event, baseOf(event)),
  };
}

export type Auth<Tx = unknown> = ReturnType<typeof createAuth<Tx>>;
