/**
 * 파일 로거 + Google Chat 알림 (서버 전용, Node 표준 모듈만 사용).
 *
 * - `LOG_DIR`(기본 `logs`, 실행 폴더 기준)에 `app-YYYY-MM-DD.log` 로 하루 한 파일. 14일 지난 파일은 지운다.
 * - 모든 줄은 콘솔(stdout, error 이상은 stderr)에도 쓴다. 파일을 쓸 수 없으면(권한 없음 등) 콘솔만 남는다.
 * - error 이상은 `CHAT_WEBHOOK_URL` 의 Google Chat Space 로 알린다. 같은 오류는 10분에 1번.
 *   주소가 없으면 알림은 생략하고 로그에만 남긴다(실패로 취급하지 않는다).
 * - 웹훅 주소는 어떤 로그 줄·오류 메시지에도 나오지 않는다.
 */
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { day, escapeMessage, kv, redact, stamp, truncate, type Category, type Fields, type Level } from './format.ts';

export type { Category, Fields, Level } from './format.ts';

export interface LoggerOptions {
  /** 서비스 이름(알림 제목). 기본: `APP_SERVICE` 환경 값, 없으면 `app` */
  service?: string;
  /** 로그 폴더. 기본: `LOG_DIR` 환경 값, 없으면 `logs`. 상대 경로는 실행 폴더 기준 */
  dir?: string;
  /** 보관 일수(오늘 포함). 기본 14 */
  keepDays?: number;
  /** 같은 오류 알림 억제 시간(ms). 기본 10분 */
  dedupMs?: number;
  /** 억제 시간 안에 보낼 수 있는 알림 최대 개수(서로 다른 오류 폭주 방지). 기본 30 */
  maxAlerts?: number;
  /** 콘솔에 쓰지 않을 레벨 아래 (기본 debug: 모두 쓴다). 파일에는 언제나 info 이상 */
  minLevel?: Level;
  /** 환경 값 (기본 process.env). `CHAT_WEBHOOK_URL`·`APP_SERVICE`·`LOG_DIR` 을 읽는다. 웹훅은 알림 때마다 읽는다 */
  env?: Record<string, string | undefined>;
  /** 시험용: 현재 시각 */
  now?: () => Date;
  /** 시험용: fetch */
  fetch?: typeof fetch;
  /** 시험용: 콘솔 (false 면 콘솔에 쓰지 않는다) */
  console?: Pick<Console, 'log' | 'error'> | false;
}

export interface LogOptions {
  /** false 면 error 이상이어도 Chat 알림을 보내지 않는다 */
  alert?: boolean;
}

export interface Logger {
  readonly service: string;
  /** 로그 폴더(절대 경로) */
  readonly dir: string;
  log(level: Level, category: Category, message: string, fields?: Fields, opts?: LogOptions): void;
  debug(category: Category, message: string, fields?: Fields): void;
  info(category: Category, message: string, fields?: Fields): void;
  warn(category: Category, message: string, fields?: Fields): void;
  error(category: Category, message: string, fields?: Fields, opts?: LogOptions): void;
  /**
   * 예외 하나를 한 줄로 남긴다: 오류 이름·메시지·첫 스택 위치, 그리고 `cause`
   * (예: core `DatasetError` 의 `{ path, error }`)를 파일·콘솔에만 남긴다. 응답에는 쓰지 않는다.
   */
  exception(category: Category, message: string, error: unknown, fields?: Fields, opts?: LogOptions & { level?: Level }): void;
  /** Chat 알림 (같은 subject+본문은 억제 시간에 1번). 실패해도 던지지 않는다 */
  notify(subject: string, body: string): Promise<void>;
  /** 보내는 중인 알림을 기다린다 (배치처럼 바로 끝나는 프로세스, 시험용) */
  flush(): Promise<void>;
}

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 };
const DAY_MS = 86_400_000;
const FILE_RE = /^app-(\d{4})-(\d{2})-(\d{2})\.log$/;
/** 같은 오류 판단에서 빼는, 매번 달라지는 값 */
const VOLATILE_RE = /\b(rid|ms|ip|user|role|line|at|path|requestId|elapsedMs|count)=("(?:[^"\\]|\\.)*"|\S+)/g;
/** 파일 쓰기 실패 후 다시 시도할 때까지 (ms) */
const RETRY_MS = 60_000;

