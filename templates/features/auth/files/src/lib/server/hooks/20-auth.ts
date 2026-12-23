import { auth } from '#lib/server/auth/index.ts';

/**
 * 세션 쿠키 확인 → locals.user. 로그인하지 않은 요청은 화면이면 /login 으로, API(/api…)면 401 JSON.
 * /admin… 은 admin 역할만(그 밖은 403). 공개 경로: /login…, /health, /api/client-errors.
 */
export const handle = auth.handle;
