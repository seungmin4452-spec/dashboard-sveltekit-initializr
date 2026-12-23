import { resolve } from '$app/paths';
import { createClientLogger } from '@wiax/dashboard-log/client';

/** 화면 오류(이동 중 오류, window 오류, 처리되지 않은 Promise)를 서버 수집 라우트로 보낸다 */
const client = createClientLogger({ endpoint: resolve('/api/client-errors') });

export const handleError = client.handleError;