/**
 * Drizzle 쿼리 오류(`DrizzleQueryError`, 또는 `query`·`params` 속성이 있는 오류)는 메시지에 SQL 과
 * 매개변수 값을 담는다. 값이 로그·알림에 나가지 않게 원래 오류(cause)까지 벗긴다
 * (db 패키지 `unwrapDbError` 와 같은 규칙. log 는 db 에 의존하지 않으므로 따로 구현).
 */
function isDbQueryError(e: unknown): boolean {
  return e instanceof Error && (e.name === 'DrizzleQueryError' || ('query' in e && 'params' in e));
}

function unwrapDbQuery(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5 && isDbQueryError(current) && (current as Error).cause !== undefined; depth++) current = (current as Error).cause;
  return current;
}

/** DB 오류 메시지의 데이터 값 가리기: pg 는 값을 `: "값"` 꼴로, 중복 키는 `Key (열)=(값)` 꼴로 붙인다 */
export function maskDbValues(message: string): string {
  return message
    .replace(/:\s*"(?:[^"\\]|\\.|"")*"?/g, ': "***"')
    .replace(/:\s*'(?:[^'\\]|\\.|'')*'?/g, ": '***'")
    .replace(/(\bKey \([^)]*\))=\((?:[^()]|\([^()]*\))*\)/g, '$1=(***)');
}

/** 쿼리 오류에서 벗겨 낸 원래 오류. 벗길 cause 가 없으면 메시지 대신 일반 문구 */
function dbErrorParts(error: Error): { inner: unknown; name: string; msg: string | undefined } {
  const inner = unwrapDbQuery(error);
  if (isDbQueryError(inner)) return { inner, name: (inner as Error).name, msg: 'DB 쿼리 실패(SQL·값은 남기지 않음)' };
  if (inner instanceof Error) return { inner, name: inner.name, msg: maskDbValues(inner.message) };
  return { inner, name: typeof inner, msg: undefined };
}

function codeOf(e: unknown): string | number | undefined {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}

/** 오류 값 → 로그 필드 (`error`, `msg`, `at`, `cause_*`). DB 쿼리 오류는 SQL·매개변수 값 없이 원래 오류만 */
export function errorFields(error: unknown): Fields {
  if (!(error instanceof Error)) {
    return { error: typeof error, msg: error === undefined || error === null ? undefined : truncate(String(error), 300) };
  }
  if (isDbQueryError(error)) {
    const { inner, name, msg } = dbErrorParts(error);
    const fields: Fields = { error: name, msg: msg === undefined ? undefined : truncate(msg, 300), query_error: error.name };
    const code = codeOf(inner);
    if (code !== undefined) fields.code = code;
    const at = firstFrame(error.stack);
    if (at) fields.at = at;
    return fields;
  }
  const fields: Fields = { error: error.name, msg: error.message };
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' || typeof code === 'number') fields.code = code;
  const status = (error as { status?: unknown }).status;
  if (typeof status === 'number') fields.status = status;
  const at = firstFrame(error.stack);
  if (at) fields.at = at;
  Object.assign(fields, causeFields(error.cause));
  return fields;
}

/** 스택의 첫 위치(파일:줄:칸)만. 프로젝트 밖 절대 경로는 줄이지 않는다(서버 로그 전용) */
function firstFrame(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  for (const line of stack.split('\n').slice(1)) {
    const m = /\(?((?:file:\/\/)?[^\s()]+:\d+:\d+)\)?\s*$/.exec(line.trim());
    if (m) return m[1];
  }
  return undefined;
}

/**
 * cause → 필드. core `DatasetError` 는 `{ path, error }`(파일 경로·원래 오류) 또는 ZodError 를 담는다.
 * 경로는 서버 로그에만 남기는 정보다.
 */
