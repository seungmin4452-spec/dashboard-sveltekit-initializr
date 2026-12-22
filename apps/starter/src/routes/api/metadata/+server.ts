import { service } from '#lib/server/instance.ts';

/** GET /api/metadata → StarterMetadata (레지스트리 조회 반영 후) */
export function GET() {
  return service.metadata();
}
