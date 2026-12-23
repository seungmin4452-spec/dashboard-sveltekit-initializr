/**
 * Google OAuth 2.0 / OpenID Connect (authorization code + PKCE S256 + state + nonce).
 * 라이브러리 의존: jose (ID 토큰 서명·클레임 검증, JWKS 캐시).
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { emailDomain } from './config.ts';
import { safeEqual } from './crypto.ts';
import type { VerifiedProfile } from './types.ts';

export interface GoogleEndpoints {
  authorization: string;
  token: string;
  jwks: string;
  /** ID 토큰 iss 로 받는 값 */
  issuers: string[];
}

export const GOOGLE_ENDPOINTS: GoogleEndpoints = {
  authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  jwks: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  /** 시험용: 모의 Google 주소 */
  endpoints?: Partial<GoogleEndpoints>;
  /** 토큰 요청용 fetch (기본 globalThis.fetch) */
  fetch?: typeof fetch;
  /** 시험용: JWKS 대신 쓸 키 함수 (기본: endpoints.jwks 를 원격 조회·캐시) */
  jwks?: JWTVerifyGetKey;
  /** 토큰 요청 제한 시간 ms (기본 10000) */
  timeoutMs?: number;
  /** 허용하는 시계 차이 초 (기본 60) */
  clockToleranceSec?: number;
}

/** 로그인 실패 이유가 담긴 오류. message 에 토큰·코드·응답 본문을 넣지 않는다 */
export class GoogleAuthError extends Error {
  readonly reason: 'google' | 'token' | 'state' | 'unverified' | 'domain';
  readonly detail?: string;
  constructor(reason: GoogleAuthError['reason'], detail?: string) {
    super(`Google 로그인 실패: ${reason}${detail ? ` (${detail})` : ''}`);
    this.name = 'GoogleAuthError';
    this.reason = reason;
    this.detail = detail;
  }
}

export interface AuthorizationParams {
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  /** hd 힌트(계정 선택 화면에서 회사 계정을 우선). 검증은 콜백에서 따로 한다 */
  hostedDomain?: string;
}

export function createGoogleClient(config: GoogleConfig) {
  const endpoints: GoogleEndpoints = { ...GOOGLE_ENDPOINTS, ...config.endpoints };
  const doFetch = config.fetch ?? globalThis.fetch;
  let jwks: JWTVerifyGetKey | undefined = config.jwks;
  const keys = () => (jwks ??= createRemoteJWKSet(new URL(endpoints.jwks), { timeoutDuration: 5000, cacheMaxAge: 10 * 60_000 }));

  function authorizationUrl(p: AuthorizationParams): string {
    const url = new URL(endpoints.authorization);
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', p.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', p.state);
    url.searchParams.set('nonce', p.nonce);
    url.searchParams.set('code_challenge', p.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    if (p.hostedDomain) url.searchParams.set('hd', p.hostedDomain);
    return url.toString();
  }

  /** code → id_token. 실패하면 GoogleAuthError('google'), detail 은 Google 오류 코드(영문 소문자·밑줄)만 */
  async function exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<string> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    });
    let response: Response;
    try {
      response = await doFetch(endpoints.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs ?? 10_000),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      throw new GoogleAuthError('google', name === 'TimeoutError' ? 'timeout' : 'network');
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new GoogleAuthError('google', `http-${response.status}`);
    }
    const data = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    if (!response.ok) {
      const code = typeof data.error === 'string' && /^[a-z_]{1,40}$/.test(data.error) ? data.error : `http-${response.status}`;
      throw new GoogleAuthError('google', code);
    }
    if (typeof data.id_token !== 'string' || !data.id_token) throw new GoogleAuthError('google', 'no-id-token');
    return data.id_token;
  }

  /** ID 토큰 서명(RS256, JWKS)·iss·aud·exp·nonce 확인 → 클레임 */
  async function verifyIdToken(idToken: string, nonce: string): Promise<JWTPayload> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(idToken, keys(), {
        issuer: endpoints.issuers,
        audience: config.clientId,
        algorithms: ['RS256'],
        clockTolerance: config.clockToleranceSec ?? 60,
        requiredClaims: ['sub', 'exp', 'iat'],
      }));
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'invalid';
      throw new GoogleAuthError('token', code);
    }
    // 여러 aud 가 있으면 azp 가 이 클라이언트여야 한다 (OIDC Core 3.1.3.7)
    if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== config.clientId) {
      throw new GoogleAuthError('token', 'azp');
    }
    if (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, nonce)) throw new GoogleAuthError('state', 'nonce');
    return payload;
  }

  return { endpoints, authorizationUrl, exchangeCode, verifyIdToken };
}

export type GoogleClient = ReturnType<typeof createGoogleClient>;

/**
 * 확인된 클레임에서 프로필을 꺼내며 회사 계정 규칙을 확인한다.
 * - email_verified 가 true 여야 한다
 * - hd(Workspace 도메인)와 이메일 도메인이 모두 허용 목록에 있어야 한다 (개인 gmail 은 hd 가 없다)
 */
export function profileFromClaims(claims: JWTPayload, allowedDomains: string[]): VerifiedProfile {
  const sub = claims.sub;
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (typeof sub !== 'string' || !sub || sub.length > 255) throw new GoogleAuthError('token', 'sub');
  if (!email || email.length > 320) throw new GoogleAuthError('token', 'email');
  if (claims.email_verified !== true) throw new GoogleAuthError('unverified');
  const domain = emailDomain(email);
  const hd = typeof claims.hd === 'string' ? claims.hd.trim().toLowerCase() : '';
  if (!allowedDomains.length) throw new GoogleAuthError('domain', 'not-configured');
  if (!hd || !allowedDomains.includes(hd)) throw new GoogleAuthError('domain', 'hd');
  if (!domain || !allowedDomains.includes(domain)) throw new GoogleAuthError('domain', 'email');
  const name = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim().slice(0, 200) : null;
  return { sub, email, name };
}
