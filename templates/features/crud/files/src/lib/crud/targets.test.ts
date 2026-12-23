import { describe, expect, test } from 'vitest';
import {
  atMostTwoDecimals,
  canEdit,
  currentMonth,
  decideSave,
  emptyToNull,
  pickMonth,
  targetSchema,
  toNumeric,
} from './targets.ts';

const valid = { month: '2026-03', target: 1200.5, note: '  상반기 조정 ', version: 2 };

describe('targetSchema', () => {
  test('올바른 값은 통과하고 메모 앞뒤 공백을 지운다', () => {
    const result = targetSchema.safeParse(valid);
    expect(result.success).toBe(true);
    expect(result.data?.note).toBe('상반기 조정');
  });

  test.each([
    ['월 형식', { month: '2026-3' }],
    ['13월', { month: '2026-13' }],
    ['음수 목표', { target: -1 }],
    ['소수 세 자리', { target: 1.005 }],
    ['너무 큰 목표', { target: 1e13 }],
    ['숫자 아님', { target: Number.NaN }],
    ['긴 메모', { note: 'a'.repeat(201) }],
    ['음수 버전', { version: -1 }],
    ['소수 버전', { version: 1.5 }],
  ])('%s 는 거부한다', (_, patch) => {
    expect(targetSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe('decideSave (버전 확인)', () => {
  test('행이 없고 버전 0 이면 새로 만든다', () => {
    expect(decideSave(undefined, 0)).toEqual({ kind: 'insert' });
  });
  test('같은 버전이면 고친다', () => {
    expect(decideSave(3, 3)).toEqual({ kind: 'update', expectedVersion: 3 });
  });
  test('다른 사람이 먼저 고쳤으면 충돌', () => {
    expect(decideSave(4, 3)).toEqual({ kind: 'conflict', currentVersion: 4 });
  });
  test('읽은 뒤 다른 사람이 새로 만들었으면 충돌', () => {
    expect(decideSave(1, 0)).toEqual({ kind: 'conflict', currentVersion: 1 });
  });
  test('읽은 뒤 행이 지워졌으면 충돌', () => {
    expect(decideSave(undefined, 2)).toEqual({ kind: 'conflict', currentVersion: null });
  });
});

describe('canEdit', () => {
  test('기본은 관리자만', () => {
    expect(canEdit({ role: 'admin' })).toBe(true);
    expect(canEdit({ role: 'user' })).toBe(false);
    expect(canEdit(undefined)).toBe(false);
  });
});

describe('도우미', () => {
  test('소수점 두 자리 판정', () => {
    expect(atMostTwoDecimals(1.1)).toBe(true);
    expect(atMostTwoDecimals(0.29)).toBe(true);
    expect(atMostTwoDecimals(1.234)).toBe(false);
  });
  test('numeric 문자열', () => {
    expect(toNumeric(1200.5)).toBe('1200.50');
  });
  test('빈 메모는 null', () => {
    expect(emptyToNull('  ')).toBeNull();
    expect(emptyToNull(' a ')).toBe('a');
  });
  test('이번 달과 ?month= 선택', () => {
    expect(currentMonth(new Date(2026, 0, 31))).toBe('2026-01');
    expect(pickMonth('2026-11', '2026-01')).toBe('2026-11');
    expect(pickMonth('2026-11-01', '2026-01')).toBe('2026-01');
    expect(pickMonth(null, '2026-01')).toBe('2026-01');
  });
});
