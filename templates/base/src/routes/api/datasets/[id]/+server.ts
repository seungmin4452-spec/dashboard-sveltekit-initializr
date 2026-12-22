import { json } from '@sveltejs/kit';
import { DatasetError } from '@wiax/dashboard-core';
import { dashboard } from '#lib/server/dashboard.ts';

/** 공통 데이터셋 API: GET /api/datasets/{id} → { meta, rows } */
export async function GET({ params }) {
  try {
    return json(await dashboard.dataset(params.id), { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof DatasetError) return json({ error: error.message }, { status: error.status });
    // 그 밖의 오류는 내용을 응답에 넣지 않고 서버 로그에만 남긴다
    console.error(`데이터셋 ${params.id} 을(를) 불러오지 못했습니다:`, error);
    return json({ error: '데이터를 불러오지 못했습니다.' }, { status: 500 });
  }
}
