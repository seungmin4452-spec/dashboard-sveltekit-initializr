import { defaultFeatures } from '@wiax/starter-core/pure';
import { QUERY_KEYS, readQuery, toRequest } from '#lib/query.ts';
import { getMetadata, service } from '#lib/server/instance.ts';

/** 첫 화면: 메타데이터, 기본 기능, 링크의 선택값과 (선택값이 있으면) 미리보기 */
export async function load({ url }) {
  const meta = await getMetadata();
  const defaults = defaultFeatures(meta);
  const read = readQuery(url.searchParams);
  const initial = read.ok
    ? toRequest(read.query, defaults)
    : { name: '', slug: '', orgDb: '', features: [...defaults] };
  const fromLink = read.ok && QUERY_KEYS.some((k) => url.searchParams.has(k));
  const preview = fromLink ? await service.previewOf(initial, meta) : null;
  return { meta, defaults, initial, fromLink, preview };
}
