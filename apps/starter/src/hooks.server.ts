import type { Handle } from '@sveltejs/kit/hooks';
import { authMode, createAuthHandle } from '#lib/server/auth.ts';

/** 로그인 훅(기본 꺼짐, STARTER_AUTH=google 일 때만). 3단계 auth 완료 후 실제 로그인을 연결한다. */
const auth = createAuthHandle(authMode());

/** 모든 응답(/health 포함)에 붙이는 보안 헤더 */
const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
};

function withSecurityHeaders(response: Response): Response {
  try {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
    return response;
  } catch {
    // 불변 헤더(fetch 결과 그대로 등)면 복사본에 붙인다
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}

export const handle: Handle = async ({ event, resolve }) => {
  // /health 는 로그인과 상관없이 항상 열린다.
  if (event.route.id === '/health') return withSecurityHeaders(await resolve(event));
  return withSecurityHeaders(await auth({ event, resolve }));
};
