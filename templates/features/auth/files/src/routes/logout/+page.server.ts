import { redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/auth/index.ts';
import { database } from '#lib/server/db/index.ts';

/** 내 계정 화면 (로그인한 사용자만: hooks 가 막는다) */
export function load({ locals }) {
  return { user: locals.user ?? null };
}

export const actions = {
  /** 로그아웃은 POST 만 (같은 출처 확인은 SvelteKit 기본). 세션을 지우고 쿠키를 비운 뒤 로그인 화면으로 */
  default: async (event) => {
    let to: string;
    try {
      to = await auth.logout(event);
    } catch (e) {
      console.error('[auth] 로그아웃 실패', JSON.stringify(database.describe(e)));
      return { failed: true };
    }
    redirect(303, to);
  },
};
