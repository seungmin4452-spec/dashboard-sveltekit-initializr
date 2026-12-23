/**
 * SvelteKit 연결: handle · handleError · 클라이언트 오류 수집 엔드포인트.
 *
 * 남기는 것: 경로(쿼리 없음)·라우트 ID·메서드·상태 코드·오류 이름/메시지/첫 스택 위치·cause.
 * 남기지 않는 것: 쿼리 문자열, 요청 본문, 쿠키, Authorization 등 헤더, IP.
 */
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { truncate, type Fields } from './format.ts';
import { errorFields, type Logger } from './logger.ts';

/** 서버 세션에서 사용자를 꺼낸다. 브라우저가 보낸 값은 쓰지 않는다 */
export type Identify = (event: RequestEvent) => { user?: string; role?: string } | undefined;

export interface HookOptions {
  logger: Logger;
  /**
   * 기본: `event.locals.user` 의 `id`·`role`(문자열일 때만). 이메일·이름은 남기지 않는다.
   * 로그인 기능이 locals 에 사용자를 넣으면 자동으로 붙는다.
   */
  identify?: Identify;
}

/** 기본 사용자 식별: locals.user.id · locals.user.role */
export const identifyFromLocals: Identify = (event) => {
  const user = (event.locals as { user?: { id?: unknown; role?: unknown } } | undefined)?.user;
  if (!user || typeof user !== 'object') return undefined;
  return {
    user: typeof user.id === 'string' || typeof user.id === 'number' ? String(user.id) : undefined,
    role: typeof user.role === 'string' ? user.role : undefined,
  };
};

function who(identify: Identify, event: RequestEvent): Fields {
  try {
    const w = identify(event);
    return w ? { user: w.user, role: w.role } : {};
  } catch {
    return {};
  }
}

function requestFields(event: RequestEvent): Fields {
  return {
    method: event.request.method,
    route: event.route?.id ?? undefined,
    // 쿼리 문자열(토큰이 들어 있을 수 있다)은 남기지 않는다
    path: truncate(event.url.pathname, 200),
  };
}

// handleError 가 이미 남긴 요청 (handle 이 같은 500 을 한 번 더 남기지 않게).
// SvelteKit 이 handleError 에 넘기는 event 는 handle 의 event 와 다른 객체일 수 있어 request·locals 로 표시한다.
const logged = new WeakSet<object>();
function markLogged(event: RequestEvent) {
  if (event.request) logged.add(event.request);
  if (event.locals && typeof event.locals === 'object') logged.add(event.locals);
}
function wasLogged(event: RequestEvent): boolean {
  return (!!event.request && logged.has(event.request)) || (!!event.locals && typeof event.locals === 'object' && logged.has(event.locals));
}

/**
 * 라우트가 잡아서 응답으로 바꾼 오류: `event.locals.datasetError`(앱 타입에 기대지 않고 unknown 으로 읽는다).
 * 오류 이름·메시지·위치·cause_*(서버 경로 등)를 로그 줄에 붙인다. 알림에서는 logger 가 cause_*·at 을 뺀다.
 */
function localsErrorFields(event: RequestEvent): Fields {
  const locals = event.locals as unknown;
  if (!locals || typeof locals !== 'object') return {};
  const e = (locals as { datasetError?: unknown }).datasetError;
  return e === undefined || e === null ? {} : errorFields(e);
}

/** core DatasetError 와 같은 모양(이름 + 숫자 status): 메시지는 응답에 내보내도 되는 문구다 */
function datasetError(error: unknown): { status: number; message: string } | undefined {
  if (error instanceof Error && error.name === 'DatasetError') {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status <= 599) return { status, message: error.message };
  }
  return undefined;
}

/**
 * handle: 응답이 5xx 면 `api` 분류 ERROR 한 줄(handleError 가 이미 남긴 요청은 빼고).
 * 라우트가 `event.locals.datasetError` 에 잡은 오류를 넣어 두면 그 오류·cause 도 같은 줄에 붙인다.
 * 정상 요청은 남기지 않는다(로그 폭주 방지).
 */
