/**
 * 비밀값 가리기. 배치 로그·알림·감사 기록에 들어가는 오류 문구는 모두 여기를 거친다.
 *
 * 가리는 것
 * - 넘겨받은 비밀값 문자열 그대로(서비스 계정 파일 경로, 웹훅 주소, DB 연결 문자열·사용자·비밀번호 등)
 * - 형태로 알 수 있는 것: postgres:// 연결 문자열, Chat 웹훅·key=/token= 이 붙은 주소, Bearer·ya29. 액세스 토큰,
 *   개인 키 블록, "private_key" 값, 서비스 계정 이메일, .json 파일 경로
 *
 * 원래 오류 객체(stack·config·response 헤더 등)는 그대로 넘기지 않는다. 이름·코드·가린 메시지만 남긴다.
 */

/** 로그에 남겨도 되는 오류 요약 */
export interface SafeError {
  name: string;
  /** SQLSTATE(예: 42P01)나 Node·HTTP 오류 코드 */
  code?: string;
  /** 가린 뒤의 메시지 (500자 이하) */
  message: string;
}

const MASK = '***';

const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  [/"private_key(?:_id)?"\s*:\s*"[^"]*"?/g, `"private_key": "${MASK}"`],
  [/\bpostgres(?:ql)?:\/\/[^\s'"`]*/gi, `postgres://${MASK}`],
  [/https?:\/\/chat\.googleapis\.com\/[^\s'"`]*/gi, `https://chat.googleapis.com/${MASK}`],
  [/https?:\/\/[^\s'"`?]+\?[^\s'"`]*\b(?:key|token|access_token|sig|signature)=[^\s'"`]*/gi, MASK],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${MASK}`],
  [/\bya29\.[A-Za-z0-9._-]+/g, MASK],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.iam\.gserviceaccount\.com/gi, `${MASK}@iam`],
  // 파일 경로 끝의 .json (서비스 계정 파일 등). 드라이브·/·./·../ 로 시작하는 경로만
  [/(?:[A-Za-z]:[\\/]|\.{0,2}[\\/])[^\s'"`<>|]*\.json\b/g, `${MASK}.json`],
];

/** 가릴 가치가 있는 값만 (너무 짧은 값은 평범한 낱말까지 가리게 된다) */
function usable(values: readonly (string | undefined | null)[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    const s = (v ?? '').trim();
    if (s.length >= 4) out.add(s);
  }
  // 긴 것부터 바꿔야 부분 문자열이 먼저 바뀌어 긴 값이 남는 일이 없다
  return [...out].sort((a, b) => b.length - a.length);
}

/** 연결 문자열 등 URL 에서 사용자·비밀번호도 함께 뽑는다 */
function urlParts(value: string): string[] {
  try {
    const u = new URL(value);
    const parts = [u.password, u.username];
    for (const p of [u.password, u.username]) {
      try {
        parts.push(decodeURIComponent(p));
      } catch {
        // 잘못된 % 인코딩: 원래 값만
      }
    }
    return parts;
  } catch {
    return [];
  }
}

/** 이 환경 변수의 값은 로그·알림에 나오면 안 된다 */
export const SECRET_ENV_KEYS = ['GOOGLE_APPLICATION_CREDENTIALS', 'CHAT_WEBHOOK_URL', 'DATABASE_URL'] as const;

/**
 * 환경 변수에서 가릴 값 목록을 만든다: 서비스 계정 파일 경로, 웹훅 주소, DB 연결 문자열과 그 사용자·비밀번호.
 * 값 자체는 어디에도 출력하지 않는다.
 */
export function envSecrets(env: Record<string, string | undefined> = process.env, keys: readonly string[] = SECRET_ENV_KEYS): string[] {
  const values: string[] = [];
  for (const key of keys) {
    const v = env[key];
    if (!v) continue;
    values.push(v, ...urlParts(v));
    // 경로는 파일 이름만으로도 찾을 수 있게 마지막 조각도 가린다
    const name = v.split(/[\\/]/).at(-1);
    if (name && name !== v) values.push(name);
  }
  return usable(values);
}

/** 문자열에서 비밀값을 가린다 */
export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of usable(secrets)) out = out.split(secret).join(MASK);
  for (const [re, replacement] of PATTERNS) out = out.replace(re, replacement);
  return out;
}

/**
 * pg 오류 메시지의 데이터 값 가리기. pg 는 값을 `: "값"` 꼴로 붙인다
 * (예: `invalid input syntax for type integer: "abc"`, `... for enum foo: "x"`).
 * 식별자(`relation "mart.sample" does not exist`)는 콜론 뒤가 아니므로 남는다.
 * `Key (col)=(값)` 꼴(DETAIL 이 메시지에 섞인 경우)도 값만 가린다.
 */
export function maskQuotedValues(text: string): string {
  return text
    .replace(/:\s*"(?:[^"\\]|\\.|"")*"?/g, `: "${MASK}"`)
    .replace(/:\s*'(?:[^'\\]|\\.|'')*'?/g, `: '${MASK}'`)
    .replace(/(\bKey \([^)]*\))=\((?:[^()]|\([^()]*\))*\)/g, `$1=(${MASK})`);
}

function readString(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;
}

/**
 * Drizzle 쿼리 오류는 메시지에 SQL 과 매개변수 값을 담고 원래 오류를 cause 에 둔다.
 * 요약에는 값이 들어가면 안 되므로 원래 오류까지 벗긴다.
 */
function unwrap(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5; depth++) {
    if (
      current instanceof Error &&
      current.cause !== undefined &&
      (current.name === 'DrizzleQueryError' || ('query' in current && 'params' in current))
    ) {
      current = current.cause;
    } else break;
  }
  return current;
}

/**
 * 오류를 로그용 요약으로. Node 시스템 오류(연결 거부·파일 없음 등)는 메시지 대신 `syscall code`
 * (메시지에 주소·경로가 들어 있다)를 남긴다.
 */
export function safeError(input: unknown, secrets: readonly string[] = []): SafeError {
  const error = unwrap(input);
  const name = readString(error, 'name') ?? (error instanceof Error ? error.constructor.name : typeof error);
  const code = readString(error, 'code');
  const syscall = readString(error, 'syscall');
  let message: string;
  if (syscall) message = `${syscall} ${code ?? 'failed'}`;
  else if (error instanceof Error || readString(error, 'message') !== undefined) message = readString(error, 'message') ?? '';
  else message = String(error);
  message = maskQuotedValues(redactSecrets(message, secrets)).replace(/\s+/g, ' ').trim().slice(0, 500);
  return { name: redactSecrets(name, secrets).slice(0, 100), ...(code ? { code: redactSecrets(code, secrets).slice(0, 50) } : {}), message };
}
