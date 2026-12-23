import type { LocalsUser } from '@wiax/dashboard-auth';

// 로그인 기능이 hooks 에서 채우는 값 (비로그인 공개 경로에서는 없을 수 있다)
declare global {
  namespace App {
    interface Locals {
      /** 로그인한 사용자 { id, role, email, name }. 로그에는 id·role 만 남긴다 */
      user?: LocalsUser;
    }
  }
}

export {};
