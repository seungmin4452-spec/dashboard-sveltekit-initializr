/**
 * 사료영업본부 대시보드 설정 (Spring 의 application.yml 에 해당).
 * 데이터셋 ID → 원천 + 계약. 원천은 환경 변수로 바꾸며 화면 코드는 바뀌지 않는다.
 *   DASHBOARD_SOURCE=fixture   가상 데이터 (기본값)
 *   DASHBOARD_SOURCE=snapshot  배치가 만든 JSON (app/bq_sync.py → data/output/bigquery.json)
 */
import { resolve } from 'node:path';
import { defineDashboard, fixture, jsonSnapshot, type DatasetDef, type Source } from '@wiax/dashboard-core';
import { schemas } from '#lib/contracts.ts';
import { generateFixture } from './fixture.ts';

const env = process.env;
const source: Source =
  env.DASHBOARD_SOURCE === 'snapshot'
    ? jsonSnapshot(resolve(env.SNAPSHOT_PATH || 'data/bigquery.json'))
    : fixture(() => generateFixture(), 'fixture · 가상 데이터');

const descriptions: Record<keyof typeof schemas, string> = {
  meta: '기준월·등급 기준 등 배치 메타 정보',
  cust: '거래처별 마감월 실적과 등급',
  cust_prev: '전월 마감 거래처',
  mgr: '지역부장 × 주 매출·활동',
  newacc: '지역부장별 신규 영입',
  det_status: '거래처 개선 활동 진행 상태',
  det_plan: '거래처 개선 계획',
  hist: '거래처 월별 실적 이력',
};

export const dashboard = defineDashboard({
  name: '사료영업본부',
  datasets: Object.fromEntries(
    (Object.keys(schemas) as (keyof typeof schemas)[]).map((id): [string, DatasetDef] => [
      id,
      { source, schema: schemas[id], description: descriptions[id], cacheSeconds: 60 },
    ]),
  ),
});

export const sourceKind = source.kind;
