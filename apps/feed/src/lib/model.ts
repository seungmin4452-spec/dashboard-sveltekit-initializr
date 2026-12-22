/**
 * 사료영업본부 화면 계산 규칙 (기존 web/dashboard/live.js 의 집계를 순수 함수로 옮김).
 * 화면 컴포넌트는 여기 함수의 결과를 보여주기만 한다.
 */
import { datePlus, fmt, pct, sum, unique } from '@wiax/dashboard-ui/format';
import type { CustRow, MgrRow, Snapshot } from './contracts';

export const G = ['D', 'C', 'B', 'A'] as const;
export const GRADE_KEYS = ['pg', 'dg', 'og'] as const;
export const DIMS = ['bu', 'sp', 'mgr_name'] as const;
export type GradeKey = (typeof GRADE_KEYS)[number];
export type Dim = (typeof DIMS)[number];

export type Customer = CustRow & { id: number; gap: number; change: number | null };
export type PrevCustomer = Snapshot['cust_prev'][number];
export type WeeklyRow = MgrRow & { mgr_name: string; change: number };
export type ActivityRow = MgrRow & { id: number; mgr_name: string };
export type Filterable = { bu: string; sp: string; mgr_name: string };

export function buildModel(s: Snapshot) {
  const meta: Record<string, string> = Object.fromEntries(s.meta.map((r) => [r.key, r.value]));
  const previous = new Map(s.cust_prev.map((r) => [r.code, r]));
  const cust: Customer[] = s.cust.map((r, id) => {
    const p = previous.get(r.code);
    return {
      ...r,
      id,
      sp: r.sp || '기타',
      gap: Math.max(0, (r.ct ?? 0) - (r.ton ?? 0)),
      change: p?.ton != null ? (r.ton ?? 0) - p.ton : null,
    };
  });
  const weeks = unique(s.mgr, 'wk');
  return {
    raw: s,
    meta,
    month: meta['기준월'] ?? '',
    cust,
    prev: s.cust_prev,
    previous,
    bu: unique(cust, 'bu'),
    species: unique(cust, 'sp'),
    latest: weeks.at(-1) ?? '',
    reps: s.mgr.filter((r) => r.hide !== '1' && r.bu),
  };
}
export type Model = ReturnType<typeof buildModel>;

/* ── 등급 ─────────────────────────────────────────────────────────── */

export const dCount = (r: Customer) => GRADE_KEYS.filter((k) => r[k] === 'D').length;
export const D_LABELS = ['이익', '회전일', '연체'];

/** k ≥ 0: 해당 항목 D등급, k < 0: D 항목이 −k 개 이상. b: BU 인덱스 (−1 전체) */
export function dRows(m: Model, k: number, b = -1) {
  return m.cust.filter((r) => (b < 0 || r.bu === m.bu[b]) && (k < 0 ? dCount(r) >= -k : r[GRADE_KEYS[k]] === 'D'));
}

/* ── 이익 ─────────────────────────────────────────────────────────── */

type ProfitRow = { ton: number | null; op: number | null; pg: string };

/** [거래처 수, 매출량, 영업이익, kg당 영업이익] — kg당은 이익 자료가 있는 거래처의 물량 기준 */
export function profitStats(rows: readonly ProfitRow[]): [number, number, number, number | null] {
  const known = rows.filter((r) => r.op != null);
  const tons = sum(known, 'ton');
  return [rows.length, sum(rows, 'ton'), sum(rows, 'op'), tons ? (sum(rows, 'op') * 1000) / tons : null];
}

/** 등급 그룹: A–D, 기타(미평가), 합계 */
export function group<T extends ProfitRow>(rows: readonly T[], g: string): T[] {
  if (g === '합계') return [...rows];
  return rows.filter((r) => (g === '기타' ? !(G as readonly string[]).includes(r.pg) : r.pg === g));
}
export const PROFIT_GROUPS = [...G, '기타', '합계'];

/* ── 채권 ─────────────────────────────────────────────────────────── */

export const isShort = (r: Customer) => (r.ct ?? 0) > 0 && (r.rate ?? 0) < 100;

