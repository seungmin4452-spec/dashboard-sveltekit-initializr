/**
 * `@wiax/*` 최신 버전 조회.
 *
 * - `STARTER_REGISTRY_URL`(npm 레지스트리 기준 주소)이 없으면 조회하지 않고 고정 버전을 쓴다.
 * - 있으면 패키지마다 `dist-tags.latest`를 조회해 `^x.y.z`로 바꾼다(정확히 `x.y.z`만 인정).
 * - 시간 제한 약 3초, 성공은 약 10분, 실패는 1분 캐시. 실패하면 고정 버전 + 한 줄 경고 로그.
 * - 토큰(`STARTER_REGISTRY_TOKEN`, 읽기 전용)은 요청 헤더에만 쓴다. 로그·응답·오류 문구에 넣지 않는다.
 * - 토큰이 있으면 `https:` 주소만 허용한다. 아니면(또는 주소가 잘못되면) 조회를 끄고 경고 한 줄을 남긴다.
 * - 리디렉트는 따라가지 않는다(`redirect: 'error'`, 토큰이 다른 곳으로 가지 않게).
 */

export interface RegistryOptions {
  url?: string;
  token?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  failureTtlMs?: number;
  clock?: () => number;
  /** 경고 한 줄(JSON). 기본은 console.warn */
  warn?: (line: string) => void;
}

const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

type Failure = 'timeout' | 'network' | 'http' | 'invalid-json' | 'invalid-version';

class LookupFailure extends Error {
  constructor(
    readonly reason: Failure,
    readonly status?: number,
  ) {
    super(reason);
  }
}

interface CacheEntry {
  range: string | null;
  expires: number;
}

/** 레지스트리 주소 + 패키지 이름. 범위 패키지는 `@scope%2fname`. */
export function packageUrl(base: string, name: string): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}${name.replace('/', '%2f')}`;
}

/** 조회에 쓸 주소인지 본다. 토큰이 있으면 https만. 문제가 있으면 이유 코드. */
function checkRegistryUrl(url: string, hasToken: boolean): 'invalid-url' | 'insecure-url' | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'invalid-url';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'invalid-url';
  if (parsed.username || parsed.password) return 'invalid-url';
  if (hasToken && parsed.protocol !== 'https:') return 'insecure-url';
  return null;
}

export function createRegistryLookup(opts: RegistryOptions = {}) {
  const token = opts.token?.trim() || undefined;
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 3000;
  const ttlMs = opts.ttlMs ?? 10 * 60 * 1000;
  const failureTtlMs = opts.failureTtlMs ?? 60 * 1000;
  const clock = opts.clock ?? Date.now;
  const warn = opts.warn ?? ((line: string) => console.warn(line));

  let url = opts.url?.trim() || undefined;
  if (url) {
    const problem = checkRegistryUrl(url, token !== undefined);
    if (problem) {
      // 주소·토큰은 넣지 않는다(주소에 인증 정보가 섞여 있을 수 있음).
      warn(
        JSON.stringify({
          ts: new Date(clock()).toISOString(),
          event: 'starter.registry',
          level: 'warn',
          reason: problem,
          fallback: 'metadata',
          lookup: 'disabled',
        }),
      );
      url = undefined;
    }
  }

  const cache = new Map<string, CacheEntry>();
  const inflight = new Map<string, Promise<string | null>>();

  async function fetchLatest(name: string): Promise<string> {
    if (!url) throw new LookupFailure('network');
    const headers: Record<string, string> = { accept: 'application/vnd.npm.install-v1+json, application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await doFetch(packageUrl(url, name), { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      const errName = (e as { name?: string } | null)?.name;
      throw new LookupFailure(errName === 'TimeoutError' || errName === 'AbortError' ? 'timeout' : 'network');
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new LookupFailure('http', res.status);
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch (e) {
      const errName = (e as { name?: string } | null)?.name;
      throw new LookupFailure(errName === 'TimeoutError' || errName === 'AbortError' ? 'timeout' : 'invalid-json');
    }
    const latest = (body as { 'dist-tags'?: { latest?: unknown } } | null)?.['dist-tags']?.latest;
    if (typeof latest !== 'string' || !EXACT_VERSION.test(latest)) throw new LookupFailure('invalid-version');
    return `^${latest}`;
  }

  async function lookup(name: string): Promise<string | null> {
    const hit = cache.get(name);
    if (hit && hit.expires > clock()) return hit.range;
    const pending = inflight.get(name);
    if (pending) return pending;

    const p = (async () => {
      try {
        const range = await fetchLatest(name);
        cache.set(name, { range, expires: clock() + ttlMs });
        return range;
      } catch (e) {
        const failure = e instanceof LookupFailure ? e : new LookupFailure('network');
        // 토큰·응답 본문·오류 문구는 넣지 않는다. 패키지 이름과 이유 코드만.
        warn(
          JSON.stringify({
            ts: new Date(clock()).toISOString(),
            event: 'starter.registry',
            level: 'warn',
            package: name,
            reason: failure.reason,
            ...(failure.status !== undefined ? { status: failure.status } : {}),
            fallback: 'metadata',
          }),
        );
        cache.set(name, { range: null, expires: clock() + failureTtlMs });
        return null;
      } finally {
        inflight.delete(name);
      }
    })();
    inflight.set(name, p);
    return p;
  }

  /** 고정 버전 표를 받아, 조회에 성공한 패키지만 바꾼 새 표를 돌려준다. */
  async function resolvePackages(fixed: Record<string, string>): Promise<Record<string, string>> {
    if (!url) return { ...fixed };
    const names = Object.keys(fixed);
    const ranges = await Promise.all(names.map((n) => lookup(n)));
    return Object.fromEntries(names.map((n, i) => [n, ranges[i] ?? (fixed[n] as string)]));
  }

  return { enabled: url !== undefined, resolvePackages };
}

export type RegistryLookup = ReturnType<typeof createRegistryLookup>;
