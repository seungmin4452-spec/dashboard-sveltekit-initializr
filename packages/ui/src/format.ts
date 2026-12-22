/** 대시보드 공통 표시 형식. 빈 값은 모두 "–" 로 표시한다. */

export const fmt = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(value) ? '–' : value.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** 비율(%): 분모가 0 이거나 비어 있으면 "–" */
export const pct = (value: number | null | undefined, total: number | null | undefined): string =>
  total && value != null && Number.isFinite(value) ? fmt((value * 100) / total) + '%' : '–';

/** 행 배열에서 숫자 열 합계. 빈 값은 0 으로 본다. */
export const sum = <T>(rows: readonly T[], key: keyof T): number =>
  rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);

/** 열의 고유값 (빈 값 제외, 가나다순) */
export const unique = <T>(rows: readonly T[], key: keyof T): string[] =>
  [...new Set(rows.map((row) => row[key]).filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b, 'ko'));

/** YYYY-MM-DD 날짜에 일수를 더한다 (UTC 기준) */
export const datePlus = (date: string, days: number): string =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
