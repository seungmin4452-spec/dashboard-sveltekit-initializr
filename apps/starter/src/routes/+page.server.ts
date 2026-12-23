import { error, fail, redirect } from '@sveltejs/kit';
import { defaultFeatures } from '@wiax/starter-core/pure';
import { QUERY_KEYS, readQuery, toRequest } from '#lib/query.ts';
import { getMetadata, service, starterAuth } from '#lib/server/instance.ts';

/** 첫 화면: 메타데이터, 기본 기능, 링크의 선택값과 (선택값이 있으면) 미리보기, 로그인 사용자(화면 표시용) */
export async function load({ url, locals }) {
  const meta = await getMetadata();
  const defaults = defaultFeatures(meta);
  const read = readQuery(url.searchParams);
  const initial = read.ok
    ? toRequest(read.query, defaults)
    : { name: '', slug: '', orgDb: '', features: [...defaults] };
  const fromLink = read.ok && QUERY_KEYS.some((k) => url.searchParams.has(k));
  const preview = fromLink ? await service.previewOf(initial, meta) : null;
  // 이메일·이름은 화면에만 보낸다(로그에는 넣지 않는다)
  const user = locals.user ? { email: locals.user.email, name: locals.user.name } : null;
  return { meta, defaults, initial, fromLink, preview, user };
}

export const actions = {
  /** 로그아웃 (POST 만, 같은 출처 확인은 SvelteKit 기본). 세션을 지우고 쿠키를 비운 뒤 로그인 화면으로 */
  logout: async (event) => {
    const auth = starterAuth.auth;
    if (!auth) error(404, 'Not Found');
    let to: string;
    try {
      to = await auth.logout(event);
    } catch {
      // 원인은 auth 패키지가 로그에 남긴다(id·역할·오류 이름만)
      return fail(500, { logoutFailed: true });
    }
    redirect(303, to);
  },
};
