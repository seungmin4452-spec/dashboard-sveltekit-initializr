import { auth } from '#lib/server/auth/index.ts';

/** 로그인 시작: state·nonce·PKCE 를 서명한 임시 쿠키(10분)에 두고 Google 로 보낸다 */
export function GET(event) {
  return auth.startLogin(event);
}
