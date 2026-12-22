/**
 * 화면 쪽 데이터 클라이언트. 화면은 원천(시트·BigQuery·DB)을 모르고 데이터셋 ID 로만 요청한다.
 *   const sets = await getDatasets(fetch, ['cust', 'hist']);
 */
import type { DatasetResponse } from './contract.ts';

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export async function getDataset<T = unknown>(fetch: Fetch, id: string, base = ''): Promise<DatasetResponse<T>> {
  const response = await fetch(`${base}/api/datasets/${encodeURIComponent(id)}`, { cache: 'no-store' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `${id}: HTTP ${response.status}`);
  return body as DatasetResponse<T>;
}

export async function getDatasets<K extends string>(
  fetch: Fetch,
  ids: readonly K[],
  base = '',
): Promise<Record<K, DatasetResponse>> {
  const entries = await Promise.all(ids.map(async (id) => [id, await getDataset(fetch, id, base)] as const));
  return Object.fromEntries(entries) as Record<K, DatasetResponse>;
}
