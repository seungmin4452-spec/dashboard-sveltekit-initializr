/**
 * 로그인 뒤 돌아갈 경로 검사 (열린 리디렉트 방지).
 *
 * 받는 것: 같은 앱 안의 절대 경로(`/<base>/...`, 쿼리 포함 가능). 거부: `//host`, `\`, 스킴(`https:`, `javascript:`),
 * 공백·제어 문자, base 밖 경로, `..` 로 base 를 벗어나는 경로, 로그인 경로 자체(되돌이 방지). 거부하면 fallback.
 */

const PROBE = 'http://redirect.invalid';

/** base: '' 또는 '/slug' (끝 슬래시 없음) */
export function normalizeBase(base: string): string {
  const b = (base ?? '').trim().replace(/\/+$/, '');
  if (b && !b.startsWith('/')) return `/${b}`;
  return b;
}

/**
 * SvelteKit 이 라우트를 고를 때 쓰는 것과 같은 경로 디코딩(`decode_pathname`): `%25` 는 그대로 두고 나머지는 decodeURI.
 * `/slug/%61dmin` → `/slug/admin`. 잘못된 인코딩(`%E0%A4%A` 등)이면 null — 부르는 쪽은 보호 경로로 다룬다.
 */
export function decodePathname(pathname: string): string | null {
  try {
    return pathname.split('%25').map(decodeURI).join('%25');
  } catch {
    return null;
  }
}

/** base 안의 경로인지 (`/slug`, `/slug/`, `/slug/x`). base 가 비면 모든 경로 */
export function withinBase(pathname: string, base: string): boolean {
  if (!base) return pathname.startsWith('/');
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** 요청 경로에서 base 를 뺀 앱 경로 (`/slug/admin` → `/admin`, `/slug` → `/`) */
export function appPath(pathname: string, base: string): string {
  if (!base) return pathname || '/';
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
}

export interface SafeRedirectOptions {
  /** 앱 base 경로 ('' 또는 '/slug') */
  base: string;
  /** 거부할 앱 경로 접두사 (기본 ['/login']) */
  deny?: string[];
  /** 거부했을 때 돌려줄 경로 (기본 `<base>/`) */
  fallback?: string;
}

/** 돌아갈 경로를 검사해 안전한 경로(pathname + search)를 돌려준다 */
export function safeRedirect(input: unknown, options: SafeRedirectOptions): string {
  const base = normalizeBase(options.base);
  const fallback = options.fallback ?? `${base}/`;
  if (typeof input !== 'string' || input.length === 0 || input.length > 1024) return fallback;
  // 한 글자만 '/' 로 시작해야 한다: '//' 는 다른 호스트, '\' 는 브라우저가 '/' 로 바꾼다
  if (input[0] !== '/' || input[1] === '/' || input.includes('\\')) return fallback;
  // 공백·제어 문자(탭·줄바꿈은 URL 파서가 지워 '//' 를 만들 수 있다)
  if (/[\s\u0000-\u001f\u007f-\u009f]/.test(input)) return fallback;
  let url: URL;
  try {
    url = new URL(input, PROBE);
  } catch {
    return fallback;
  }
  if (url.origin !== PROBE || url.username || url.password) return fallback;
  // %2e%2e 등은 URL 이 정규화한다. 정규화한 뒤의 경로로 판단한다
  const pathname = url.pathname;
  if (pathname.startsWith('//') || /%2f|%5c/i.test(pathname.slice(0, 4))) return fallback;
  // base·거부 목록 판단은 SvelteKit 라우팅과 같은 디코딩 결과로 한다(`/%73lug/...`, `/slug/%6cogin`). 디코딩 실패는 거부
  const decoded = decodePathname(pathname);
  if (decoded === null || decoded.startsWith('//') || decoded.includes('\\')) return fallback;
  if (!withinBase(decoded, base)) return fallback;
  const inner = appPath(decoded, base);
  for (const deny of options.deny ?? ['/login']) {
    if (inner === deny || inner.startsWith(`${deny}/`)) return fallback;
  }
  return `${pathname}${url.search}`;
}
