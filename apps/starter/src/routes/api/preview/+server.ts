import { service } from '#lib/server/instance.ts';

/** GET /api/preview?name=&slug=&orgDb=&features=[&file=] */
export function GET({ url }) {
  return service.preview(url);
}
