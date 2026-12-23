import { createHandle, createHandleError } from '@wiax/dashboard-log/server';
import { logger } from '#lib/server/log.ts';

/** 5xx 응답을 api 분류로 남긴다 (정상 요청은 남기지 않는다) */
export const handle = createHandle({ logger });

/** 처리되지 않은 예외를 server 분류로 남긴다. DatasetError 의 cause(서버 경로 등)는 로그에만 남는다 */
export const handleError = createHandleError({ logger });

/** 서버 시작 한 줄 (로그 폴더를 쓸 수 있는지도 여기서 드러난다) */
export function init() {
  logger.info('server', '서버 시작', { node: process.version });
}
