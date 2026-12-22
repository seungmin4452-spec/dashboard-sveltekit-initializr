import { json } from '@sveltejs/kit';
import { DatasetError } from '@wiax/dashboard-core';
import { dashboard } from '#lib/server/dashboard.ts';

/** 공통 데이터셋 API: GET /api/datasets/{id} → { meta, rows } */
export async function GET({ params }) {
  try {
    return json(await dashboard.dataset(params.id), { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof DatasetError) return json({ error: error.message }, { status: error.status });
    throw error;
  }
}
