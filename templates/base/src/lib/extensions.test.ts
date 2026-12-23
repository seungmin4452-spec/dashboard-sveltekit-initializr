import { describe, expect, test } from 'vitest';
import { firstResult, inOrder, navItems, ordered, withHome } from './extensions.ts';

describe('확장 지점 합치기', () => {
  test('파일 이름 순', () => {
    expect(ordered({ './h/20-auth.ts': 'b', './h/10-log.ts': 'a', './h/30-x.ts': 'c' })).toEqual(['a', 'b', 'c']);
  });

  test('handleError: 모두 호출하고 처음으로 돌려준 값을 쓴다', async () => {
    const calls: string[] = [];
    const combined = firstResult<(input: number) => Promise<{ message: string } | void>>([
      async () => void calls.push('a'),
      undefined,
      async (n) => (calls.push('b'), { message: `b${n}` }),
      async () => (calls.push('c'), { message: 'c' }),
    ]);
    expect(await combined?.(1)).toEqual({ message: 'b1' });
    expect(calls).toEqual(['a', 'b', 'c']);
  });

  test('모듈이 없으면 undefined (SvelteKit 기본 동작)', () => {
    expect(firstResult([])).toBeUndefined();
    expect(firstResult([undefined])).toBeUndefined();
    expect(inOrder([])).toBeUndefined();
  });

  test('init: 순서대로 await', async () => {
    const calls: number[] = [];
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await inOrder([async () => (await wait(10), calls.push(1)), undefined, () => calls.push(2)])?.();
    expect(calls).toEqual([1, 2]);
  });

  test('메뉴: default 가 있는 것만 order 순', () => {
    const items = navItems({
      './nav/b.ts': { default: { label: 'B', path: '/b', order: 20 } },
      './nav/a.ts': { default: { label: 'A', path: '/a', order: 30 } },
      './nav/c.ts': {},
      './nav/d.ts': { default: { label: 'D', path: '/d', order: 20 } },
    });
    expect(items.map((i) => i.label)).toEqual(['B', 'D', 'A']);
  });

  test('홈 링크: 항목이 있으면 맨 앞에 붙인다', () => {
    const items = withHome([{ label: '표', path: '/grid', order: 50 }]);
    expect(items.map((i) => [i.label, i.path])).toEqual([
      ['홈', '/'],
      ['표', '/grid'],
    ]);
  });

  test('홈 링크: 이미 / 항목이 있으면 중복하지 않는다', () => {
    const items = withHome([
      { label: 'A', path: '/a', order: 10 },
      { label: '처음', path: '/', order: 20 },
    ]);
    expect(items.map((i) => i.label)).toEqual(['A', '처음']);
  });

  test('홈 링크: 항목이 없으면 빈 메뉴', () => {
    expect(withHome([])).toEqual([]);
    expect(withHome(navItems({ './nav/c.ts': {} }))).toEqual([]);
  });
});
