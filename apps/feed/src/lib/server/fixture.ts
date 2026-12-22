/**
 * 가상 데이터 (화면 검토·개발용). BigQuery 8개 테이블과 같은 모양을 만든다.
 * 거래처·담당자 이름은 모두 지어낸 값이며, 같은 seed 면 항상 같은 결과가 나온다.
 */
import type { Tables } from '@wiax/dashboard-core';

const BUS = ['이천BU', '서부BU', '영남BU'];
const SPECIES: [string, number][] = [
  ['양돈', 0.55],
  ['비육우', 0.2],
  ['낙농', 0.15],
  ['기타', 0.1],
];
const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송'];
const GIVEN = ['민준', '서연', '도윤', '하은', '지호', '수아', '준우', '지민', '현우', '예린', '성민', '다은', '태윤', '유진', '승현', '가은', '재원', '소율'];
const FARM_A = ['한빛', '푸른', '새봄', '늘봄', '대산', '청솔', '은하', '금강', '들녘', '솔뫼', '햇살', '바른', '소망', '하늘', '큰들', '백두', '초원', '가람', '누리', '다솜', '해오름', '참살이'];
const FARM_B = ['농장', '축산', '목장', '영농조합', '팜'];
const PLANS = ['저단가 거래 조건 재협의', '소량 배송 통합으로 운송비 절감', '사양 단계별 제품 구성 조정', '약정 물량 회복 협의', '고수익 제품 전환 제안'];
const COLLECT = ['분할 상환 약정 체결', '담보 추가 확보 협의', '월말 입금 일정 확인', '출고 전 잔액 확인 절차 적용'];

const MONTH = '2026-11';
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
/** 10개 주 시작일(토요일): 2026-10-03 ~ 2026-12-05 */
const WEEKS = Array.from({ length: 10 }, (_, i) =>
  new Date(Date.UTC(2026, 9, 3 + i * 7)).toISOString().slice(0, 10),
);

