import { auth } from '#lib/server/auth/index.ts';

/**
 * Google 이 돌려보내는 주소 (Google 콘솔의 "승인된 리디렉션 URI" 에 등록).
 * state·PKCE·ID 토큰(서명·iss·aud·exp·nonce)·email_verified·회사 도메인을 확인하고 새 세션을 만든다.
 */
export function GET(event) {
  return auth.callback(event);
}
