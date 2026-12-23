import { describe, expect, it } from 'vitest';
import { formatValue, kv, quote, redact, stamp, truncate } from '../src/format.ts';

const LS = String.fromCharCode(0x2028);
const RLO = String.fromCharCode(0x202e);

describe('kv · 줄 위조 방지', () => {
  it('단순 값은 그대로, 공백·따옴표·빈 값은 JSON 문자열', () => {
    expect(kv('요청 실패', { status: 500, route: '/api/datasets/[id]', path: '/a b', empty: '', q: 'say "hi"' })).toBe(
      '요청 실패 status=500 route=/api/datasets/[id] path="/a b" empty="" q="say \\"hi\\""',
    );
  });

  it('null·undefined 값은 뺀다', () => {
    expect(kv('m', { a: null, b: undefined, c: 0, d: false })).toBe('m c=0 d=false');
  });

  it('요청 값의 줄바꿈·제어 문자는 이스케이프되어 한 줄로 남는다', () => {
    const forged = 'x\n2026-12-21 10:00:00 ERROR server 가짜 줄\r';
    const line = kv('요청 실패', { id: forged });
    expect(line).not.toMatch(/[\r\n]/);
    expect(line).toBe('요청 실패 id="x\\n2026-12-21 10:00:00 ERROR server 가짜 줄\\r"');
    // 값을 JSON 으로 되돌리면 원래 문자열
    expect(JSON.parse(line.slice('요청 실패 id='.length))).toBe(forged);
  });

  it('U+2028·양방향 제어 문자·C1 도 이스케이프한다', () => {
    const v = `a${LS}b${RLO}c${String.fromCharCode(0x85)}d`;
    const out = formatValue(v);
    expect(out).toBe('"a\\u2028b\\u202ec\\u0085d"');
    expect(kv(`메시지${LS}둘째 줄`)).toBe('메시지\\u2028둘째 줄');
  });

  it('`=` 이 든 값은 따옴표로 감싸 키 위조를 막는다', () => {
    expect(kv('', { id: 'a status=200' })).toBe('id="a status=200"');
    expect(kv('', { id: 'a=b' })).toBe('id="a=b"');
  });

  it('잘못된 키 이름은 _ 로', () => {
    expect(kv('', { 'bad key\n': 1 })).toBe('_=1');
  });

  it('긴 값은 잘라 낸다(대리 쌍을 쪼개지 않음)', () => {
    expect(formatValue('a'.repeat(400))).toBe(`${'a'.repeat(300)}…`);
    expect(truncate('ab😀', 3)).toBe('ab…');
  });

  it('객체·오류 값', () => {
    expect(formatValue({ a: 1 })).toBe('"{\\"a\\":1}"');
    expect(formatValue(new TypeError('x'))).toBe('"TypeError: x"');
  });

  it('quote 는 언제나 JSON 으로 되돌릴 수 있다', () => {
    const s = 'a"b\\c\n\t' + LS;
    expect(JSON.parse(quote(s))).toBe(s);
  });

  it('stamp: 로컬 시각', () => {
    expect(stamp(new Date(2026, 11, 3, 4, 5, 6))).toBe('2026-12-03 04:05:06');
  });
});

describe('redact', () => {
  it('비밀처럼 보이는 키=값과 URL 자격 증명, Bearer, 쿼리 토큰을 가린다', () => {
    expect(redact('token=abc123 password="a b" cookie=sid')).toBe('token=*** password=*** cookie=***');
    expect(redact('postgres://user:pw@db:5432/x')).toBe('postgres://***@db:5432/x');
    expect(redact('Authorization: Bearer abcdefghijkl')).toBe('Authorization: *** ***');
    expect(redact('url=/cb?code=xyz&state=1')).toBe('url=/cb?code=***&state=***');
  });

  it('Chat 웹훅 주소와 지정한 비밀 문자열을 가린다', () => {
    const hook = 'https://chat.googleapis.com/v1/spaces/FAKE/messages?key=fake-key&token=fake-token';
    expect(redact(`보냄 ${hook} 끝`)).toBe('보냄 [chat-webhook] 끝');
    expect(redact('x https://hooks.example.test/abc/def y', ['https://hooks.example.test/abc/def'])).toBe('x [hidden] y');
  });
});
