import type { Handle } from '@sveltejs/kit/hooks';

/**
 * 로그인 연결 지점. 회사 도메인 Google 로그인은 3단계 `@wiax/dashboard-auth`가 준비되면 여기서 연결한다.
 *
 * - `STARTER_AUTH=google`일 때만 켠다. 그 밖의 값(없음, `off` 등)은 꺼짐.
 * - 2단계에서는 켜도 아직 연결되지 않았으므로 모든 요청을 503으로 막는다(실수로 열린 채 배포되지 않게).
 * - `/health`는 hooks.server.ts에서 이 훅보다 먼저 통과시킨다.
 */
export type AuthMode = 'google' | 'off';

export function authMode(env: Record<string, string | undefined> = process.env): AuthMode {
  return env.STARTER_AUTH?.trim() === 'google' ? 'google' : 'off';
}

export function createAuthHandle(mode: AuthMode): Handle {
  if (mode === 'off') return ({ event, resolve }) => resolve(event);
  return () =>
    new Response('로그인이 아직 연결되지 않았습니다.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
}
