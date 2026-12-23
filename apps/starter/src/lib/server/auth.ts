import type { Handle } from '@sveltejs/kit/hooks';
import {
  appPath,
  createAuth,
  memoryStore,
  parseAllowedDomains,
  parseOrigin,
  type Auth,
  type AuthEvent,
  type AuthLogger,
  type AuthStore,
  type GoogleConfig,
} from '@wiax/dashboard-auth';

/**
 * 스타터 웹 로그인 (회사 Google Workspace 계정만). `@wiax/dashboard-auth` + 메모리 세션 저장소.
 *
 * - `STARTER_AUTH`는 앞뒤 공백을 지우고 소문자로 맞춘 뒤 판단한다. 비었거나 `off`면 꺼짐(모두 열림), `google`이면 켜짐.
 *   그 밖의 값(오타, `on`, `true` 등)은 fail closed: 보호 경로 503(`/health`·`/_app`은 열림, 로그인 라우트는 404) + 경고 로그 한 줄.
 * - 켰는데 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`·`ALLOWED_DOMAIN`이 비었거나 `ORIGIN`이 잘못되면
 *   fail closed: 보호 경로는 503(어떤 값이 빠졌는지는 응답에 넣지 않고 로그에 있음/없음만), `/login`은 "설정되지 않음" 안내.
 * - 공개 경로: `/login…`, `/health`, `/_app`(정적 자산). API(`/api…`)는 비로그인 401 JSON, 화면은 `/login`으로 302.
 * - 관리 화면 없음(`adminPaths: []`). 세션은 프로세스 메모리 — 재시작하면 다시 로그인한다(단일 인스턴스 전제).
 * - 로그에는 사용자 id·역할만 남는다(이메일·토큰·코드·client secret 없음). 생성 로그 `starter.generate`에는 사용자 정보가 없다.
 */
export type AuthMode = 'google' | 'off' | 'invalid';

export const SESSION_COOKIE = 'starter-session';
export const PUBLIC_PATHS = ['/login', '/health', '/_app'];

type Env = Record<string, string | undefined>;

export function authMode(env: Env = process.env): AuthMode {
  const value = (env.STARTER_AUTH ?? '').trim().toLowerCase();
  if (value === '' || value === 'off') return 'off';
  if (value === 'google') return 'google';
  return 'invalid';
}

/** 로그에 넣을 값: 비밀은 아니지만 20자로 자른다. 로그 줄은 JSON 이라 제어 문자·따옴표는 이스케이프된다 */
export function describeAuthValue(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  return value.length > 20 ? `${value.slice(0, 20)}…` : value;
}

/** 켰을 때 빠진 설정(값은 담지 않고 이름만) */
export function missingAuthConfig(env: Env): string[] {
  const missing: string[] = [];
  if (!env.GOOGLE_CLIENT_ID?.trim()) missing.push('GOOGLE_CLIENT_ID');
  if (!env.GOOGLE_CLIENT_SECRET?.trim()) missing.push('GOOGLE_CLIENT_SECRET');
  if (parseAllowedDomains(env.ALLOWED_DOMAIN).length === 0) missing.push('ALLOWED_DOMAIN');
  if (env.ORIGIN?.trim() && !parseOrigin(env.ORIGIN)) missing.push('ORIGIN');
  return missing;
}

/** 로그 한 줄(JSON, 다른 스타터 로그와 같은 모양). fields 에는 auth 패키지가 id·역할·이유 코드만 넘긴다 */
export function jsonLogger(write: (level: 'info' | 'warn' | 'error', line: string) => void = defaultWrite): AuthLogger {
  const line = (level: 'info' | 'warn' | 'error') => (message: string, fields?: Record<string, unknown>) =>
    write(level, JSON.stringify({ ts: new Date().toISOString(), event: 'starter.auth', level, message, ...fields }));
  return { info: line('info'), warn: line('warn'), error: line('error') };
}

function defaultWrite(level: 'info' | 'warn' | 'error', line: string) {
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

export interface StarterAuthOptions {
  /** 앱 base 경로('' 또는 '/starter'). 운영은 `new URL(resolve('/'), event.url).pathname` */
  basePath: string | ((event: AuthEvent) => string);
  /** 시험용 */
  store?: AuthStore<undefined>;
  google?: Partial<Omit<GoogleConfig, 'clientId' | 'clientSecret'>>;
  logger?: AuthLogger;
  now?: () => Date;
}

export interface StarterAuth {
  mode: AuthMode;
  /** 켜져 있고 필요한 설정이 다 있으면 true */
  ready: boolean;
  /** hooks 에 거는 훅. 꺼짐이면 그대로 통과 */
  handle: Handle;
  /** 꺼짐이면 null (로그인 라우트는 404) */
  auth: Auth<undefined> | null;
}

const passthrough: Handle = ({ event, resolve }) => resolve(event);

/** fail closed 훅: 공개 경로만 통과, 나머지는 503 (API 는 JSON) */
function closedHandle(base: (event: AuthEvent) => string, publicPaths: string[]): Handle {
  return async ({ event, resolve }) => {
    const path = appPath(event.url.pathname, base(event));
    const isPublic = publicPaths.some((p) => path === p || path.startsWith(`${p}/`));
    if (isPublic) return resolve(event);
    const api = path === '/api' || path.startsWith('/api/');
    return api
      ? new Response(JSON.stringify({ error: '로그인이 설정되지 않았습니다.' }), {
          status: 503,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        })
      : new Response('로그인이 설정되지 않았습니다. 관리자에게 문의하세요.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        });
  };
}

export function createStarterAuth(env: Env, options: StarterAuthOptions): StarterAuth {
  const mode = authMode(env);
  if (mode === 'off') return { mode, ready: false, handle: passthrough, auth: null };

  const logger = options.logger ?? jsonLogger();
  if (mode === 'invalid') {
    // 오타 등으로 조용히 열리지 않도록 막는다. 로그인 라우트는 없음(404), /health·/_app 만 열림.
    logger.warn('STARTER_AUTH 값이 google·off 가 아님: 보호 경로를 503으로 막습니다', { value: describeAuthValue(env.STARTER_AUTH) });
    const basePath = options.basePath;
    const base = typeof basePath === 'function' ? basePath : () => basePath;
    return { mode, ready: false, handle: closedHandle(base, ['/health', '/_app']), auth: null };
  }
  const missing = missingAuthConfig(env);
  const auth = createAuth<undefined>({
    store: options.store ?? memoryStore(),
    google: { ...options.google, clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
    allowedDomains: env.ALLOWED_DOMAIN,
    adminEmails: env.ADMIN_EMAILS,
    origin: env.ORIGIN,
    basePath: options.basePath,
    cookieName: SESSION_COOKIE,
    publicPaths: PUBLIC_PATHS,
    adminPaths: [],
    apiPaths: ['/api'],
    logger,
    now: options.now,
  });

  if (missing.length === 0 && auth.configured) return { mode, ready: true, handle: auth.handle, auth };

  // fail closed: 설정이 빠졌으면 보호 경로를 열지 않는다. 로그에는 키 이름만(값 없음).
  logger.error('로그인 설정 없음: 보호 경로를 503으로 막습니다', { missing });
  return { mode, ready: false, handle: closedHandle((event) => auth.base(event), PUBLIC_PATHS), auth };
}
