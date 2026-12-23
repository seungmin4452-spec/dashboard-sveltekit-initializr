import type { Handle } from '@sveltejs/kit/hooks';

/** 모든 응답(/health, 로그인 리디렉트·401·503 포함)에 붙이는 보안 헤더 */
export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
};

export function withSecurityHeaders(response: Response): Response {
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

/**
 * 서버 훅 조립: 보안 헤더가 가장 바깥, 그 안에 로그인 훅.
 * `/health`는 로그인 훅을 거치지 않는다(로그인 설정이 깨져도 상태 확인은 열림).
 */
export function composeHandle(auth: Handle): Handle {
  return async ({ event, resolve }) => {
    if (event.route.id === '/health') return withSecurityHeaders(await resolve(event));
    return withSecurityHeaders(await auth({ event, resolve }));
  };
}
