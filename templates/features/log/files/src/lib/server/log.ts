import { createLogger } from '@wiax/dashboard-log/server';

/**
 * 앱 로거 (팀 로그 표준). 서버 코드에서는 이 로거만 쓴다.
 *
 *   import { logger } from '#lib/server/log.ts';
 *   logger.warn('data', '빈 결과', { dataset: 'sample' });
 *   logger.exception('job', '동기화 실패', error);
 *
 * 분류: action(사용자 행동) api(요청 실패) client(프론트 오류) server(백엔드 예외) data(데이터 이상) job(배치)
 * 파일: LOG_DIR(기본 logs/)에 app-YYYY-MM-DD.log, 14일 보관. error 이상은 CHAT_WEBHOOK_URL 로 알림(같은 오류 10분에 1번).
 * 입력 값·요청 본문·쿠키·토큰은 넣지 않는다. 버튼 이름·화면 경로·상태 코드만.
 */
export const logger = createLogger({ service: process.env.APP_SERVICE || '__DASH_SLUG__-dashboard' });
