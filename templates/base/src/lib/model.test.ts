import { describe, expect, test } from 'vitest';
import { sample } from './contracts.ts';
import { achievement, series, summarize } from './model.ts';
import { generateFixture } from './server/fixture.ts';

/* 원천은 숫자를 문자열로 주기도 한다 → 계약이 숫자로 정규화한다 */
const rows = sample.array().parse([
  { month: '2026-02', target: '200', actual: '150' },
  { month: '2026-01', target: 100, actual: 120 },
  { month: '2026-03', target: '0', actual: '' },
]);

describe('실적 KPI 계산', () => {
  test('달성률: 목표가 0 이거나 값이 없으면 null', () => {
    expect(achievement(120, 100)).toBe(120);
    expect(achievement(1, 3)).toBe(33.3);
    expect(achievement(10, 0)).toBeNull();
    expect(achievement(null, 100)).toBeNull();
  });

  test('누계·최근월·달성 달 수', () => {
    const s = summarize(rows);
    expect(s.rows.map((r) => r.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect([s.target, s.actual, s.rate]).toEqual([300, 270, 90]);
    expect(s.rows[1].gap).toBe(-50);
    expect(s.latest?.month).toBe('2026-03');
    expect(s.previous?.actual).toBe(150);
    expect(s.achieved).toBe(1);
  });

  test('빈 데이터', () => {
    const s = summarize([]);
    expect([s.target, s.actual, s.rate, s.latest, s.achieved]).toEqual([0, 0, null, null, 0]);
  });

  test('그래프 점은 빈 값을 뺀다', () => {
    expect(series(summarize(rows).rows, 'actual')).toEqual([
      ['2026-01', 120],
      ['2026-02', 150],
    ]);
  });

  test('가상 데이터는 계약을 지키고 항상 같다', () => {
    const fixture = generateFixture();
    expect(sample.array().parse(fixture.sample)).toHaveLength(12);
    expect(generateFixture()).toEqual(fixture);
  });
});
