import { error } from '@sveltejs/kit';
import { fail, message, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import {
  canEdit,
  CONFLICT_MESSAGE,
  currentMonth,
  FORBIDDEN_MESSAGE,
  pickMonth,
  SAVE_FAILED_MESSAGE,
  targetSchema,
} from '#lib/crud/targets.ts';
import { getTarget, listTargets, saveTarget } from '#lib/server/crud/targets.ts';
import { dashboard } from '#lib/server/dashboard.ts';
import { database } from '#lib/server/db/index.ts';

/**
 * 월별 목표 입력 예시. 로그인은 auth hooks 가 이미 요구한다(비로그인은 /login 으로).
 * 보기는 로그인한 모든 사용자, 저장은 canEdit(기본 관리자만, #lib/crud/targets.ts 의 EDIT_ROLES).
 */
const schema = zod4(targetSchema);
const FORM_ID = 'kpi-target';

export async function load({ locals, url }) {
  const month = pickMonth(url.searchParams.get('month'), currentMonth());
  try {
    const [rows, current] = await Promise.all([listTargets(), getTarget(month)]);
    const form = await superValidate(
      { month, target: current?.target ?? 0, note: current?.note ?? '', version: current?.version ?? 0 },
      schema,
      { id: FORM_ID, errors: false },
    );
    return { rows, form, exists: current !== undefined, canEdit: canEdit(locals.user) };
  } catch (e) {
    console.error('[crud] 목표 조회 실패', JSON.stringify(database.describe(e)));
    error(503, '목표를 불러오지 못했습니다.');
  }
}

export const actions = {
  default: async ({ request, locals }) => {
    const form = await superValidate(request, schema, { id: FORM_ID });
    const user = locals.user;
    // 화면도 폼을 숨기지만 서버에서 다시 확인한다
    if (!canEdit(user)) return message(form, { type: 'error', text: FORBIDDEN_MESSAGE }, { status: 403 });
    if (!form.valid) return fail(400, { form });

    try {
      const result = await saveTarget(form.data, user.id);
      if (!result.ok) return message(form, { type: 'error', text: CONFLICT_MESSAGE }, { status: 409 });

      // 홈 화면의 목표·실적은 데이터셋 sample 이 서버 캐시(60초)에 들고 있다. 목표가 바뀌었으니 그 캐시를 비워
      // 다음 요청이 원천을 다시 읽게 한다. (예시 원천 fixture 는 kpi_targets 를 읽지 않으므로 지금은 다시 읽기만 한다.
      // mart 원천이 목표를 app.kpi_targets 에서 가져오게 바꾸면 저장 즉시 홈 화면에 반영된다.)
      dashboard.invalidate('sample');

      // 다음 저장이 새 버전으로 확인되도록 폼 값을 저장된 행으로 맞춘다
      form.data.version = result.saved.version;
      form.data.note = result.saved.note ?? '';
      return message(form, {
        type: 'success',
        text: `${result.saved.month} 목표를 ${result.created ? '만들었습니다' : '저장했습니다'}.`,
      });
    } catch (e) {
      // Drizzle 오류 메시지에는 매개변수 값이 들어가므로 원래 오류 대신 가린 요약만 남긴다
      console.error('[crud] 목표 저장 실패', JSON.stringify(database.describe(e)));
      return message(form, { type: 'error', text: SAVE_FAILED_MESSAGE }, { status: 503 });
    }
  },
};