function causeFields(cause: unknown): Fields {
  if (cause === undefined || cause === null) return {};
  if (cause instanceof Error) return causeOfError(cause);
  if (typeof cause === 'object') {
    const o = cause as Record<string, unknown>;
    const fields: Fields = {};
    if (typeof o.path === 'string') fields.cause_path = o.path;
    if (o.error !== undefined) Object.assign(fields, causeOfError(o.error));
    if (!Object.keys(fields).length) fields.cause = o;
    return fields;
  }
  return { cause: String(cause) };
}

function causeOfError(e: unknown): Fields {
  if (!(e instanceof Error)) return { cause: e };
  if (isDbQueryError(e)) {
    const { inner, name, msg } = dbErrorParts(e);
    const fields: Fields = { cause_error: name, cause_msg: msg };
    const code = codeOf(inner);
    if (typeof code === 'string') fields.cause_code = code;
    return fields;
  }
  const issues = (e as { issues?: unknown }).issues;
  if (Array.isArray(issues)) {
    // ZodError: 처음 3개 이슈의 위치·문구만 (값은 넣지 않는다)
    const where = issues
      .slice(0, 3)
      .map((i: { path?: unknown[]; message?: unknown }) => `${(i.path ?? []).join('.')}: ${String(i.message ?? '')}`)
      .join(' / ');
    return { cause_error: e.name, cause_issues: where };
  }
  const fields: Fields = { cause_error: e.name, cause_msg: e.message };
  const code = (e as { code?: unknown }).code;
  if (typeof code === 'string') fields.cause_code = code;
  return fields;
}

