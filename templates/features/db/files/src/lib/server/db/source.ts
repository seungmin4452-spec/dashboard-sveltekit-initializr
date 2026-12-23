/**
 * Postgres 원천 (mart 테이블 → 데이터셋). 데이터셋 계약(src/lib/contracts.ts)으로 검증된 뒤 화면에 간다.
 *
 * 쓰려면 src/lib/server/dashboard.ts 의 source 선택에 한 줄을 더한다:
 *
 *   import { martSource } from '#lib/server/db/source.ts';
 *   const source: Source =
 *     env.DASHBOARD_SOURCE === 'postgres' ? martSource
 *     : env.DASHBOARD_SOURCE === 'snapshot' ? jsonSnapshot(…)
 *     : fixture(…);
 *
 * 연결 실패는 503, 조회 실패는 502 의 일반 문구로 응답하고, 원인(연결 정보를 가린 요약)은 cause 로 서버 로그에만 남는다.
 */
import { DatasetError } from '@wiax/dashboard-core';
import { postgresSource } from '@wiax/dashboard-db';
import { asc } from 'drizzle-orm';
import { database } from './index.ts';
import { martSample } from './schema.ts';

export const martSource = postgresSource({
  database,
  DatasetError,
  origin: 'postgres · mart',
  tables: {
    sample: (db) =>
      db
        .select({ month: martSample.month, target: martSample.target, actual: martSample.actual })
        .from(martSample)
        .orderBy(asc(martSample.month)),
  },
});
