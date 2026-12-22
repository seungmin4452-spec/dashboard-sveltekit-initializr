/**
 * 대시보드 설정 (Spring 의 application.yml 에 해당).
 * 데이터셋 ID → 원천 + 계약. 원천은 환경 변수(.env 또는 실행 환경)로 바꾸며 화면 코드는 바뀌지 않는다.
 *   DASHBOARD_SOURCE=fixture   가상 데이터 (기본값)
 *   DASHBOARD_SOURCE=snapshot  배치가 만든 JSON 파일 (SNAPSHOT_PATH, 기본 data/snapshot.json)
 */
import { resolve } from 'node:path';
import { defineDashboard, fixture, jsonSnapshot, type DatasetDef, type Source } from '@wiax/dashboard-core';
import { schemas } from '#lib/contracts.ts';
import { generateFixture } from './fixture.ts';

const env = process.env;
const source: Source =
  env.DASHBOARD_SOURCE === 'snapshot'
    ? jsonSnapshot(resolve(env.SNAPSHOT_PATH || 'data/snapshot.json'))
    : fixture(() => generateFixture(), 'fixture · 가상 데이터');

const descriptions: Record<keyof typeof schemas, string> = {
  sample: '월별 목표 대비 실적 (예시)',
};

/** 서버 메모리 캐시(초). 원천을 매 요청마다 읽지 않게 한다 */
const cacheSeconds = 60;

export const dashboard = defineDashboard({
  name: '__DASH_NAME__',
  datasets: Object.fromEntries(
    (Object.keys(schemas) as (keyof typeof schemas)[]).map((id): [string, DatasetDef] => [
      id,
      { source, schema: schemas[id], description: descriptions[id], cacheSeconds },
    ]),
  ),
});

export const sourceKind = source.kind;
