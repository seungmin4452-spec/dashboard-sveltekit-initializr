import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test } from 'vitest';
import Grid from '../src/Grid.svelte';
import type { GridColumn } from '../src/grid.ts';

interface Row {
  name: string;
  amount: number | null;
}
const columns: GridColumn<Row>[] = [
  { key: 'name', header: '이름' },
  { key: 'amount', header: '금액', type: 'number' },
];
const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({ name: `품목${i + 1}`, amount: i === 0 ? null : i * 100 }));

let app: Record<string, unknown> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = '';
});

const firstCells = () => [...document.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')?.textContent?.trim());
const status = () => document.querySelector('[role="status"]')?.textContent?.trim();

test('브라우저: 정렬 버튼 · 검색 · 페이지 이동이 화면에 반영된다', () => {
  app = mount(Grid<Row>, { target: document.body, props: { rows, columns, caption: '품목', pageSize: 5 } });
  // 브라우저처럼 마운트 직후 effect(상태 구독)를 먼저 실행한다
  flushSync();
  expect(firstCells()).toEqual(['품목1', '품목2', '품목3', '품목4', '품목5']);
  expect(status()).toBe('1–5 / 12행');

  // 숫자 열: 처음 누르면 큰 값부터, 빈 값은 맨 뒤
  const [nameTh, amountTh] = [...document.querySelectorAll('th')];
  amountTh.querySelector('button')!.click();
  flushSync();
  expect(amountTh.getAttribute('aria-sort')).toBe('descending');
  expect(nameTh.getAttribute('aria-sort')).toBe('none');
  expect(firstCells()[0]).toBe('품목12');

  // 다음 페이지
  (document.querySelector('[aria-label="다음 페이지"]') as HTMLButtonElement).click();
  flushSync();
  expect(status()).toBe('6–10 / 12행');
  expect(document.querySelector('[aria-current="page"]')?.textContent).toBe('2 / 3');

  // 검색하면 첫 페이지로
  const input = document.querySelector('input[type="search"]') as HTMLInputElement;
  input.value = '품목1';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  expect(status()).toBe('검색 결과 1–4 / 4행');
  // 금액 내림차순 유지, 빈 값(품목1)은 맨 뒤
  expect(firstCells()).toEqual(['품목12', '품목11', '품목10', '품목1']);
  expect(document.querySelector('[aria-label="다음 페이지"]')).toBeNull();

  // 결과 없음
  input.value = '없는값';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  expect(document.querySelector('td.grid-empty')?.textContent).toBe('검색 결과가 없습니다.');
});

test('브라우저: 행이 바뀌면 표가 따라간다', () => {
  const props = $state({ rows: [] as Row[], columns, caption: '품목' });
  app = mount(Grid<Row>, { target: document.body, props });
  flushSync();
  expect(document.querySelector('td.grid-empty')?.textContent).toBe('표시할 데이터가 없습니다.');
  props.rows = rows.slice(0, 2);
  flushSync();
  expect(firstCells()).toEqual(['품목1', '품목2']);
});