/** Google Chat 본문 이스케이프: `&`·`<`·`>` → HTML 개체 (Chat 이 멘션·링크로 해석하지 않는다) */
export function chatSafe(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 웹훅 주소 검사: https (또는 시험용 로컬 http) 만 */
function webhookOk(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const out = options.console === undefined ? console : options.console;
  const service = options.service || env.APP_SERVICE || 'app';
  const rawDir = options.dir || env.LOG_DIR || 'logs';
  const dir = isAbsolute(rawDir) ? rawDir : resolve(process.cwd(), rawDir);
  const keepDays = Math.max(1, options.keepDays ?? 14);
  const dedupMs = options.dedupMs ?? 10 * 60_000;
  const maxAlerts = options.maxAlerts ?? 30;
  const minLevel = LEVELS[options.minLevel ?? 'debug'];

  let dirReady = false;
  let failedAt = -Infinity;
  let lastCleanup = '';
  const seen = new Map<string, { at: number; count: number }>();
  let windowStart = -Infinity;
  let sentInWindow = 0;
  const pending = new Set<Promise<void>>();

  const webhook = () => (env.CHAT_WEBHOOK_URL ?? '').trim();
  const secrets = () => {
    const w = webhook();
    return w ? [w] : [];
  };

  function writeConsole(level: Level, line: string) {
    if (!out || LEVELS[level] < minLevel) return;
    if (LEVELS[level] >= LEVELS.error) out.error(line);
    else out.log(line);
  }

  function writeFile(line: string, at: Date) {
    const t = at.getTime();
    if (t - failedAt < RETRY_MS) return;
    const today = day(at);
    try {
      if (!dirReady) {
        mkdirSync(dir, { recursive: true });
        dirReady = true;
      }
      appendFileSync(join(dir, `app-${today}.log`), `${line}\n`, 'utf8');
      failedAt = -Infinity;
    } catch (e) {
      dirReady = false;
      failedAt = t;
      // 파일을 못 쓰면 콘솔만 남는다. 이 안내도 한 번(재시도 간격마다)만.
      if (out) out.error(`${stamp(at)} WARN  server ${kv('로그 파일을 쓸 수 없어 콘솔에만 남깁니다', { dir, error: (e as { code?: string }).code ?? (e as Error).name })}`);
      return;
    }
    if (lastCleanup !== today) {
      lastCleanup = today;
      cleanup(at);
    }
  }

  /** 오늘 포함 keepDays 일보다 오래된 app-YYYY-MM-DD.log 를 지운다 */
  function cleanup(at: Date) {
    const today = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const m = FILE_RE.exec(name);
      if (!m) continue;
      const fileDay = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (Math.round((today - fileDay) / DAY_MS) >= keepDays) {
        try {
          unlinkSync(join(dir, name));
        } catch {
          /* 다음 날 다시 시도 */
        }
      }
    }
  }

  function emit(level: Level, category: Category, text: string, at = now()): string {
    const safe = redact(escapeMessage(text), secrets());
    const line = `${stamp(at)} ${level.toUpperCase().padEnd(5)} ${category.padEnd(6)} ${safe}`;
    writeConsole(level, line);
    if (LEVELS[level] >= LEVELS.info) writeFile(line, at);
    return safe;
  }

  function log(level: Level, category: Category, message: string, fields: Fields = {}, opts: LogOptions = {}) {
    emit(level, category, kv(message, fields));
    if (LEVELS[level] >= LEVELS.error && opts.alert !== false) {
      // cause_*(서버 파일 경로·원래 오류)와 스택 위치는 로그 파일·콘솔에만. 알림에는 넣지 않는다.
      const brief = Object.fromEntries(Object.entries(fields).filter(([k]) => !k.startsWith('cause') && k !== 'at'));
      track(notify(`${level.toUpperCase()} ${category}`, kv(message, brief)));
    }
  }

  function track(p: Promise<void>) {
    pending.add(p);
    void p.finally(() => pending.delete(p));
  }

  async function notify(subject: string, body: string): Promise<void> {
    try {
      const at = now();
      const t = at.getTime();
      const cleanBody = redact(escapeMessage(body), secrets());
      const key = `${subject}|${cleanBody.replace(VOLATILE_RE, '').replace(/\s+/g, ' ').trim().slice(0, 160)}`;
      const prev = seen.get(key);
      if (prev && t - prev.at < dedupMs) {
        prev.count += 1;
        return;
      }
      if (t - windowStart >= dedupMs) {
        windowStart = t;
        sentInWindow = 0;
      }
      if (sentInWindow >= maxAlerts) {
        if (sentInWindow === maxAlerts) emit('warn', 'alert', kv('알림이 너무 많아 잠시 보내지 않습니다', { limit: maxAlerts }), at);
        sentInWindow += 1;
        return;
      }
      sentInWindow += 1;
      seen.set(key, { at: t, count: 0 });
      if (seen.size > 1000) for (const [k, v] of seen) if (t - v.at >= dedupMs) seen.delete(k);

      const url = webhook();
      if (!url) {
        emit('info', 'alert', kv('알림 생략(CHAT_WEBHOOK_URL 없음)', { subject }), at);
        return;
      }
      if (!webhookOk(url)) {
        emit('warn', 'alert', kv('알림 생략(CHAT_WEBHOOK_URL 형식 오류)', { subject }), at);
        return;
      }
      const more = prev && prev.count ? ` · 직전 10분 같은 오류 ${prev.count}회 더` : '';
      // Chat 문법(`<users/all>` 전체 멘션, `<https://…|문구>` 링크)을 무력화해 글자 그대로 보이게 한다
      const text = chatSafe(`🚨 [${service}] ${subject}\n${truncate(cleanBody, 1000)}\n${stamp(at)}${more}`);
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ text }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) emit('warn', 'alert', kv('Chat 알림 실패', { status: res.status }));
    } catch (e) {
      // 오류 메시지에 주소가 들어 있을 수 있으므로 이름만 남긴다
      emit('warn', 'alert', kv('Chat 알림 실패', { error: e instanceof Error ? e.name : typeof e }));
    }
  }

  return {
    service,
    dir,
    log,
    debug: (c, m, f) => log('debug', c, m, f),
    info: (c, m, f) => log('info', c, m, f),
    warn: (c, m, f) => log('warn', c, m, f),
    error: (c, m, f, o) => log('error', c, m, f, o),
    exception(category, message, error, fields = {}, opts = {}) {
      log(opts.level ?? 'error', category, message, { ...fields, ...errorFields(error) }, opts);
    },
    notify(subject, body) {
      const p = notify(subject, body);
      track(p);
      return p;
    },
    async flush() {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}
