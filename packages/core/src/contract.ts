/**
 * 데이터 계약 도구와 공통 응답 형태. 브라우저와 서버 어디서나 쓸 수 있다 (Node 전용 모듈 없음).
 */
import { z } from 'zod';

export interface DatasetMeta {
  id: string;
  dashboard: string;
  origin: string;
  updated: string;
  count: number;
}

export interface DatasetResponse<T = unknown> {
  meta: DatasetMeta;
  rows: T[];
}

/* ── 계약에서 자주 쓰는 필드 타입 ─────────────────────────────────────────
 * BigQuery REST 응답이나 시트는 숫자를 문자열로 주는 경우가 많다.
 * 계약 단계에서 숫자·문자열로 정규화해 화면은 항상 같은 타입만 받게 한다. */

/** 숫자 열: "12.5" · 12.5 → 12.5, 빈 값 → null, 숫자가 아니면 계약 위반 */
export const num = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value, ctx): number | null => {
    if (value == null || (typeof value === 'string' && !value.trim())) return null;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
    ctx.issues.push({ code: 'custom', message: `숫자가 아닙니다: ${value}`, input: value });
    return z.NEVER;
  });

/** 문자열 열: 빈 값 → "" */
export const text = z
  .union([z.string(), z.number(), z.boolean(), z.null()])
  .optional()
  .transform((value) => (value == null ? '' : String(value)));

/** 키 열: 비어 있으면 계약 위반 */
export const key = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine((value) => value.length > 0, '키가 비어 있습니다');
