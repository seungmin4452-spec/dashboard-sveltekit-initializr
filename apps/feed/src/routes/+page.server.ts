import { error } from '@sveltejs/kit';
import { DatasetError } from '@wiax/dashboard-core';
import { FIRST_TABLES, emptySnapshot } from '#lib/tables.ts';
import { dashboard } from '#lib/server/dashboard.ts';

/**
 * 첫 화면(D등급 현황)에 필요한 데이터셋만 서버에서 계약 검증 후 내려보낸다.
 * 나머지 데이터셋은 메뉴·팝업을 열 때 화면이 /api/datasets/{id} 로 받는다 (Dash.ready).
 */
export async function load() {
  try {
    const sets = await Promise.all(FIRST_TABLES.map((id) => dashboard.dataset(id)));
    const snapshot = emptySnapshot();
    FIRST_TABLES.forEach((id, i) => Object.assign(snapshot, { [id]: sets[i].rows }));
    const { origin, updated } = sets[FIRST_TABLES.indexOf('cust')].meta;
    return { snapshot, origin, updated };
  } catch (cause) {
    error(cause instanceof DatasetError ? cause.status : 503, cause instanceof Error ? cause.message : '데이터를 불러오지 못했습니다.');
  }
}
