import { service } from '#lib/server/instance.ts';

/** GET /api/starter.zip?name=&slug=&orgDb=&features= → <slug>-dashboard.zip */
export function GET({ url }) {
  return service.zip(url);
}
