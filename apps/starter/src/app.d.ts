// See https://svelte.dev/docs/kit/types#app.d.ts
import type { LocalsUser } from '@wiax/dashboard-auth';

declare global {
  namespace App {
    interface Locals {
      /** 로그인한 사용자 { id, role, email, name } (STARTER_AUTH=google 일 때 hooks 가 채운다). 이메일은 화면에만, 로그에는 넣지 않는다 */
      user?: LocalsUser;
    }
  }
}
export {};
