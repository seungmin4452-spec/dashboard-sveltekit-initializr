import { describe, expect, it } from 'vitest';
import { emailDomain, parseAdminEmails, parseAllowedDomains, parseOrigin } from '../src/config.ts';
import { deriveKey, pkceChallenge, randomToken, safeEqual, sha256Hex, sign, unsign } from '../src/crypto.ts';

describe('환경 값', () => {
  it('ALLOWED_DOMAIN: 쉼표·소문자·중복·잘못된 값', () => {
    expect(parseAllowedDomains(' Example.com, example.co.kr ,example.com,@corp.example, bad domain,localhost')).toEqual([
      'example.com',
      'example.co.kr',
      'corp.example',
    ]);
    expect(parseAllowedDomains(undefined)).toEqual([]);
    expect(parseAllowedDomains('')).toEqual([]);
  });

  it('ADMIN_EMAILS: 대소문자 무시', () => {
    expect(parseAdminEmails('Boss@Example.com, ops@example.com,,x, boss@example.com')).toEqual(['boss@example.com', 'ops@example.com']);
  });

  it('emailDomain', () => {
    expect(emailDomain('a@Example.com')).toBe('example.com');
    expect(emailDomain('a@b@example.com')).toBeNull();
    expect(emailDomain('@example.com')).toBeNull();
  });

  it('ORIGIN: 출처만', () => {
    expect(parseOrigin('https://dash.example.com')).toBe('https://dash.example.com');
    expect(parseOrigin('https://dash.example.com/')).toBe('https://dash.example.com');
    expect(parseOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(parseOrigin('https://dash.example.com/feed')).toBeNull();
    expect(parseOrigin('ftp://x')).toBeNull();
    expect(parseOrigin('')).toBeNull();
  });
});

describe('암호 도구', () => {
  it('세션 토큰은 32바이트 이상 무작위, 해시는 sha256 hex', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
    expect(() => randomToken(16)).toThrow();
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('PKCE S256 (RFC 7636 부록 B 예시)', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('서명 쿠키: 고치면 거부, 다른 키면 거부', () => {
    const key = deriveKey('s1', 'login-flow-cookie');
    const value = sign({ s: 'state' }, key);
    expect(unsign(value, key)).toEqual({ s: 'state' });
    expect(unsign(value, deriveKey('s2', 'login-flow-cookie'))).toBeNull();
    const [body, mac] = value.split('.');
    const tampered = Buffer.from(JSON.stringify({ s: 'evil' })).toString('base64url');
    expect(unsign(`${tampered}.${mac}`, key)).toBeNull();
    expect(unsign(`${body}.`, key)).toBeNull();
    expect(unsign(undefined, key)).toBeNull();
    expect(unsign('a.b.c', key)).toBeNull();
  });

  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
