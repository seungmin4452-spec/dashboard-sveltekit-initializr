import { constructTable } from '@tanstack/table-core';
import { storeReactivityBindings } from '@tanstack/table-core/store-reactivity-bindings';
import { describe, expect, test } from 'vitest';
import {
  ariaSort,
  cellAlign,
  compareValues,
  formatCell,
  formatNumber,
  gridFeatures,
  gridTableOptions,
  matchesSearch,
  normalizeSearch,
  pageInfo,
  pageSummary,
  searchTexts,
  sortHint,
  type GridColumn,
  type GridOptions,
} from '../src/grid.ts';

interface Item {
  name: string;
  team: string | null;
  amount: number | null;
}

const columns: GridColumn<Item>[] = [
  { key: 'name', header: '이름' },
  { key: 'team', header: '팀' },
  { key: 'amount', header: '금액', type: 'number' },
];

const items: Item[] = [
  { name: '10월', team: '영업', amount: 1200.5 },
  { name: '2월', team: '생산', amount: null },
  { name: '1월', team: null, amount: 30 },
  { name: 'Alpha', team: '영업', amount: 4000 },
  { name: 'beta', team: '품질', amount: -5 },
];

// table-core 단독 사용: Svelte 대신 store 기반 reactivity 를 넣는다 (Svelte 는 createTable 이 넣는다)
const withStore = { ...gridFeatures, coreReactivityFeature: storeReactivityBindings() } as typeof gridFeatures;

/** 프레임워크 없이 같은 옵션으로 표를 만든다 (Grid.svelte 와 같은 정렬·검색·페이지 규칙) */
function headless(rows: Item[], options?: GridOptions) {
  return constructTable({
    ...gridTableOptions(columns, options),
    features: withStore,
    data: rows,
  });
}
const names = (table: ReturnType<typeof headless>) => table.getRowModel().rows.map((r) => r.original.name);

describe('표시 형식', () => {
  test('숫자: 천 단위 쉼표 · 소수 2자리 · 빈 값 –', () => {
    expect(formatNumber(1234.567)).toBe('1,234.57');
    expect(formatNumber(null)).toBe('–');
    expect(formatNumber(Number.NaN)).toBe('–');
    expect(formatNumber(Infinity)).toBe('–');
    expect(formatNumber('12')).toBe('–');
  });

  test('열 형식: 기본 · 숫자 · 사용자 format', () => {
    expect(formatCell(columns[0], items[0])).toBe('10월');
    expect(formatCell(columns[1], items[2])).toBe('–');
    expect(formatCell(columns[2], items[0])).toBe('1,200.5');
    expect(formatCell(columns[2], items[1])).toBe('–');
    const pct: GridColumn<Item> = { key: 'amount', header: '%', type: 'number', format: (v) => (v == null ? '–' : `${v}%`) };
    expect(formatCell(pct, items[2])).toBe('30%');
  });

  test('정렬 방향: number 는 오른쪽, 지정하면 그 값', () => {
    expect(cellAlign(columns[0])).toBe('left');
    expect(cellAlign(columns[2])).toBe('right');
    expect(cellAlign({ ...columns[0], align: 'center' })).toBe('center');
  });
});