export const WARNINGS: [string, (r: Customer) => boolean, string][] = [
  ['여신한도 도달', (r) => (r.lim ?? 0) > 0 && (r.ar ?? 0) >= (r.lim ?? 0), '여신한도 양수, 매출채권이 한도 이상'],
  ['약정물량 미달', isShort, '약정량 양수, 이행률 100% 미만'],
  ['연체채권 보유', (r) => (r.od ?? 0) > 0, '연체액 양수'],
  ['담보율 100% 미만', (r) => (r.tot ?? 0) > 0 && r.sr != null && r.sr < 100, '총채권 양수, 담보율 100% 미만'],
  ['회전일 D등급', (r) => r.dg === 'D', '회전일 등급 D'],
  ['세 항목 D', (r) => dCount(r) === 3, '이익·회전일·연체 모두 D'],
];

/** 채권 목록 필터: 0 전체, 1 경보 대상, 2 회전일 D, 3 중단, 4 연체 보유, 5~ 경보 항목별 */
export const RISK: ((r: Customer) => boolean)[] = [
  () => true,
  (r) => WARNINGS.some(([, test]) => test(r)),
  (r) => r.dg === 'D',
  (r) => r.dg === '중단',
  (r) => (r.od ?? 0) > 0,
  ...WARNINGS.map((w) => w[1]),
];
export const RISK_LABELS = ['전체 거래처', '경보 대상', '회전일 D', '중단', '연체 보유', ...WARNINGS.map((w) => w[0])];

/** 억원 표시 (원천 단위 백만원) */
export const eok = (rows: readonly Customer[]) => fmt(sum(rows, 'tot') / 100);

/* ── 중점 현황 카드 ───────────────────────────────────────────────── */

export interface FocusCard<R = unknown> {
  title: string;
  rows: R[];
  label: string;
  value: string;
  unit: string;
  /** 카드 숫자를 행 수 대신 이 열의 합으로 표시 */
  totalKey?: string;
}

export const ISSUES: [string, (r: Customer) => boolean, string, keyof Customer][][] = [
  [
    ['이익 D등급', (r) => r.pg === 'D', '영업이익', 'op'],
    ['이익 D등급 중 연체', (r) => r.pg === 'D' && (r.od ?? 0) > 0, '연체채권액', 'od'],
    ['이익·연체 동시 D등급', (r) => r.pg === 'D' && r.og === 'D', '총채권', 'tot'],
  ],
  [
    ['회전일 D등급', (r) => r.dg === 'D', '총채권액', 'tot'],
    ['연체 D등급', (r) => r.og === 'D', '연체채권액', 'od'],
    ['연체채권 보유', (r) => (r.od ?? 0) > 0, '연체채권액', 'od'],
  ],
  [
    ['월 약정 미달', isShort, '약정 부족량', 'gap'],
    ['전월 대비 감소', (r) => (r.change ?? 0) < 0, '판매량 증감', 'change'],
    ['약정 미달 및 감소', (r) => isShort(r) && (r.change ?? 0) < 0, '약정 부족량', 'gap'],
  ],
];

export function issueCards(m: Model, k: number): FocusCard<Customer>[] {
  return ISSUES[k].map(([title, test, label, key]) => {
    const rows = m.cust.filter(test);
    return { title, rows, label, value: fmt(sum(rows, key)) + (k === 2 ? '톤' : '백만원'), unit: '개소' };
  });
}

/* ── 매출 ─────────────────────────────────────────────────────────── */

export const weeklyRows = (m: Model): WeeklyRow[] =>
  m.reps
    .filter((r) => r.wk === m.latest)
    .map((r) => ({ ...r, mgr_name: r.name, change: (r.cur ?? 0) - (r.prev ?? 0) }));

export function weeklyCards(m: Model): FocusCard<WeeklyRow>[] {
  const rows = weeklyRows(m);
  const tests: [string, (r: WeeklyRow) => boolean][] = [
    ['전주 대비 감소', (r) => r.change < 0],
    ['전월 주평균 미달', (r) => (r.cur ?? 0) < (r.pmw ?? 0)],
    ['매출 D등급', (r) => r.sg === 'D'],
  ];
  return tests.map(([title, test]) => {
    const a = rows.filter(test);
    return { title, rows: a, label: '금주 판매량', value: fmt(sum(a, 'cur')) + '톤', unit: '명' };
  });
}

