import { expect, test } from 'vitest';
import { datePlus, fmt, pct, sum, unique } from '../src/format.ts';

test('빈 값과 숫자 형식', () => {
  expect(fmt(null)).toBe('–');
  expect(fmt(Number.NaN)).toBe('–');
  expect(fmt(1234.567)).toBe('1,234.57');
  expect(pct(1, 0)).toBe('–');
  expect(pct(1, 4)).toBe('25%');
});

test('합계·고유값·날짜', () => {
  const rows = [{ bu: '서부BU', ton: 2 }, { bu: '이천BU', ton: null }, { bu: '서부BU', ton: 3 }];
  expect(sum(rows, 'ton')).toBe(5);
  expect(unique(rows, 'bu')).toEqual(['서부BU', '이천BU']);
  expect(datePlus('2026-11-28', 6)).toBe('2026-12-04');
});
