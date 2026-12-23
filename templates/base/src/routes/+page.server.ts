import { error } from '@sveltejs/kit';
import { DatasetError } from '@wiax/dashboard-core';
import type { SampleRow } from '#lib/contracts.ts';
import { dashboard } from '#lib/server/dashboard.ts';

/** 화면에 필요한 데이터셋을 서버에서 계약 검증 후 내려보낸다 */
export async function load({ locals }) {
  try {
    const { meta, rows } = await dashboard.dataset('sample');
    return { rows: rows as SampleRow[], origin: meta.origin, updated: meta.updated };
  } catch (cause) {
    if (cause instanceof DatasetError) {
      // 응답에는 메시지만 보이고, 원인(cause)은 로그 기능이 켜져 있을 때 서버 로그에만 남긴다
      locals.datasetError = cause;
      error(cause.status, cause.message);
    }
    // 그 밖의 오류는 내용을 화면에 보이지 않고 서버 로그에만 남긴다
    console.error('sample 데이터셋을 불러오지 못했습니다:', cause);
    error(503, '데이터를 불러오지 못했습니다.');
  }
}
