import { error } from '@sveltejs/kit';
import { starterAuth } from '#lib/server/instance.ts';

/** 로그인 시작: state·nonce·PKCE 를 서명한 임시 쿠키(10분)에 두고 Google 로 보낸다(302). 설정이 없으면 /login?error=config */
export function GET(event) {
  if (!starterAuth.auth) error(404, 'Not Found');
  return starterAuth.auth.startLogin(event);
}
