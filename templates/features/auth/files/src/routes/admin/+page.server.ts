import { error, fail } from '@sveltejs/kit';
import { recordAudit } from '@wiax/dashboard-db';
import { auth } from '#lib/server/auth/index.ts';
import { database } from '#lib/server/db/index.ts';

/** 관리 화면은 admin 만 (hooks 도 막지만 라우트에서 한 번 더 확인한다) */
function requireAdmin(locals: App.Locals) {
  if (locals.user?.role !== 'admin') error(403, '관리자만 볼 수 있는 화면입니다.');
  return locals.user;
}

const REFUSED = {
  forbidden: '관리자만 역할을 바꿀 수 있습니다.',
  invalid: '역할 값이 올바르지 않습니다.',
  self: '자기 자신의 관리자 역할은 내릴 수 없습니다. 다른 관리자에게 요청하세요.',
  'not-found': '사용자를 찾지 못했습니다.',
} as const;

export async function load({ locals }) {
  const me = requireAdmin(locals);
  try {
    const users = await auth.listUsers();
    return {
      me: me.id,
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      })),
    };
  } catch (e) {
    console.error('[auth] 사용자 목록 조회 실패', JSON.stringify(database.describe(e)));
    error(503, '사용자 목록을 불러오지 못했습니다.');
  }
}

export const actions = {
  /** 역할 변경: 같은 트랜잭션에서 audit.events 에 전후 역할을 남긴다 (이메일은 남기지 않는다) */
  role: async ({ request, locals }) => {
    const actor = requireAdmin(locals);
    const form = await request.formData();
    const userId = String(form.get('userId') ?? '');
    try {
      const result = await auth.changeRole({
        actor,
        userId,
        role: form.get('role'),
        inTransaction: (tx, change) =>
          recordAudit(tx, {
            actorId: actor.id,
            action: 'role.change',
            entity: 'auth.users',
            entityId: change.after.id,
            before: { role: change.before.role },
            after: { role: change.after.role },
          }),
      });
      if (!result.ok) return fail(result.reason === 'forbidden' ? 403 : 400, { ok: false, message: REFUSED[result.reason] });
      return { ok: true, message: '역할을 바꿨습니다.' };
    } catch (e) {
      console.error('[auth] 역할 변경 실패', JSON.stringify(database.describe(e)));
      return fail(503, { ok: false, message: '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.' });
    }
  },
};
