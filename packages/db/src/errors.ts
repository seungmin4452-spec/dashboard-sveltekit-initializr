/**
 * DB 오류를 로그에 남겨도 되는 모양으로 바꾼다.
 *
 * 원칙 (core DatasetError 와 같음)
 * - 응답 메시지: 일반 문구만. 연결 정보·SQL·값을 넣지 않는다.
 * - cause(서버 로그용): 원인을 알 수 있을 만큼만. 연결 문자열·사용자·비밀번호·호스트·포트는 지운다.
 *
 * 원래 오류 객체를 그대로 로그에 넘기지 않는 이유: Node 의 URL 파싱 오류는 `input` 에 연결 문자열 전체를,
 * 연결 오류는 `address`·`port` 와 메시지에 호스트:포트를, 인증 오류 메시지는 사용자 이름을 담는다.
 */
import { DrizzleQueryError } from 'drizzle-orm';

/** 로그에 남겨도 되는 DB 오류 요약 */
export interface SafeDbError {
  name: string;
  /** SQLSTATE(예: 42P01) 또는 Node 오류 코드(예: ECONNREFUSED) */
  code?: string;
  /** 가린 뒤의 메시지 (SQL 문·매개변수 값은 넣지 않는다) */
  message: string;
  /** 연결·인증·DB 없음처럼 원천에 닿지 못한 경우 true */
  connection: boolean;
}

const MASK = '***';

/** postgres://… 연결 문자열 전체 */
const CONNECTION_URL = /\bpostgres(?:ql)?:\/\/[^\s'"`]*/gi;
/**
 * IPv4(포트 선택), [IPv6](포트 선택), 호스트명:포트(포트 필수).
 * 호스트명은 포트가 붙은 것만 가린다 — `mart.sample` 같은 테이블 이름은 남겨야 원인을 알 수 있다.
 */
const HOST_PORT = /\[[0-9a-f:.]+\](?::\d{1,5})?|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*:\d{1,5}\b/gi;
/** 인증·DB 없음 메시지의 사용자·DB 이름: for user "app", database "feed" */
const QUOTED_IDENTITY = /\b(user|role|database)\s+"[^"]*"/gi;

/** 연결 오류로 보는 SQLSTATE 앞자리·코드 */
const CONNECTION_SQLSTATE = /^(08|28|3D000|53300|57P0[1-4])/;
const CONNECTION_MESSAGES = [
  'timeout exceeded when trying to connect',
  'connection terminated',
  'connection timeout',
  'client has encountered a connection error',
];

/** 연결 문자열에서 가려야 할 값(문자열 전체, 사용자, 비밀번호)을 뽑는다. 파싱에 실패하면 문자열 전체만. */
export function connectionSecrets(url: string | undefined): string[] {
  if (!url) return [];
  const secrets = [url];
  try {
    const parsed = new URL(url);
    for (const value of [parsed.password, parsed.username]) {
      if (!value) continue;
      secrets.push(value);
      try {
        secrets.push(decodeURIComponent(value));
      } catch {
        // 잘못된 % 인코딩: 원래 값만 가린다
      }
    }
  } catch {
    // 파싱할 수 없는 문자열: 전체만 가린다
  }
  // 긴 것부터 바꿔야 부분 문자열이 먼저 바뀌어 긴 값이 남는 일이 없다
  return [...new Set(secrets.filter((s) => s.length > 0))].sort((a, b) => b.length - a.length);
}

/** 메시지에서 연결 정보를 지운다. secrets 는 정확히 일치하는 값을 추가로 가린다. */
export function redactConnection(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(MASK);
  return out
    .replace(CONNECTION_URL, `postgres://${MASK}`)
    .replace(QUOTED_IDENTITY, (_, kind: string) => `${kind} "${MASK}"`)
    .replace(HOST_PORT, MASK);
}

/**
 * Drizzle 은 쿼리 오류를 DrizzleQueryError(메시지에 SQL·매개변수 값 포함)로 감싸고 원래 오류를 cause 에 둔다.
 * 요약에는 SQL·매개변수를 넣지 않으므로 원래 오류(pg·Node 오류)까지 벗긴다.
 */
export function unwrapDbError(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5; depth++) {
    if (
      current instanceof DrizzleQueryError ||
      (current instanceof Error && 'query' in current && 'params' in current && current.cause !== undefined)
    ) {
      current = current.cause;
    } else break;
  }
  return current;
}

function readString(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : undefined;
}

/** 오류가 연결(원천에 닿지 못함) 문제인지 */
export function isConnectionError(input: unknown): boolean {
  const error = unwrapDbError(input);
  if (error instanceof DatabaseConfigError) return true;
  if (error instanceof AggregateError) return error.errors.some(isConnectionError) || error.errors.length === 0;
  const code = readString(error, 'code');
  if (code && CONNECTION_SQLSTATE.test(code)) return true;
  if (readString(error, 'syscall')) return true;
  if (code && (/^E[A-Z]+$/.test(code) || code === 'ERR_INVALID_URL')) return true;
  const message = (readString(error, 'message') ?? '').toLowerCase();
  return CONNECTION_MESSAGES.some((m) => message.includes(m));
}

/**
 * 오류를 로그용 요약으로 바꾼다. 원래 오류의 다른 속성(input·address·port·stack·cause)은 버린다.
 * Node 시스템 오류(연결 거부 등)는 메시지 대신 `syscall code` 만 남긴다(메시지에 주소가 들어 있다).
 */
export function safeDbError(input: unknown, secrets: readonly string[] = []): SafeDbError {
  const error = unwrapDbError(input);
  const inner = error instanceof AggregateError && error.errors.length > 0 ? error.errors[0] : error;
  const connection = isConnectionError(error);
  const name = readString(inner, 'name') ?? (inner instanceof Error ? inner.constructor.name : typeof inner);
  const code = readString(inner, 'code');
  const syscall = readString(inner, 'syscall');
  let message: string;
  if (error instanceof DatabaseConfigError) message = error.message;
  else if (code === 'ERR_INVALID_URL') message = 'DATABASE_URL 형식이 올바르지 않습니다.';
  else if (syscall) message = `${syscall} ${code ?? 'failed'}`;
  else message = redactConnection(readString(inner, 'message') ?? String(inner), secrets);
  return { name, ...(code ? { code } : {}), message: message.slice(0, 500), connection };
}

/** DATABASE_URL 이 없거나 비었을 때. 메시지에 값이 들어가지 않는다. */
export class DatabaseConfigError extends Error {
  constructor(message = 'DATABASE_URL 이 설정되지 않았습니다. 실행 환경 변수(.env 또는 CI 변수)에 넣으세요.') {
    super(message);
    this.name = 'DatabaseConfigError';
  }
}
