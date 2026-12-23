/**
 * @wiax/dashboard-auth (서버 전용: 화면 코드에서 가져오지 않는다)
 *
 *   import { createAuth, memoryStore } from '@wiax/dashboard-auth';
 *   import { postgresStore } from '@wiax/dashboard-auth/postgres';   // Drizzle + auth.users·auth.sessions
 *
 *   export const auth = createAuth({
 *     store: postgresStore({ db: () => database.db, users, sessions }),   // 또는 memoryStore()
 *     google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET },
 *     allowedDomains: process.env.ALLOWED_DOMAIN,
 *     adminEmails: process.env.ADMIN_EMAILS,
 *     origin: process.env.ORIGIN,
 *     basePath: '/slug',
 *   });
 *   // hooks: export const handle = auth.handle;   (locals.user = { id, role, email, name })
 *   // GET /login/google → auth.startLogin(event), GET /login/google/callback → auth.callback(event)
 *   // POST 로그아웃 action → redirect(303, await auth.logout(event))
 */
export { createAuth, toLocalsUser } from './auth.ts';
export type { Auth, AuthEvent, AuthOptions, AuthPaths, ChangeRoleResult, SessionPolicy } from './auth.ts';
export { emailDomain, parseAdminEmails, parseAllowedDomains, parseOrigin } from './config.ts';
export { pkceChallenge, randomToken, sha256Hex } from './crypto.ts';
export { createGoogleClient, GOOGLE_ENDPOINTS, GoogleAuthError, profileFromClaims } from './google.ts';
export type { AuthorizationParams, GoogleClient, GoogleConfig, GoogleEndpoints } from './google.ts';
export { appPath, decodePathname, normalizeBase, safeRedirect, withinBase } from './redirect.ts';
export type { SafeRedirectOptions } from './redirect.ts';
export { memoryStore } from './store.ts';
export type { AuthStore, RoleChange, UpsertUserInput, UpsertUserResult } from './store.ts';
export { consoleLogger, isRole, LOGIN_ERROR_MESSAGES, LOGIN_ERRORS, loginErrorMessage, ROLES } from './types.ts';
export type { AuthLogger, AuthUser, LocalsUser, LoginError, Role, SessionRecord, VerifiedProfile } from './types.ts';
