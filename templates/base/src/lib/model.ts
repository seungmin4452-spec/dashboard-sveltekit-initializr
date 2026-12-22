/**
 * 계산 규칙. 모두 순수 함수로 둔다 (입력 → 출력, 화면·네트워크·시간에 의존하지 않음).
 * 화면(.svelte)은 여기서 계산한 값을 표시만 하고, 규칙은 model.test.ts 로 시험한다.
 */
import type { SampleRow } from './contracts.ts';

/** 달성률(%) = 실적 ÷ 목표 × 100. 목표가 0 이거나 값이 비어 있으면 null */
export function achievement(actual: number | null, target: number | null): number | null {
  if (actual == null || !target) return null;
  return Math.round((actual / target) * 1000) / 10;
}

export interface MonthRow extends SampleRow {
  /** 실적 − 목표 */
  gap: number | null;
  /** 달성률(%) */
  rate: number | null;
}

export interface Summary {
  rows: MonthRow[];
  /** 누계 목표·실적 (빈 값은 0) */
  target: number;
  actual: number;
  /** 누계 달성률(%) */
  rate: number | null;
  /** 마지막 달과 그 전달 (없으면 null) */
  latest: MonthRow | null;
  previous: MonthRow | null;
  /** 목표를 달성한 달 수 */
  achieved: number;
}

/** 월별 행을 기준월 순으로 정렬하고 누계·달성률을 계산한다 */
export function summarize(input: readonly SampleRow[]): Summary {
  const rows = [...input]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((r) => ({
      ...r,
      gap: r.actual == null || r.target == null ? null : r.actual - r.target,
      rate: achievement(r.actual, r.target),
    }));
  const target = rows.reduce((total, r) => total + (r.target ?? 0), 0);
  const actual = rows.reduce((total, r) => total + (r.actual ?? 0), 0);
  return {
    rows,
    target,
    actual,
    rate: achievement(actual, target),
    latest: rows.at(-1) ?? null,
    previous: rows.at(-2) ?? null,
    achieved: rows.filter((r) => r.rate != null && r.rate >= 100).length,
  };
}

/** LinePlot 용 점: [라벨, 값][] (값이 빈 달은 뺀다) */
export function series(rows: readonly MonthRow[], key: 'actual' | 'target' | 'rate'): [string, number][] {
  return rows.flatMap((r): [string, number][] => (r[key] == null ? [] : [[r.month, r[key]]]));
}
