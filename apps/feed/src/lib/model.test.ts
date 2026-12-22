import { describe, expect, test } from 'vitest';
import { schemas, Snapshot, TABLES } from './contracts';
import { activityRows, buildModel, dRows, group, issueCards, profitStats, RISK, series, weeklyRows } from './model';
import { generateFixture } from './server/fixture';
import { FIRST_TABLES, LATER_TABLES, emptySnapshot } from './tables';

/* 기존 tests/live.test.cjs 의 샘플과 같은 값 (BigQuery 는 숫자를 문자열로 준다) */
const customer = { code: '001', bu: 'BU', sp: '양돈', name: '<거래처>', pg: 'D', dg: 'A', og: 'C', ton: '20', op: '10', od: '1', tot: '2', ct: '25', rate: '80' };
const manager = { wk: '2026-11-07', name: '담당', mid: '01', bu: 'BU', sp: '양돈', nv: '5', nd: '2', ntg: '2', cur: '15', prev: '20' };
const sample = Snapshot.parse({
  meta: [{ key: '기준월', value: '2026-11' }],
  cust: [customer],
  cust_prev: [{ ...customer, op: '8' }],
  mgr: [manager, { ...manager, wk: '2026-12-05', nv: '0', ntg: '0' }],
  newacc: [{ mgr_name: '담당', cnt: '12' }],
  hist: [{ code: '001', ym: '2026-11', ton: '20' }],
  det_plan: [{ code: '001', text: '실행 내용' }],
  det_status: [{ code: '001', ok: '완료' }],
});

describe('사료영업 계산 규칙', () => {
  const m = buildModel(sample);

  test('계약이 문자열 숫자를 숫자로 정규화한다', () => {
    expect(m.cust[0].ton).toBe(20);
    expect(m.cust[0].gap).toBe(5);
    expect(m.cust[0].change).toBe(0);
  });

  test('활동: 월간은 기준월에 끝난 주, 주간은 최신 주', () => {
    expect(activityRows(m, false)[0].nv).toBe(5);
    expect(activityRows(m, true)[0].nv).toBe(0);
  });

  test('이익: 전월 비교와 kg당 이익', () => {
    expect(profitStats(m.prev)[2]).toBe(8);
    expect(profitStats(m.cust)).toEqual([1, 20, 10, 500]);
    expect(group(m.cust, 'D')).toHaveLength(1);
  });

  test('D등급·채권 경보·매출 추이', () => {
    expect(dRows(m, -1)).toHaveLength(1);
    expect(m.cust.filter(RISK[4])).toHaveLength(1);
    expect(issueCards(m, 0)[0].rows).toHaveLength(1);
    expect(series(m, weeklyRows(m), true)).toHaveLength(10);
    expect(series(m, m.cust, false)[0]).toEqual(['2026-11', 20]);
  });
});

describe('가상 데이터', () => {
  const tables = generateFixture();

  test('8개 테이블 모두 계약을 통과한다', () => {
    expect(Object.keys(tables).sort()).toEqual([...TABLES].sort());
    expect(() => Snapshot.parse(tables)).not.toThrow();
  });

  test('화면용 테이블 목록이 계약과 같고, 첫 화면·나중 목록이 겹치지 않는다', () => {
    expect([...TABLES].sort()).toEqual(Object.keys(schemas).sort());
    expect([...FIRST_TABLES, ...LATER_TABLES].sort()).toEqual([...TABLES].sort());
    expect(() => Snapshot.parse(emptySnapshot())).not.toThrow();
  });

  test('같은 seed 면 같은 결과, 거래처 코드는 중복 없음', () => {
    expect(generateFixture()).toEqual(tables);
    const codes = tables.cust.map((r) => (r as { code: string }).code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  test('화면 계산이 가상 데이터에서 의미 있는 값을 낸다', () => {
    const m = buildModel(Snapshot.parse(tables));
    expect(m.bu).toEqual(['서부BU', '영남BU', '이천BU']);
    expect(dRows(m, -1).length).toBeGreaterThan(0);
    expect(activityRows(m, false).length).toBe(18);
    expect(weeklyRows(m).length).toBe(18);
  });
});
