import type { Contract, InvalidPolicy, SourceRow } from './job.ts';

/** 계약 위반 한 건. 값은 넣지 않는다(원천 데이터가 로그·알림·감사 기록에 새지 않게) */
export interface InvalidRow {
  /** 원천에서 몇 번째 행인지 (1부터) */
  row: number;
  /** 위반한 필드 경로와 Zod 오류 코드 (최대 5개) */
  issues: { path: string; code: string }[];
}

/** 로그·감사 기록에 남기는 위반 예시 수 */
export const INVALID_SAMPLE_LIMIT = 10;

/** 정책 skip 에서 상한을 적지 않았을 때 허용하는 위반 비율 */
export const DEFAULT_MAX_INVALID_RATIO = 0.05;

export type RowCheck<T> = { ok: true; value: T } | { ok: false; invalid: InvalidRow };

/** 한 행을 계약으로 검사한다 */
export function checkRow<T>(contract: Contract<T>, input: SourceRow, row: number): RowCheck<T> {
  const result = contract.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  const issues = result.error.issues.slice(0, 5).map((issue) => ({
    path: issue.path.map((p) => String(p)).join('.') || '(행)',
    code: String(issue.code ?? 'invalid'),
  }));
  return { ok: false, invalid: { row, issues } };
}

/**
 * 위반 수가 정책을 넘었는지. total 은 원천 전체 행 수.
 * 넘었으면 사람이 읽을 이유 문구를, 아니면 undefined.
 */
export function invalidLimitExceeded(policy: InvalidPolicy, invalid: number, total: number): string | undefined {
  if (invalid === 0) return undefined;
  if (policy.policy === 'fail') return `계약 위반 ${invalid}행 (정책 fail: 한 행이라도 위반이면 적재하지 않음)`;
  if (policy.maxCount !== undefined && invalid > policy.maxCount) {
    return `계약 위반 ${invalid}행이 상한 ${policy.maxCount}행을 넘음`;
  }
  const ratio = policy.maxRatio ?? (policy.maxCount === undefined ? DEFAULT_MAX_INVALID_RATIO : 1);
  if (total > 0 && invalid / total > ratio) {
    return `계약 위반 ${invalid}/${total}행이 허용 비율 ${ratio}을 넘음`;
  }
  return undefined;
}
