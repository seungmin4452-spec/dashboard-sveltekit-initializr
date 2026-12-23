/**
 * 배치 작업 예시: BigQuery → staging.sample → mart.sample (데이터셋 sample: 월별 목표 대비 실적).
 *
 *   pnpm build && pnpm batch:run bigquery-sample          (로컬, .env 사용)
 *   node build --batch bigquery-sample                   (배치 컨테이너)
 *
 * 환경 값: BIGQUERY_PROJECT_ID(비용을 낼 프로젝트) · BIGQUERY_LOCATION · BIGQUERY_SAMPLE_TABLE(project.dataset.table),
 * 인증은 GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 파일 경로). 서비스 계정에 BigQuery 작업 사용자·데이터 뷰어 권한이 필요하다.
 * 업무 작업을 더할 때는 이 파일을 복사해 jobs/<이름>.ts 로 만들고 계약·쿼리·테이블을 바꾼다.
 */
import { defineJob } from '@wiax/dashboard-batch';
import { bigquerySource, type BigQueryClientLike } from '@wiax/dashboard-batch/bigquery';
import { sample } from '#lib/contracts.ts';

/** project.dataset.table (백틱으로 감싸므로 이 형식만 허용) */
const TABLE_ID = /^[A-Za-z0-9-]{1,63}\.[A-Za-z0-9_]{1,1024}\.[A-Za-z0-9_-]{1,1024}$/;

/** 원천 쿼리. 열 이름은 계약(month, target, actual)에 맞춘다. 값은 이어 붙이지 말고 params 로 넘긴다 */
export function sampleQuery(table = process.env.BIGQUERY_SAMPLE_TABLE): string {
  const id = (table ?? '').trim();
  if (!TABLE_ID.test(id)) throw new Error('BIGQUERY_SAMPLE_TABLE 은 project.dataset.table 형식이어야 합니다.');
  return `SELECT month, target, actual FROM \`${id}\` ORDER BY month`;
}

/** 원천 (시험에서는 client 를 가짜로 넘긴다) */
export function sampleSource(client?: BigQueryClientLike) {
  return bigquerySource({
    query: sampleQuery(),
    projectId: process.env.BIGQUERY_PROJECT_ID,
    location: process.env.BIGQUERY_LOCATION || undefined,
    client,
  });
}

export default defineJob({
  name: 'bigquery-sample',
  source: () => sampleSource(),
  // 화면과 같은 계약: 숫자 문자열은 숫자로, 빈 값은 null, 기준월이 비면 위반
  contract: sample,
  staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
  mart: { table: 'mart.sample' },
  // 한 행이라도 위반이면 적재하지 않는다(기본). 일부를 빼고 넣으려면: { policy: 'skip', maxRatio: 0.01 }
  invalid: { policy: 'fail' },
});
