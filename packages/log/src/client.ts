/**
 * @wiax/dashboard-log/client (브라우저용)
 *
 * 화면 오류를 서버의 수집 라우트로 보낸다. 입력 값·응답 본문·사용자 정보는 보내지 않는다(사용자는 서버가 세션에서 붙인다).
 *
 *   // src/hooks.client.ts 계열
 *   const client = createClientLogger({ endpoint: resolve('/api/client-errors') });
 *   export const handleError = client.handleError;
 */
import type { HandleClientError } from '@sveltejs/kit/hooks';

export interface ClientErrorItem {
  kind: 'error' | 'rejection' | 'resource' | 'app';
  message?: string;
  source?: string;
  line?: number;
  page?: string;
  route?: string;
  status?: number;
}

export interface ClientLoggerOptions {
  /** 수집 라우트 주소(base 경로 포함). 예: resolve('/api/client-errors') */
  endpoint: string;
  /** window error · unhandledrejection 도 보낸다. 기본 true */
  captureWindowErrors?: boolean;
  /** 분당 최대 전송 수. 기본 20 */
  maxPerMinute?: number;
  /** 같은 오류를 다시 보내기까지 (ms). 기본 60초 */
  repeatMs?: number;
  /** 시험용 */
  send?: (endpoint: string, body: string) => void;
  /** 시험용 */
  now?: () => number;
  /** 시험용: 이벤트를 걸 대상 (기본 window) */
  target?: Pick<Window, 'addEventListener'>;
}

export interface ClientLogger {
  handleError: HandleClientError;
  report(item: ClientErrorItem): void;
}

function cut(v: unknown, n: number): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v);
  return s.length > n ? s.slice(0, n) : s;
}

/** 쿼리·해시는 보내지 않는다 */
function pathOnly(v: unknown): string | undefined {
  const s = cut(v, 400);
  return s === undefined ? undefined : cut(s.split(/[?#]/, 1)[0], 200);
}

function defaultSend(endpoint: string, body: string): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(endpoint, new Blob([body], { type: 'application/json' }))) return;
  } catch {
    /* 아래 fetch 로 */
  }
  try {
    void fetch(endpoint, {
      method: 'POST',
      body,
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
    }).catch(() => {});
  } catch {
    /* 로그 전송 실패는 무시 */
  }
}

function currentPage(): string | undefined {
  return typeof location === 'undefined' ? undefined : location.pathname;
}

export function createClientLogger(options: ClientLoggerOptions): ClientLogger {
  const { endpoint, maxPerMinute = 20, repeatMs = 60_000, now = Date.now } = options;
  const send = options.send ?? defaultSend;
  const seen = new Map<string, number>();
  let windowStart = -Infinity;
  let sent = 0;

  function report(item: ClientErrorItem): void {
    try {
      const body: ClientErrorItem = {
        kind: item.kind,
        message: cut(item.message, 300),
        source: pathOnly(item.source),
        line: typeof item.line === 'number' && Number.isInteger(item.line) ? item.line : undefined,
        page: pathOnly(item.page ?? currentPage()),
        route: cut(item.route, 200),
        status: item.status,
      };
      const t = now();
      const key = `${body.kind}|${body.message ?? ''}|${body.source ?? ''}`;
      const last = seen.get(key);
      if (last !== undefined && t - last < repeatMs) return;
      if (t - windowStart >= 60_000) {
        windowStart = t;
        sent = 0;
      }
      if (sent >= maxPerMinute) return;
      sent += 1;
      seen.set(key, t);
      if (seen.size > 200) seen.clear();
      send(endpoint, JSON.stringify(body));
    } catch {
      /* 로깅이 화면을 깨뜨리지 않게 */
    }
  }

  const handleError: HandleClientError = (input) => {
    // 404 같은 SvelteKit 오류(framework)는 보내지 않는다. 처리되지 않은 예외와 error() 로 낸 앱 오류만.
    if (input.kind === 'framework') return undefined;
    const e = input.error;
    const message =
      input.kind === 'app'
        ? input.error.message
        : e instanceof Error
          ? `${e.name}: ${e.message}`
          : typeof e === 'string'
            ? e
            : 'unknown error';
    report({
      kind: input.kind === 'app' ? 'app' : 'error',
      message,
      status: input.kind === 'app' ? input.error.status : undefined,
      page: input.event.url?.pathname,
      route: input.event.route?.id ?? undefined,
    });
    return undefined;
  };

  const target = options.target ?? (typeof window !== 'undefined' ? window : undefined);
  if (options.captureWindowErrors !== false && target) {
    target.addEventListener('error', (ev: Event) => {
      const t = ev.target as { src?: string; href?: string } | null;
      if (t && t !== (target as unknown) && (t.src || t.href)) {
        report({ kind: 'resource', message: 'resource load failed', source: t.src || t.href });
        return;
      }
      const e = ev as ErrorEvent;
      report({ kind: 'error', message: e.message || 'error', source: e.filename, line: e.lineno });
    }, true);
    target.addEventListener('unhandledrejection', (ev: Event) => {
      const reason = (ev as PromiseRejectionEvent).reason;
      const message = reason instanceof Error ? `${reason.name}: ${reason.message}` : typeof reason === 'string' ? reason : 'unhandled rejection';
      report({ kind: 'rejection', message });
    });
  }

  return { handleError, report };
}
