/**
 * 환경 값 해석. 값이 비었거나 잘못되면 로그인을 막는 쪽(fail closed)으로 처리한다.
 */

const DOMAIN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * ALLOWED_DOMAIN: 쉼표로 여러 도메인(예: `example.com,example.co.kr`). 소문자로, 잘못된 값은 버린다.
 * 비면 아무도 로그인할 수 없다.
 */
export function parseAllowedDomains(value: string | undefined | null): string[] {
  const out: string[] = [];
  for (const raw of (value ?? '').split(',')) {
    const d = raw.trim().toLowerCase().replace(/^@/, '');
    if (d && DOMAIN.test(d) && !out.includes(d)) out.push(d);
  }
  return out;
}

/** ADMIN_EMAILS: 쉼표 구분, 대소문자 무시(소문자로 비교). 잘못된 값은 버린다 */
export function parseAdminEmails(value: string | undefined | null): string[] {
  const out: string[] = [];
  for (const raw of (value ?? '').split(',')) {
    const e = raw.trim().toLowerCase();
    if (e && /^[^\s@,]+@[^\s@,]+$/.test(e) && !out.includes(e)) out.push(e);
  }
  return out;
}

/** 이메일의 도메인 부분 (소문자). 형식이 이상하면 null */
export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1 || email.indexOf('@') !== at) return null;
  return email.slice(at + 1).toLowerCase();
}

/**
 * ORIGIN(adapter-node 의 외부 주소) 해석: `https://host[:port]` 꼴의 출처만. 경로·쿼리가 있거나 잘못되면 null.
 */
export function parseOrigin(value: string | undefined | null): string | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) return null;
    return url.origin;
  } catch {
    return null;
  }
}
