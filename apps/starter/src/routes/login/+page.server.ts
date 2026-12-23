import { error, redirect } from '@sveltejs/kit';
import { loginErrorMessage } from '@wiax/dashboard-auth';
import { starterAuth } from '#lib/server/instance.ts';

/** 로그인 화면 (STARTER_AUTH=google 일 때만). 돌아갈 경로는 같은 앱 안의 경로만 받는다(아니면 첫 화면) */
export function load(event) {
  const auth = starterAuth.auth;
  if (!auth) error(404, 'Not Found');
  const redirectTo = auth.redirectTarget(event, event.url.searchParams.get('redirectTo'));
  if (event.locals.user) redirect(302, redirectTo);
  return {
    redirectTo,
    configured: starterAuth.ready,
    domains: starterAuth.ready ? auth.allowedDomains : [],
    // ?error= 는 정해진 코드만 고정 문구로 바꾼다(그 밖의 값은 보여 주지 않는다)
    error: loginErrorMessage(event.url.searchParams.get('error')),
    loggedOut: event.url.searchParams.has('loggedOut'),
  };
}
