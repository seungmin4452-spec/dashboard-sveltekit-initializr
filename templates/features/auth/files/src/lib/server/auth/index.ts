/**
 * 로그인 (서버 전용). 회사 Google Workspace 계정만, 세션은 Postgres(auth.sessions, 토큰의 sha256 해시만 저장).
 *
 *   import { auth } from '#lib/server/auth/index.ts';
 *   locals.user            // { id, role: 'user' | 'admin', email, name } — hooks(20-auth)가 요청마다 채운다
 *
 * 로그인 없이 열리는 경로: /login…, /health, /api/client-errors. /admin… 은 admin 만.
 * 환경 값: GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET · ALLOWED_DOMAIN · ADMIN_EMAILS · ORIGIN (.env.example 참고)
 * 로그에는 사용자 id·역할만 남고 이메일·토큰·코드·client secret 은 남지 않는다.
 */
import { resolve } from '$app/paths';
import { createAuth } from '@wiax/dashboard-auth';
import { postgresStore } from '@wiax/dashboard-auth/postgres';
import { database } from '#lib/server/db/index.ts';
import { sessions, users } from '#lib/server/db/schema.ts';

export const auth = createAuth({
  store: postgresStore({ db: () => database.db, users, sessions }),
  google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET },
  allowedDomains: process.env.ALLOWED_DOMAIN,
  adminEmails: process.env.ADMIN_EMAILS,
  // Google 에 보내는 리디렉트 URI = ORIGIN + 앱 경로 + /login/google/callback (ORIGIN 이 없으면 요청 주소: 로컬 개발용)
  origin: process.env.ORIGIN,
  // 앱 경로(paths.base). resolve 가 상대 경로를 줄 수 있어 요청 주소 기준으로 푼다
  basePath: (event) => new URL(resolve('/'), event.url).pathname,
  // 한 도메인에 여러 부서 앱이 있으므로 앱마다 쿠키 이름을 다르게
  cookieName: '__DASH_SLUG__-session',
  // DB 오류는 연결 정보를 가린 요약으로 로그에 남긴다
  describeError: database.describe,
});