export function createHandle({ logger, identify = identifyFromLocals }: HookOptions): Handle {
  return async ({ event, resolve }) => {
    const response = await resolve(event);
    if (response.status >= 500 && !wasLogged(event)) {
      logger.error('api', '요청 실패', {
        ...requestFields(event),
        ...localsErrorFields(event),
        status: response.status,
        ...who(identify, event),
      });
    }
    return response;
  };
}

/**
 * handleError: 처리되지 않은 예외(`unknown`)는 `server` 분류 ERROR 로 오류 이름·메시지·첫 스택 위치·cause 를 남긴다.
 * cause(예: DatasetError 의 파일 경로)는 로그에만 남고 응답에는 나가지 않는다.
 * `error(5xx, …)` 로 낸 앱 오류와 SvelteKit 5xx 는 `api` 분류, 404 같은 4xx 는 남기지 않는다.
 *
 * 반환: DatasetError 면 그 status·message(응답용 문구), 그 밖에는 undefined(SvelteKit 기본: 500 'Internal Error').
 */
export function createHandleError({ logger, identify = identifyFromLocals }: HookOptions): HandleServerError {
  return (input) => {
    try {
      const { event } = input;
      const base = { ...requestFields(event), ...who(identify, event) };
      if (input.kind === 'unknown') {
        markLogged(event);
        const ds = datasetError(input.error);
        logger.exception(ds && ds.status < 500 ? 'api' : 'server', '요청 처리 실패', input.error, base, {
          level: ds && ds.status < 500 ? 'warn' : 'error',
        });
        return ds ? { status: ds.status, message: ds.message } : undefined;
      }
      if (input.kind === 'app' || input.kind === 'framework') {
        const status = typeof input.error.status === 'number' ? input.error.status : 500;
        if (status >= 500) {
          markLogged(event);
          logger.error('api', '요청 실패', { ...base, ...localsErrorFields(event), status, kind: input.kind, msg: input.error.message });
        }
      }
    } catch {
      /* handleError 는 절대 던지지 않는다 */
    }
    return undefined;
  };
}

// ── 클라이언트 오류 수집 ──────────────────────────────────

export interface ClientErrorEndpointOptions extends HookOptions {
  /** 본문 최대 바이트. 기본 8192 */
  maxBytes?: number;
  /** 한 요청의 최대 항목 수. 기본 20 */
  maxItems?: number;
  /** 주소(getClientAddress)당 분당 요청 수. 기본 30 */
  perClientPerMinute?: number;
  /** 전체 분당 요청 수. 기본 300 */
  totalPerMinute?: number;
  /**
   * true 면 항목을 `client` ERROR 로 남기고 Chat 알림도 보낸다. 기본 false: WARN 으로 파일·콘솔에만.
   * 이 엔드포인트는 로그인 없이 열려 있어(사내 누구나 내용을 정할 수 있다) 기본으로는 알림을 보내지 않는다.
   */
  alert?: boolean;
  /** 시험용: 현재 시각(ms) */
  now?: () => number;
}

const KINDS = new Set(['error', 'rejection', 'resource', 'app']);
const TEXT_LIMITS: Record<string, number> = { message: 300, source: 200, route: 200, page: 200 };