/** 판매량 추이: 주간은 최근 10주, 월간은 거래처 월별 이력 */
export function series(m: Model, rows: readonly (Customer | WeeklyRow)[], weekly: boolean): [string, number][] {
  if (weekly) {
    return Array.from({ length: 10 }, (_, i) => [
      datePlus(m.latest, (i - 9) * 7),
      sum(rows as WeeklyRow[], `t10_${i + 1}` as keyof WeeklyRow),
    ]);
  }
  const ids = new Set((rows as Customer[]).map((r) => r.code));
  return unique(m.raw.hist, 'ym').map((ym) => [
    ym,
    ym === m.month ? sum(rows as Customer[], 'ton') : sum(m.raw.hist.filter((r) => r.ym === ym && ids.has(r.code)), 'ton'),
  ]);
}

/** 조직별 묶음. level 0 BU, 1 BU·축종, 2 BU·축종·담당자. 첫 행은 합계 */
export function buckets<R extends Filterable>(rows: readonly R[], level: number): [string, R[]][] {
  const map = new Map<string, R[]>();
  for (const r of rows) {
    const name = DIMS.slice(0, level + 1)
      .map((k) => r[k] || '미분류')
      .join(' · ');
    if (!map.has(name)) map.set(name, []);
    map.get(name)!.push(r);
  }
  return [['합계', [...rows]], ...[...map].sort(([x], [y]) => x.localeCompare(y, 'ko'))];
}

export const inScope = (r: Filterable, scope: readonly string[], n = 3) =>
  scope.slice(0, n).every((s, i) => !s || r[DIMS[i]] === s);

export const matchQuery = (r: Partial<Filterable> & { name?: string; code?: string }, q: string) =>
  [r.name, r.code, r.mgr_name, r.bu, r.sp].some((x) => String(x ?? '').includes(q.trim()));

/* ── 활동 ─────────────────────────────────────────────────────────── */

/** 담당자별 활동 합계. 주간은 최신 주, 월간은 기준월에 끝난 주차(토~금)의 합 */
export function activityRows(m: Model, weekly: boolean): ActivityRow[] {
  const a = m.reps
    .filter((r) => (weekly ? r.wk === m.latest : datePlus(r.wk, 6).startsWith(m.month)))
    .sort((x, y) => x.wk.localeCompare(y.wk));
  return unique(a, 'mid').map((mid, id) => {
    const rs = a.filter((r) => r.mid === mid);
    const last = rs.at(-1)!;
    return { ...last, id, mgr_name: last.name, nv: sum(rs, 'nv'), ntg: sum(rs, 'ntg'), nd: sum(rs, 'nd') };
  });
}

export function activityCards(rows: ActivityRow[]): FocusCard<ActivityRow>[] {
  const goals = rows.filter((r) => (r.ntg ?? 0) > 0);
  return [
    { title: '영업 방문', rows, totalKey: 'nv', unit: '회', label: '방문 담당자', value: rows.filter((r) => r.nv).length + '명' },
    { title: '목표 거래처 방문', rows: goals, totalKey: 'ntg', unit: '회', label: '전체 방문 중 비중', value: pct(sum(rows, 'ntg'), sum(rows, 'nv')) },
    { title: '목표 거래처 미방문', rows: rows.filter((r) => !r.ntg), unit: '명', label: '전체 담당자', value: rows.length + '명' },
  ];
}

export function newPeriod(m: Model) {
  let months: string[] = [];
  try {
    months = JSON.parse(m.meta['신규영입_계산월'] || '[]');
  } catch {
    /* 형식이 잘못되면 미제공으로 표시 */
  }
  return months.length ? `${months[0]} ~ ${months.at(-1)}` : '계산월 미제공';
}

export const ACTIVITY_TESTS: [string, (r: ActivityRow) => boolean][] = [
  ['전체', () => true],
  ['목표 방문', (r) => (r.ntg ?? 0) > 0],
  ['목표 미방문', (r) => !r.ntg],
  ['방문 있음', (r) => (r.nv ?? 0) > 0],
  ['방문 없음', (r) => !r.nv],
];
