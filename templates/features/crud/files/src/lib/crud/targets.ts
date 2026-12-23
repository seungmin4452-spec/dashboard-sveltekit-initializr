/**
 * 월별 목표 입력(app.kpi_targets)의 계약과 순수 규칙. 화면(클라이언트 검증)과 서버(저장)가 함께 쓴다.
 * DB 를 쓰는 코드는 #lib/server/crud/targets.ts, 화면은 src/routes/targets/.
 *
 *   targetSchema   폼 계약 (Zod). sveltekit-superforms 가 서버·브라우저 양쪽에서 이 계약으로 검증한다
 *   canEdit        누가 고칠 수 있나 (EDIT_ROLES)
 *   decideSave     버전 확인: 새로 만들기 / 고치기 / 충돌(다른 사람이 먼저 고침)
 */
import { z } from 'zod';

/** 기준월 YYYY-MM (DB CHECK 와 같은 모양, 월은 01–12) */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** numeric(14,2) 에 들어가는 가장 큰 값 */
export const TARGET_MAX = 999_999_999_999.99;
export const NOTE_MAX = 200;

/** 소수점 아래 두 자리까지인지 (numeric(14,2) 에 반올림 없이 들어가는지) */
export function atMostTwoDecimals(value: number): boolean {
  const cents = value * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

/**
 * 폼 계약. version 은 화면이 읽은 행의 버전(새 달이면 0)이며 숨은 입력으로 되돌아온다.
 * 변환(transform)은 쓰지 않는다: superforms 가 이 계약에서 기본값·입력 제약을 만든다.
 */
export const targetSchema = z.object({
  month: z.string().regex(MONTH_PATTERN, '기준월은 YYYY-MM 형식이어야 합니다.'),
  target: z
    .number('목표를 숫자로 입력하세요.')
    .min(0, '목표는 0 이상이어야 합니다.')
    .max(TARGET_MAX, '목표가 너무 큽니다.')
    .refine(atMostTwoDecimals, '소수점 아래는 두 자리까지 입력할 수 있습니다.'),
  note: z.string().trim().max(NOTE_MAX, `메모는 ${NOTE_MAX}자까지 입력할 수 있습니다.`),
  version: z.number().int().min(0),
});

export type TargetInput = z.infer<typeof targetSchema>;

/** 화면에 내려보내는 한 행 */
export interface TargetView {
  month: string;
  target: number;
  note: string | null;
  version: number;
  /** ISO 시각 */
  updatedAt: string;
  /** 마지막으로 고친 사람의 이름(없으면 이메일). 사용자 행이 없으면 null */
  editor: string | null;
}

/**
 * 목표를 고칠 수 있는 역할. 기본은 관리자만(보기는 로그인한 모든 사용자).
 * 모든 사용자에게 열려면 ['user', 'admin'] 으로 바꾼다. 누가 고쳤는지는 audit.events 에 남는다.
 */
export const EDIT_ROLES: readonly string[] = ['admin'];

export function canEdit<U extends { role: string }>(user: U | undefined | null): user is U {
  return !!user && EDIT_ROLES.includes(user.role);
}

export type SaveDecision =
  | { kind: 'insert' }
  | { kind: 'update'; expectedVersion: number }
  | { kind: 'conflict'; currentVersion: number | null };

/**
 * 버전 확인. current = DB 에 있는 행의 버전(행이 없으면 undefined), submitted = 화면이 읽었던 버전.
 * - 행 없음 + 0      → 새로 만든다
 * - 행 없음 + 1 이상 → 그 사이 지워졌다 → 충돌
 * - 같은 버전        → 고친다 (UPDATE … WHERE month = ? AND version = ?, version + 1)
 * - 다른 버전        → 다른 사람이 먼저 고쳤다 → 충돌 (덮어쓰지 않는다)
 */
export function decideSave(current: number | undefined, submitted: number): SaveDecision {
  if (current === undefined) return submitted === 0 ? { kind: 'insert' } : { kind: 'conflict', currentVersion: null };
  if (submitted === current) return { kind: 'update', expectedVersion: current };
  return { kind: 'conflict', currentVersion: current };
}

export const CONFLICT_MESSAGE = '다른 사람이 먼저 고쳤습니다. 최신 값을 다시 불러온 뒤 저장하세요.';
export const FORBIDDEN_MESSAGE = '목표는 관리자만 고칠 수 있습니다.';
export const SAVE_FAILED_MESSAGE = '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.';

/** numeric 열에 넣을 문자열 (pg 는 numeric 을 문자열로 주고받는다) */
export function toNumeric(value: number): string {
  return value.toFixed(2);
}

/** 빈 메모는 NULL 로 */
export function emptyToNull(value: string): string | null {
  const v = value.trim();
  return v ? v : null;
}

/** 감사 기록에 남기는 값 (사람이 읽을 수 있는 업무 값만. 누가 고쳤는지는 actor 로 따로 남는다) */
export function auditSnapshot(row: { target: number; note: string | null; version: number }) {
  return { target: row.target, note: row.note, version: row.version };
}

/** 서버 시계 기준 이번 달 YYYY-MM */
export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** 주소의 ?month= 값이 올바르면 그 달, 아니면 기본 달 */
export function pickMonth(value: string | null | undefined, fallback: string): string {
  return value && MONTH_PATTERN.test(value) ? value : fallback;
}