/** 쿼리·해시를 떼고 경로만 (토큰이 쿼리에 있을 수 있다) */
function pathOnly(v: string): string {
  return v.split(/[?#]/, 1)[0];
}

function int(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,7}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

/** 허용 필드만, 길이를 잘라서 */
export function pickClientFields(o: Record<string, unknown>): Fields | undefined {
  const kind = typeof o.kind === 'string' ? o.kind : '';
  if (!KINDS.has(kind)) return undefined;
  const f: Fields = { kind };
  for (const [k, lim] of Object.entries(TEXT_LIMITS)) {
    const v = o[k];
    if (typeof v !== 'string' || !v) continue;
    const s = k === 'page' || k === 'source' ? pathOnly(v) : v;
    if (s) f[k] = truncate(s, lim);
  }
  const line = int(o.line, 0, 9_999_999);
  if (line !== undefined) f.line = line;
  const status = int(o.status, 100, 599);
  if (status !== undefined) f.status = status;
  return f;
}

/**
 * 같은 출처 확인: Sec-Fetch-Site 가 cross-site/same-site 면 거부, Origin 이 있으면 호스트(이름:포트)가 같아야 한다.
 * 둘 다 없으면 거부한다(브라우저의 fetch·sendBeacon POST 는 Origin 을 보낸다. 없으면 curl 같은 직접 호출).
 * 프로토콜은 비교하지 않는다(adapter-node 는 ORIGIN 이 없으면 https 로 가정해 로컬 http 와 어긋난다).
 */
function sameOrigin(event: RequestEvent): boolean {
  const site = event.request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = event.request.headers.get('origin');
  if (!origin) return !!site;
  try {
    return new URL(origin).host === event.url.host;
  } catch {
    return false;
  }
}

async function readLimited(request: Request, maxBytes: number): Promise<string | undefined> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return undefined;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(all);
}

/**
 * 클라이언트 오류 수집 POST 핸들러. 본문: 항목 하나 또는 배열(JSON).
 * 항목 `{ kind: 'error'|'rejection'|'resource'|'app', message?, source?, line?, page?, route?, status? }`.
 *
 * - 같은 출처 요청만(Origin·Sec-Fetch-Site, 둘 다 없어도 거부), 아니면 403
 * - 본문 maxBytes 초과 413, JSON 아님 400, 빈도 제한 초과 429(기록하지 않음), 그 밖에는 204
 * - 허용 필드만 길이를 잘라 `client` 분류 WARN 으로 남긴다(알림 없음, `alert: true` 면 ERROR + 알림).
 *   사용자는 서버 세션(identify)에서만 붙인다.
 */
export function createClientErrorEndpoint(options: ClientErrorEndpointOptions): RequestHandler {
  const {
    logger,
    identify = identifyFromLocals,
    maxBytes = 8192,
    maxItems = 20,
    perClientPerMinute = 30,
    totalPerMinute = 300,
    alert = false,
    now = Date.now,
  } = options;
  let windowStart = -Infinity;
  let total = 0;
  let limitedNoted = false;
  const perClient = new Map<string, number>();

  function allow(address: string): boolean {
    const t = now();
    if (t - windowStart >= 60_000) {
      windowStart = t;
      total = 0;
      limitedNoted = false;
      perClient.clear();
    }
    const n = perClient.get(address) ?? 0;
    if (total >= totalPerMinute || n >= perClientPerMinute) {
      if (!limitedNoted) {
        limitedNoted = true;
        logger.warn('client', '클라이언트 오류 수집 빈도 제한', { limit: n >= perClientPerMinute ? 'client' : 'total' });
      }
      return false;
    }
    if (perClient.size >= 10_000) perClient.clear();
    perClient.set(address, n + 1);
    total += 1;
    return true;
  }

  const noStore = { 'cache-control': 'no-store' };

  return async (event) => {
    if (!sameOrigin(event)) return new Response(null, { status: 403, headers: noStore });
    let address = 'unknown';
    try {
      address = event.getClientAddress();
    } catch {
      /* 주소를 알 수 없으면 한 묶음으로 센다 */
    }
    if (!allow(address)) return new Response(null, { status: 429, headers: { ...noStore, 'retry-after': '60' } });

    const raw = await readLimited(event.request, maxBytes);
    if (raw === undefined) return new Response(null, { status: 413, headers: noStore });
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return new Response(null, { status: 400, headers: noStore });
    }
    const items = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, maxItems);
    const id = who(identify, event);
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const f = pickClientFields(item as Record<string, unknown>);
      if (!f) continue;
      if (alert) logger.error('client', '프론트 오류', { ...f, ...id });
      else logger.warn('client', '프론트 오류', { ...f, ...id });
    }
    return new Response(null, { status: 204, headers: noStore });
  };
}
