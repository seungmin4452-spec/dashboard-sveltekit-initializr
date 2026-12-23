import { createClientErrorEndpoint } from '@wiax/dashboard-log/server';
import { logger } from '#lib/server/log.ts';

/**
 * 클라이언트 오류 수집: POST /api/client-errors
 * 같은 출처만, 본문 8KB·항목 20개·주소당 분당 30회 제한, 허용 필드만 길이를 잘라 client 분류로 남긴다.
 */
export const POST = createClientErrorEndpoint({ logger });
