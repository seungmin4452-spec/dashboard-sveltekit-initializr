import { json } from '@sveltejs/kit';
import { dashboard } from '#lib/server/dashboard.ts';

/** 데이터셋 목록: GET /api/datasets */
export function GET() {
  return json({ dashboard: dashboard.config.name, datasets: dashboard.catalog() });
}
