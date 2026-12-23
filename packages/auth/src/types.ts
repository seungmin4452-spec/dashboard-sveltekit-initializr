/** 역할. `@wiax/dashboard-db` 의 auth.users.role CHECK 와 같다 */
export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** 저장소가 돌려주는 사용자 */
export interface AuthUser {
  id: string;
  /** 소문자 */
  email: string;
  name: string | null;
  role: Role;
  createdAt: Date;
  lastLoginAt: Date | null;
}

/**
 * `event.locals.user` 모양. log 기능 규약: id·role 은 문자열(로그에는 이 둘만 남는다).
 * email·name 은 화면 표시용이며 로그에 넣지 않는다.
 */
export interface LocalsUser {
  id: string;
  role: Role;
  email: string;
  name: string | null;
}

/** 저장소에 넣는 세션. id 는 쿠키 토큰이 아니라 토큰의 sha256 hex 다 */
export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
  lastSeenAt: Date;
}

/** Google ID 토큰에서 확인을 마친 프로필 */
export interface VerifiedProfile {
  /** Google 계정 고유 ID */
  sub: string;
  /** 소문자 */
  email: string;
  name: string | null;
}

/**
 * 패키지 로그. 비밀값(토큰·코드·client secret·쿠키)과 이메일은 넘기지 않는다.
 * 기본은 콘솔 한 줄(`[auth] 메시지 {"key":"value"}`).
 */
export interface AuthLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export const consoleLogger: AuthLogger = {
  info: (message, fields) => console.info(`[auth] ${message}`, fields ? JSON.stringify(fields) : ''),
  warn: (message, fields) => console.warn(`[auth] ${message}`, fields ? JSON.stringify(fields) : ''),
  error: (message, fields) => console.error(`[auth] ${message}`, fields ? JSON.stringify(fields) : ''),
};

/** 로그인 거부·실패 이유 (로그인 화면이 `?error=` 로 받아 정해진 문구를 보여 준다) */
export const LOGIN_ERRORS = ['config', 'denied', 'state', 'google', 'token', 'unverified', 'domain', 'server'] as const;
export type LoginError = (typeof LOGIN_ERRORS)[number];

/** 로그인 화면용 고정 문구 (값·이메일을 넣지 않는다) */
export const LOGIN_ERROR_MESSAGES: Record<LoginError, string> = {
  config: '로그인이 아직 설정되지 않았습니다. 관리자에게 문의하세요.',
  denied: 'Google 로그인이 취소되었습니다.',
  state: '로그인 요청이 만료되었거나 올바르지 않습니다. 다시 시도하세요.',
  google: 'Google 로그인 처리 중 문제가 생겼습니다. 잠시 뒤 다시 시도하세요.',
  token: 'Google 로그인 정보를 확인하지 못했습니다. 다시 시도하세요.',
  unverified: '이메일이 확인된 Google 계정만 로그인할 수 있습니다.',
  domain: '회사 Google Workspace 계정만 로그인할 수 있습니다.',
  server: '로그인을 마치지 못했습니다. 잠시 뒤 다시 시도하세요.',
};

export function loginErrorMessage(code: string | null | undefined): string | null {
  return code && (LOGIN_ERRORS as readonly string[]).includes(code) ? LOGIN_ERROR_MESSAGES[code as LoginError] : null;
}
