/**
 * 사료영업본부 데이터 계약.
 * 기존 app/bq_sync.py 가 읽는 BigQuery 8개 테이블과 같은 이름·열을 쓴다.
 * 금액은 백만원, 물량은 톤, kg당 이익은 원 단위다.
 */
import { key, num, text } from '@wiax/dashboard-core/contract';
import { z } from 'zod';
import { TABLES, type TableName } from './tables';

/** 거래처별 마감월 실적과 등급 (통합코드 기준) */
export const cust = z.object({
  code: key,
  name: text,
  bu: text,
  /** 축종 */
  sp: text,
  /** 이익 집계용 축종군 */
  spg: text,
  mgr_name: text,
  /** 이익 등급 */
  pg: text,
  /** 회전일(채권) 등급: A·B·C·D·중단 */
  dg: text,
  /** 연체(약정) 등급 */
  og: text,
  ton: num,
  op: num,
  opk: num,
  /** 연체채권 */
  od: num,
  /** 총채권 */
  tot: num,
  /** 월 약정량 */
  ct: num,
  /** 약정 이행률(%) */
  rate: num,
  /** 매출액 */
  amt: num,
  /** 약정 회전일 */
  cd: num,
  /** 실제 회전일 */
  td: num,
  /** 담보율(%) */
  sr: num,
  /** 여신한도 */
  lim: num,
  /** 매출채권 */
  ar: num,
  /** 월중 누계 판매량 */
  mtd: num,
});

/** 전월 마감 거래처 (전월 비교용) */
export const cust_prev = z.object({
  code: key,
  bu: text,
  sp: text,
  spg: text,
  pg: text,
  ton: num,
  op: num,
});

/** 지역부장 × 주(토~금) 매출·활동 */
export const mgr = z.object({
  /** 주 시작일(토요일) YYYY-MM-DD */
  wk: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '주 시작일 형식이 아닙니다'),
  mid: text,
  name: text,
  bu: text,
  sp: text,
  /** 1 이면 화면에서 숨김 */
  hide: text,
  cur: num,
  prev: num,
  /** 전월 주평균 */
  pmw: num,
  mtd: num,
  /** 매출 등급 */
  sg: text,
  /** 활동 등급 */
  ag: text,
  /** 방문 횟수 */
  nv: num,
  /** 목표 거래처 방문 */
  ntg: num,
  /** 방문일 */
  nd: num,
  /** 일평균 방문 */
  dv: num,
  t10_1: num,
  t10_2: num,
  t10_3: num,
  t10_4: num,
  t10_5: num,
  t10_6: num,
  t10_7: num,
  t10_8: num,
  t10_9: num,
  t10_10: num,
});

/** 기준월·등급 기준 등 배치 메타 정보 (key/value) */
export const meta = z.object({ key, value: text });

/** 지역부장별 신규 영입 건수 */
export const newacc = z.object({ mgr_name: text, cnt: num });

/** 거래처 개선 활동 진행 상태 */
export const det_status = z.object({ code: key, ok: text, due: text });

/** 거래처 개선 계획 항목 */
export const det_plan = z.object({
  code: key,
  seq: num,
  ym: text,
  /** 영역: 이익 · 회전일 · 연체 */
  a: text,
  label: text,
  text,
});

/** 거래처 월별 실적 이력 */
export const hist = z.object({
  code: key,
  ym: z.string().regex(/^\d{4}-\d{2}$/, '연월 형식이 아닙니다'),
  ton: num,
  op: num,
  tot: num,
  od: num,
  paid: num,
});

export const schemas = { meta, cust, cust_prev, mgr, newacc, det_status, det_plan, hist };
export { TABLES, type TableName };
/* tables.ts 의 이름 목록과 계약 스키마의 키가 어긋나면 타입 오류가 난다 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const tablesMatchSchemas: Same<TableName, keyof typeof schemas> = true;
void tablesMatchSchemas;

export const Snapshot = z.object({
  meta: z.array(meta),
  cust: z.array(cust),
  cust_prev: z.array(cust_prev),
  mgr: z.array(mgr),
  newacc: z.array(newacc),
  det_status: z.array(det_status),
  det_plan: z.array(det_plan),
  hist: z.array(hist),
});
export type Snapshot = z.infer<typeof Snapshot>;
export type CustRow = z.infer<typeof cust>;
export type MgrRow = z.infer<typeof mgr>;

