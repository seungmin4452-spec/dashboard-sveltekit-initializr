import { json } from '@sveltejs/kit';
import { DatasetError } from '@wiax/dashboard-core';
import { dashboard } from '#lib/server/dashboard.ts';

/** 공통 데이터셋 API: GET /api/datasets/{id} → { meta, rows } */
export async function GET({ params, locals }) {
  try {
    return json(await dashboard.dataset(params.id), { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof DatasetError) {
      // 응답에는 메시지만 보이고, 원인(cause)은 로그 기능이 켜져 있을 때 서버 로그에만 남긴다
      locals.datasetError = error;
      return json({ error: error.message }, { status: error.status });
    }
    // 그 밖의 오류는 내용을 응답에 넣지 않고 서버 로그에만 남긴다
    // id 는 요청에서 온 값이라 JSON.stringify 로 감싸 줄바꿈 등으로 로그 줄을 위조하지 못하게 한다
    console.error(`데이터셋 ${JSON.stringify(params.id)} 을(를) 불러오지 못했습니다:`, error);
    return json({ error: '데이터를 불러오지 못했습니다.' }, { status: 500 });
  }
}
