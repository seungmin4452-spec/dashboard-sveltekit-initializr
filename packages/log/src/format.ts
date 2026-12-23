/**
 * 한 줄 텍스트 로그 형식 (팀 규칙).
 *
 *   2026-12-21 10:03:12 ERROR server 요청 처리 실패 route=/api/datasets/[id] path="/kpi/api/datasets/a b" status=500
 *
 * `시각 레벨 분류 메시지 key=value ...`. 값에 공백·따옴표·제어 문자가 있으면 JSON 문자열(큰따옴표, 이스케이프)로 쓴다.
 * 요청에서 온 값이 줄바꿈으로 가짜 로그 줄을 만들지 못하게(줄 위조) 모든 제어 문자는 이스케이프된다.
 */

export type Level = 'debug' | 'info' | 'warn' | 'error' | 'fatal';
export type Category = 'action' | 'api' | 'client' | 'server' | 'data' | 'job' | 'alert';

export type Fields = Record<string, unknown>;

/** 값 하나의 기본 최대 길이(자). 넘으면 잘라 내고 `…`를 붙인다 */
export const MAX_VALUE_LENGTH = 300;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 로컬 시각 `YYYY-MM-DD HH:MM:SS` */
export function stamp(d: Date): string {
  return `${day(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 로컬 날짜 `YYYY-MM-DD` (파일 이름에 쓴다) */
export function day(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 제어 문자(C0·C1), 서식 문자(양방향·폭 없는 문자 등), 줄·문단 구분 문자
const UNSAFE = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;
// 따옴표 없이 쓸 수 있는 값: 공백·따옴표·`=`·`\`·제어 문자가 없는 것
const BARE = /^[^\s"'=\\\p{Cc}\p{Cf}\u2028\u2029]+$/u;

function escapeUnsafe(s: string): string {
  return s.replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** 문자열을 로그 한 줄 안에 안전하게 넣을 수 있는 JSON 문자열로 (큰따옴표 포함) */
export function quote(s: string): string {
  // JSON.stringify 는 C0 제어 문자·따옴표·역슬래시를 이스케이프한다. 나머지(C1, 서식, U+2028/2029)는 직접.
  return escapeUnsafe(JSON.stringify(s));
}

/** 길이 제한(코드 포인트 기준이 아니라 UTF-16 단위, 대리 쌍은 쪼개지 않는다) */
export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  let cut = max;
  const code = s.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return `${s.slice(0, cut)}…`;
}

function stringify(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString();
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return Object.prototype.toString.call(v);
  }
}

/** 값 하나를 로그 표기로: 빈 값·공백·따옴표·제어 문자가 있으면 JSON 문자열 */
export function formatValue(v: unknown, max = MAX_VALUE_LENGTH): string {
  const s = truncate(stringify(v), max);
  return s && BARE.test(s) ? s : quote(s);
}

const KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,39}$/;

/**
 * `메시지 key=value key="공백 있는 값"`. null·undefined 값은 뺀다.
 * 키는 코드에서 정하는 이름이어야 한다(영문·숫자·`_.-`). 형식에 맞지 않는 키는 `_` 로 바꾼다.
 */
export function kv(message: string, fields: Fields = {}, max = MAX_VALUE_LENGTH): string {
  const parts = message ? [escapeMessage(message)] : [];
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) continue;
    parts.push(`${KEY.test(k) ? k : '_'}=${formatValue(v, max)}`);
  }
  return parts.join(' ');
}

/** 자유 문구(메시지)의 제어 문자·줄바꿈을 이스케이프해 한 줄로 */
export function escapeMessage(s: string): string {
  return escapeUnsafe(s);
}

// ── 민감한 값 가리기 ─────────────────────────────────────
const SECRET_KV = /\b(password|passwd|pwd|token|access_token|refresh_token|id_token|secret|client_secret|api[_-]?key|authorization|cookie|set-cookie|session|sid)(=|:\s*)("(?:[^"\\]|\\.)*"|[^\s&"]+)/gi;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:"]+:[^\s/@"]+@/gi;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g;
// Google Chat 웹훅 주소(spaces/... 경로)와 key·token 쿼리
const CHAT_WEBHOOK = /https?:\/\/chat\.googleapis\.com\/[^\s"']*/gi;
const QUERY_SECRET = /([?&](?:key|token|access_token|code|state|sig|signature)=)[^\s&"#]+/gi;

/**
 * 로그 줄에서 비밀처럼 보이는 값을 가린다(이중 방어). 기본 원칙은 애초에 넣지 않는 것이다.
 * `extra` 에 준 문자열(예: 설정된 웹훅 주소)은 어디에 나오든 `[hidden]` 으로 바꾼다.
 */
export function redact(line: string, extra: readonly string[] = []): string {
  let out = line;
  for (const secret of extra) {
    if (secret && secret.length >= 8) out = out.split(secret).join('[hidden]');
  }
  return out
    .replace(CHAT_WEBHOOK, '[chat-webhook]')
    .replace(URL_CREDENTIALS, '$1***@')
    .replace(BEARER, '$1 ***')
    .replace(QUERY_SECRET, '$1***')
    .replace(SECRET_KV, '$1$2***');
}