function random(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateFixture(seed = 20261212, customers = 240): Tables {
  const rnd = random(seed);
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
  const pick = <T>(items: [T, number][]): T => {
    let r = rnd();
    for (const [item, weight] of items) if ((r -= weight) < 0) return item;
    return items[items.length - 1][0];
  };
  const spg = (sp: string) => (sp === '양돈' ? '양돈' : sp === '기타' ? '기타' : '축우');
  const gradeFrom = (score: number) => (score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 50 ? 'C' : 'D');

  const managers = BUS.flatMap((bu, b) =>
    Array.from({ length: 6 }, (_, i) => {
      const n = b * 6 + i;
      return {
        mid: 'M' + String(n + 1).padStart(2, '0'),
        name: FAMILY[(n * 7) % FAMILY.length] + GIVEN[(n * 5 + 3) % GIVEN.length],
        bu,
        sp: i < 4 ? '양돈' : '비육우',
      };
    }),
  );

  const used = new Set<string>();
  const cust = Array.from({ length: customers }, (_, i) => {
    const manager = managers[Math.floor(rnd() * managers.length)];
    let name = FARM_A[Math.floor(rnd() * FARM_A.length)] + FARM_B[Math.floor(rnd() * FARM_B.length)];
    for (let n = 2; used.has(name); n++) name = name.replace(/ \d+호$/, '') + ` ${n}호`;
    used.add(name);
    const sp = pick(SPECIES);
    const dg = pick<string>([['A', 0.35], ['B', 0.25], ['C', 0.2], ['D', 0.15], ['중단', 0.05]]);
    const stopped = dg === '중단';
    const pg = stopped ? '' : pick<string>([['A', 0.3], ['B', 0.3], ['C', 0.2], ['D', 0.15], ['', 0.05]]);
    const ton = stopped ? 0 : round(20 + rnd() ** 1.5 * 380);
    const opk = pg === '' ? null : round(pg === 'A' ? between(30, 60) : pg === 'B' ? between(0, 30) : pg === 'C' ? between(-15, 0) : between(-45, -15));
    const op = opk == null ? null : round((ton * opk) / 1000);
    const amt = round(ton * 0.78 * between(0.9, 1.1));
    const cd = [30, 45, 60, 90][Math.floor(rnd() * 4)];
    const td = stopped ? null : round(dg === 'A' ? between(20, cd) : dg === 'B' ? between(cd, cd * 1.8) : dg === 'C' ? between(20, cd) : between(cd * 1.6, cd * 3));
    const tot = stopped ? round(between(5, 60)) : round((amt * (td ?? 0)) / 30);
    // 채권이 나쁜 거래처는 연체도 나쁜 경우가 많다 (세 항목 D 가 실제처럼 몇 곳 나오도록)
    const og = stopped ? '' : dg === 'D' && pg === 'D' && rnd() < 0.6 ? 'D' : pick<string>([['A', 0.45], ['B', 0.2], ['C', 0.2], ['D', 0.15]]);
    const od = og === 'C' || og === 'D' ? round(tot * between(0.05, 0.35)) : 0;
    const ct = stopped ? 0 : Math.round(ton * between(0.8, 1.12));
    return {
      code: String(100100 + i * 7),
      name,
      bu: manager.bu,
      sp,
      spg: spg(sp),
      mgr_name: manager.name,
      pg,
      dg,
      og,
      ton,
      op,
      opk,
      od,
      tot,
      ct,
      rate: ct ? round((ton / ct) * 100) : null,
      amt,
      cd,
      td,
      sr: round(between(40, 180)),
      lim: round(tot * between(0.8, 1.7)),
      ar: round(tot * 0.92),
      mtd: round(ton * between(0.35, 0.45)),
    };
  });

  const cust_prev = cust
    .filter(() => rnd() < 0.95)
    .map((c) => {
      const pg = rnd() < 0.75 ? c.pg : pick<string>([['A', 0.3], ['B', 0.3], ['C', 0.25], ['D', 0.15]]);
      const ton = round(c.ton * between(0.85, 1.15));
      const opk = pg === 'A' ? between(30, 60) : pg === 'B' ? between(0, 30) : pg === 'C' ? between(-15, 0) : pg === 'D' ? between(-45, -15) : null;
      return { code: c.code, bu: c.bu, sp: c.sp, spg: c.spg, pg, ton, op: opk == null ? null : round((ton * opk) / 1000) };
    });
  const previous = new Map(cust_prev.map((r) => [r.code, r]));

  const hist = cust.flatMap((c) =>
    MONTHS.map((ym, i) => {
      if (ym === MONTH) return { code: c.code, ym, ton: c.ton, op: c.op, tot: c.tot, od: c.od, paid: round(c.amt * between(0.85, 1.05)) };
      const p = i === MONTHS.length - 2 ? previous.get(c.code) : undefined;
      const ton = p ? p.ton : round(c.ton * between(0.8, 1.2));
      return {
        code: c.code,
        ym,
        ton,
        op: p ? p.op : c.op == null ? null : round(c.op * between(0.6, 1.4)),
        tot: round(c.tot * between(0.85, 1.15)),
        od: round(c.od * between(0.5, 1.3)),
        paid: round(ton * 0.78 * between(0.85, 1.05)),
      };
    }),
  );

  const det_status: Record<string, unknown>[] = [];
  const det_plan: Record<string, unknown>[] = [];
  for (const c of cust) {
    if (![c.pg, c.dg, c.og].includes('D')) continue;
    det_status.push({ code: c.code, ok: pick<string>([['진행 중', 0.6], ['완료', 0.25], ['지연', 0.15]]), due: `2026-12-${String(10 + Math.floor(rnd() * 20)).padStart(2, '0')}` });
    let seq = 1;
    if (c.pg === 'D') {
      det_plan.push({ code: c.code, seq: seq++, ym: '2026-11', a: '이익', label: '원인 분석', text: '제품별 이익과 배송 비용 대조' });
      det_plan.push({ code: c.code, seq: seq++, ym: '2026-12', a: '이익', label: '월별 개선계획', text: PLANS[Math.floor(rnd() * PLANS.length)] });
    }
    if (c.dg === 'D') det_plan.push({ code: c.code, seq: seq++, ym: '2026-12', a: '회전일', label: '회수 계획', text: COLLECT[Math.floor(rnd() * COLLECT.length)] });
    if (c.og === 'D') det_plan.push({ code: c.code, seq: seq++, ym: '2026-12', a: '연체', label: '연체 해소', text: COLLECT[Math.floor(rnd() * COLLECT.length)] });
  }

  const mgr = managers.flatMap((m) => {
    const base = cust.filter((c) => c.mgr_name === m.name).reduce((total, c) => total + c.ton, 0) / 4.35;
    const weekly = WEEKS.map((_, w) => round(base * between(0.85, 1.15) * (1 + 0.01 * w)));
    const pmw = round(base * between(0.95, 1.05));
    return WEEKS.map((wk, w) => {
      const cur = weekly[w];
      const prev = w ? weekly[w - 1] : round(cur * 0.97);
      const nv = Math.round(between(4, 22));
      const ntg = Math.floor(nv * rnd() * 0.6);
      const nd = Math.round(between(2, 5));
      const series = Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => ['t10_' + (i + 1), w - 9 + i >= 0 ? weekly[w - 9 + i] : round(base * between(0.85, 1.1))]),
      );
      return {
        wk,
        ...m,
        hide: '',
        cur,
        prev,
        pmw,
        mtd: round(cur * between(1, 4)),
        sg: cur >= pmw && cur >= prev ? 'A' : cur >= pmw ? 'B' : cur >= prev ? 'C' : 'D',
        ag: gradeFrom(Math.min(100, (nv / nd) * 12 + ntg * 4)),
        nv,
        ntg,
        nd,
        dv: round(nv / nd),
        ...series,
      };
    });
  });

  const newacc = managers.map((m) => ({ mgr_name: m.name, cnt: Math.floor(between(0, 7)) }));
  const meta = [
    { key: '기준월', value: MONTH },
    { key: 'prev_ym', value: '2026-10' },
    { key: '배치실행', value: '2026-12-12 06:00' },
    { key: '누계기준일', value: '2026-12-12' },
    { key: '신규영입_계산월', value: JSON.stringify(['2026-09', '2026-10', '2026-11']) },
    {
      key: '기준',
      value: JSON.stringify({
        회전일_기준일: { 양돈: 120, 축우: 90 },
        약정_이행률: 80,
        활동_등급: { A: 80, B: 60, C: 50 },
        감점: { C: -1, D: -5 },
      }),
    },
  ];

  return { meta, cust, cust_prev, mgr, newacc, det_status, det_plan, hist };
}
