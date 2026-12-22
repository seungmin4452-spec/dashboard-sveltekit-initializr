import { json } from '@sveltejs/kit';
import { sourceKind } from '#lib/server/dashboard.ts';

export function GET() {
  return json({ status: 'ok', source: sourceKind });
}
