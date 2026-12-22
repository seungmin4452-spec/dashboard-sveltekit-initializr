/**
 * 데이터 계약. 데이터셋마다 한 행의 모양을 Zod 스키마로 적는다.
 * 원천(가상 데이터·스냅샷·DB)이 무엇이든 응답은 이 계약으로 검증·정규화된 뒤 화면에 간다.
 *
 * 예시 데이터셋 `sample`: 월별 목표 대비 실적. 업무 데이터셋을 추가할 때 이 파일에 계약을 더하고
 * src/lib/server/dashboard.ts 에 등록한다.
 */
import { key, num } from '@wiax/dashboard-core/contract';
import { z } from 'zod';

/** 월별 목표 대비 실적 (단위는 부서가 정한다. 예시는 백만원) */
export const sample = z.object({
  /** 기준월 YYYY-MM */
  month: key,
  /** 목표 */
  target: num,
  /** 실적 */
  actual: num,
});

export type SampleRow = z.output<typeof sample>;

/** 데이터셋 ID → 계약 */
export const schemas = { sample };
