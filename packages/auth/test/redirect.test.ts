import { describe, expect, it } from 'vitest';
import { appPath, decodePathname, normalizeBase, safeRedirect } from '../src/redirect.ts';

describe('safeRedirect (돌아갈 경로)', () => {
  const base = '/feed';
  const ok = (input: unknown) => safeRedirect(input, { base });

  it('같은 앱 경로는 그대로 (쿼리 포함, 해시는 버림)', () => {
    expect(ok('/feed/')).toBe('/feed/');
    expect(ok('/feed')).toBe('/feed');
    expect(ok('/feed/grid?page=2')).toBe('/feed/grid?page=2');
    expect(ok('/feed/admin#x')).toBe('/feed/admin');
  });

  it.each([
    ['//evil.example', '다른 호스트(프로토콜 상대)'],
    ['/\\evil.example', '역슬래시'],
    ['\\\\evil.example', '역슬래시 둘'],
    ['https://evil.example/feed/', '절대 URL'],
    ['javascript:alert(1)', '스킴'],
    ['feed/grid', '상대 경로'],
    ['/\t/evil.example', '탭(파서가 지움)'],
    ['/\n/evil.example', '줄바꿈'],
    [' /feed/', '앞 공백'],
    ['/other/', 'base 밖'],
    ['/feedx/', 'base 접두사만 같음'],
    ['/feed/../other/', '.. 로 벗어남'],
    ['/feed/%2e%2e/other', '%2e%2e 로 벗어남'],
    ['/feed/login', '로그인 화면(되돌이)'],
    ['/feed/login/google/callback?code=x', '콜백'],
    ['/feed/%6cogin', '인코딩한 로그인 화면'],
    ['/feed/%6Cogin/google', '인코딩한 로그인 하위'],
    ['/%66eedx/', '인코딩한 base 밖'],
    ['/feed/%E0%A4%A', '잘못된 인코딩'],
    ['/feed/a%5Cb', '인코딩한 역슬래시'],
    ['', '빈 값'],
    [null, 'null'],
    [123, '숫자'],
    [`/feed/${'a'.repeat(1100)}`, '너무 김'],
  ] as [unknown, string][])('%s 거부 (%s)', (input) => {
    expect(ok(input)).toBe('/feed/');
  });

  it('base 가 비면 루트 앱: 모든 같은 출처 경로', () => {
    expect(safeRedirect('/grid', { base: '' })).toBe('/grid');
    expect(safeRedirect('//x', { base: '' })).toBe('/');
    expect(safeRedirect('/login', { base: '' })).toBe('/');
  });

  it('인코딩한 base 안 경로는 받는다(디코딩 기준 판단, 돌려주는 값은 원래 인코딩)', () => {
    expect(ok('/%66eed/grid')).toBe('/%66eed/grid');
    expect(ok('/feed/%EA%B0%80')).toBe('/feed/%EA%B0%80');
  });

  it('decodePathname: kit 의 decode_pathname 과 같음(%25 는 남김, 실패는 null)', () => {
    expect(decodePathname('/feed/%61dmin')).toBe('/feed/admin');
    expect(decodePathname('/%73lug/admin')).toBe('/slug/admin');
    expect(decodePathname('/a%2561')).toBe('/a%2561');
    expect(decodePathname('/a%2Fb')).toBe('/a%2Fb');
    expect(decodePathname('/x/%E0%A4%A')).toBeNull();
    expect(decodePathname('/x/%')).toBeNull();
  });

  it('normalizeBase · appPath', () => {
    expect(normalizeBase('/feed/')).toBe('/feed');
    expect(normalizeBase('feed')).toBe('/feed');
    expect(normalizeBase('')).toBe('');
    expect(appPath('/feed/admin', '/feed')).toBe('/admin');
    expect(appPath('/feed', '/feed')).toBe('/');
    expect(appPath('/feed/', '/feed')).toBe('/');
    expect(appPath('/admin', '')).toBe('/admin');
  });
});