describe('순수 규칙', () => {
  test('비교: 숫자는 크기, 문자는 한국어·숫자 인식 순서', () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues(10, 2)).toBeGreaterThan(0);
    expect(compareValues(3, 3)).toBe(0);
    expect(compareValues('2월', '10월')).toBeLessThan(0);
    expect(compareValues('가', '나')).toBeLessThan(0);
    expect(compareValues('alpha', 'Beta')).toBeLessThan(0);
  });

  test('검색어 정리와 포함 검사', () => {
    expect(normalizeSearch('  AbC ')).toBe('abc');
    expect(normalizeSearch(undefined)).toBe('');
    // 분해형 한글(NFD)도 완성형 검색어로 찾는다
    expect(matchesSearch(['영업'.normalize('NFD')], normalizeSearch('영업'))).toBe(true);
    expect(matchesSearch(['Alpha'], 'alp')).toBe(true);
    expect(matchesSearch(['Alpha'], 'zz')).toBe(false);
    expect(matchesSearch([], '')).toBe(true);
  });

  test('검색 대상 문자열: 표시값과 원래 값', () => {
    expect(searchTexts(columns[2], { name: 'x', team: null, amount: 4000 })).toEqual(['4,000', '4000']);
    expect(searchTexts(columns[0], items[0])).toEqual(['10월']);
    expect(searchTexts(columns[1], items[2])).toEqual(['–']);
  });

  test('aria-sort 와 정렬 안내', () => {
    expect(ariaSort('asc')).toBe('ascending');
    expect(ariaSort('desc')).toBe('descending');
    expect(ariaSort(false)).toBe('none');
    expect(sortHint('asc')).toBe('오름차순으로 정렬');
    expect(sortHint(false)).toBe('정렬 해제');
  });

  test('페이지 계산', () => {
    expect(pageInfo(0, 10, 24)).toEqual({ page: 1, pageCount: 3, from: 1, to: 10, total: 24 });
    expect(pageInfo(2, 10, 24)).toEqual({ page: 3, pageCount: 3, from: 21, to: 24, total: 24 });
    // 범위를 넘으면 마지막 페이지로
    expect(pageInfo(9, 10, 24).page).toBe(3);
    expect(pageInfo(0, 10, 0)).toEqual({ page: 1, pageCount: 1, from: 0, to: 0, total: 0 });
    expect(pageInfo(-1, 0, 5)).toEqual({ page: 1, pageCount: 5, from: 1, to: 1, total: 5 });
    expect(pageSummary(pageInfo(1, 10, 24))).toBe('11–20 / 24행');
    expect(pageSummary(pageInfo(0, 10, 0))).toBe('0행');
  });

  test('옵션: 페이지 크기 기본 10, 잘못된 값은 기본값', () => {
    expect(gridTableOptions(columns).initialState.pagination.pageSize).toBe(10);
    expect(gridTableOptions(columns, { pageSize: 0 }).initialState.pagination.pageSize).toBe(10);
    expect(gridTableOptions(columns, { pageSize: 3 }).initialState.pagination.pageSize).toBe(3);
  });
});

describe('TanStack 표 (headless)', () => {
  test('정렬: 문자 오름차순, 숫자는 처음 누르면 내림차순, 빈 값은 방향과 상관없이 맨 뒤', () => {
    const table = headless(items);
    table.getColumn('name')!.toggleSorting();
    expect(names(table)).toEqual(['1월', '2월', '10월', 'Alpha', 'beta']);

    const amount = table.getColumn('amount')!;
    expect(amount.getNextSortingOrder()).toBe('desc');
    amount.toggleSorting(undefined, false);
    expect(names(table)).toEqual(['Alpha', '10월', '1월', 'beta', '2월']);
    amount.toggleSorting(false, false);
    expect(names(table)).toEqual(['beta', '1월', '10월', 'Alpha', '2월']);
  });

  test('처음 정렬 옵션', () => {
    const table = headless(items, { sort: [{ id: 'amount', desc: true }] });
    expect(names(table)[0]).toBe('Alpha');
    expect(table.getColumn('amount')!.getIsSorted()).toBe('desc');
  });

  test('검색: 대소문자 무시, 표시값·원래 값, 검색 제외 열', () => {
    const table = headless(items);
    table.setGlobalFilter('ALP');
    expect(names(table)).toEqual(['Alpha']);
    table.setGlobalFilter('1,200');
    expect(names(table)).toEqual(['10월']);
    table.setGlobalFilter('4000');
    expect(names(table)).toEqual(['Alpha']);
    table.setGlobalFilter('영업');
    expect(names(table)).toEqual(['10월', 'Alpha']);
    table.setGlobalFilter('  ');
    expect(table.getRowModel().rows).toHaveLength(5);

    const hidden = constructTable({
      ...gridTableOptions<Item>([columns[0], { ...columns[1], searchable: false }]),
      features: withStore,
      data: items,
    });
    hidden.setGlobalFilter('영업');
    expect(hidden.getRowModel().rows).toHaveLength(0);
  });

  test('페이지 나누기와 검색 시 첫 페이지로(자동 초기화는 다음 마이크로태스크)', async () => {
    const rows = Array.from({ length: 23 }, (_, i) => ({ name: `행${i + 1}`, team: i % 2 ? '홀' : '짝', amount: i }));
    const table = headless(rows, { pageSize: 10 });
    expect(table.getPageCount()).toBe(3);
    expect(names(table)[0]).toBe('행1');
    table.lastPage();
    expect(names(table)).toEqual(['행21', '행22', '행23']);
    expect(table.getCanNextPage()).toBe(false);
    table.setGlobalFilter('홀');
    table.getRowModel();
    await Promise.resolve();
    expect(table.atoms.pagination.get().pageIndex).toBe(0);
    expect(table.getFilteredRowModel().rows).toHaveLength(11);
    expect(table.getPageCount()).toBe(2);
  });

  test('정렬 끄기: sortable false 열은 정렬할 수 없다', () => {
    const table = constructTable({
      ...gridTableOptions<Item>([{ ...columns[0], sortable: false }]),
      features: withStore,
      data: items,
    });
    expect(table.getColumn('name')!.getCanSort()).toBe(false);
  });
});
