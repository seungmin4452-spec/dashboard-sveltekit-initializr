import { error } from '@sveltejs/kit';
import { starterAuth } from '#lib/server/instance.ts';

/**
 * Google 이 돌려보내는 주소 (Google 콘솔의 "승인된 리디렉션 URI": <ORIGIN>/starter/login/google/callback).
 * state·PKCE·ID 토큰(서명·iss·aud·exp·nonce)·email_verified·회사 도메인을 확인하고 새 세션(메모리)을 만든다.
 */
export function GET(event) {
  if (!starterAuth.auth) error(404, 'Not Found');
  return starterAuth.auth.callback(event);
}
