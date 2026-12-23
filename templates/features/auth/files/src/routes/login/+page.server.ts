import { redirect } from '@sveltejs/kit';
import { loginErrorMessage } from '@wiax/dashboard-auth';
import { auth } from '#lib/server/auth/index.ts';

/** 로그인 화면. 돌아갈 경로는 같은 앱 안의 경로만 받는다(아니면 첫 화면) */
export function load(event) {
  const redirectTo = auth.redirectTarget(event, event.url.searchParams.get('redirectTo'));
  if (event.locals.user) redirect(302, redirectTo);
  return {
    redirectTo,
    configured: auth.configured,
    domains: auth.allowedDomains,
    error: loginErrorMessage(event.url.searchParams.get('error')),
    loggedOut: event.url.searchParams.has('loggedOut'),
  };
}
