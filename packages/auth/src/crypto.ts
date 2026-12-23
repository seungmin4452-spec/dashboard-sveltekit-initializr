import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

/** 무작위 토큰 (base64url). 기본 32바이트 = 256비트 */
export function randomToken(bytes = 32): string {
  if (bytes < 32) throw new RangeError('토큰은 32바이트 이상이어야 합니다.');
  return randomBytes(bytes).toString('base64url');
}

/** sha256 hex — 세션 토큰을 저장소에 넣을 때 쓴다 (원래 토큰은 쿠키에만) */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** PKCE S256: code_challenge = base64url(sha256(code_verifier)) */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

/** 길이가 달라도 시간 차이가 나지 않는 문자열 비교 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** 서명 키 만들기: 비밀값에서 용도별 키를 뽑는다(HKDF-SHA256). 원래 비밀값을 그대로 HMAC 키로 쓰지 않는다 */
export function deriveKey(secret: string, info: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('wiax-dashboard-auth', 'utf8'), Buffer.from(info, 'utf8'), 32));
}

/** `base64url(JSON).base64url(HMAC)` 로 서명 */
export function sign(payload: unknown, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const mac = createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${mac}`;
}

/** 서명을 확인하고 내용을 돌려준다. 서명이 틀리거나 형식이 이상하면 null */
export function unsign(value: string | undefined, key: Buffer): unknown {
  if (!value || value.length > 4096) return null;
  const dot = value.indexOf('.');
  if (dot <= 0 || dot !== value.lastIndexOf('.')) return null;
  const body = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = createHmac('sha256', key).update(body).digest('base64url');
  if (!safeEqual(mac, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as unknown;
  } catch {
    return null;
  }
}
