/**
 * 배치 작업 예시: Google Sheets → staging.sample → mart.sample (데이터셋 sample: 월별 목표 대비 실적).
 *
 *   pnpm build && pnpm batch:run sheets-sample            (로컬, .env 사용)
 *   node build --batch sheets-sample                     (배치 컨테이너)
 *
 * 환경 값: SHEETS_SAMPLE_SPREADSHEET_ID · SHEETS_SAMPLE_RANGE(예: 실적!A1:C, 첫 행은 머리글),
 * 인증은 GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 파일 경로). 시트를 서비스 계정 이메일에 "뷰어"로 공유한다.
 * 업무 작업을 더할 때는 이 파일을 복사해 jobs/<이름>.ts 로 만들고 계약·머리글·테이블을 바꾼다.
 */
import { defineJob } from '@wiax/dashboard-batch';
import { sheetsSource, type SheetsClientLike } from '@wiax/dashboard-batch/sheets';
import { sample } from '#lib/contracts.ts';

/** 시트 머리글 → 계약 키. 여기 없는 열은 버린다 */
export const SAMPLE_COLUMNS = { 기준월: 'month', 목표: 'target', 실적: 'actual' } as const;

/** 원천 (시험에서는 client 를 가짜로 넘긴다) */
export function sampleSource(client?: SheetsClientLike) {
  return sheetsSource({
    spreadsheetId: process.env.SHEETS_SAMPLE_SPREADSHEET_ID,
    range: process.env.SHEETS_SAMPLE_RANGE,
    columns: SAMPLE_COLUMNS,
    client,
  });
}

export default defineJob({
  name: 'sheets-sample',
  source: () => sampleSource(),
  // 화면과 같은 계약: 숫자 문자열은 숫자로, 빈 칸은 null, 기준월이 비면 위반
  contract: sample,
  staging: { table: 'staging.sample', columns: ['month', 'target', 'actual'] },
  mart: { table: 'mart.sample' },
  // 사람이 고치는 시트라 한 행이라도 틀리면 적재하지 않고 알린다(기본). 일부를 빼고 넣으려면: { policy: 'skip', maxRatio: 0.01 }
  invalid: { policy: 'fail' },
});
