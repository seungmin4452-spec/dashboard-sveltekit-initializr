/**
 * 표(Grid) 규칙. 열 정의 → TanStack Table 옵션, 표시 형식, 정렬 비교, 검색, 페이지 계산을
 * 순수 함수로 둔다. Grid.svelte 는 이 옵션으로 표를 만들고 결과를 그리기만 한다.
 */
import {
  columnFilteringFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  type CellData,
  type Column,
  type ColumnDef,
  type FilterFn,
  type Row,
  type RowData,
  type SortFn,
  type TableFeatures,
} from '@tanstack/table-core';

/** 표 기능: 정렬 → 전역 검색 → 페이지 나누기 (모두 브라우저/서버 메모리에서 처리) */
export const gridFeatures = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

export type GridFeatures = typeof gridFeatures;
export type { RowData };

/** 열 하나 */
export interface GridColumn<T> {
  /** 행 객체의 키. 열 id 로도 쓴다 */
  key: Extract<keyof T, string>;
  /** 머리글 */
  header: string;
  /** number: 오른쪽 정렬·숫자 비교·기본 숫자 형식(천 단위 쉼표, 소수 2자리까지). 기본 text */
  type?: 'text' | 'number';
  /**
   * 셀 표시 문자열. 없으면 type 에 맞는 기본 형식(빈 값은 "–").
   * 예: `@wiax/dashboard-ui/format` 의 `fmt` 를 그대로 넘길 수 있다. 검색도 이 문자열을 본다.
   */
  format?(value: unknown, row: T): string;
  /** 셀에 붙일 class (예: 목표 미달이면 'bad'). 값이 없으면 붙이지 않는다 */
  cellClass?(value: unknown, row: T): string | undefined;
  /** 정렬 가능 여부 (기본 true) */
  sortable?: boolean;
  /** 전역 검색 대상 여부 (기본 true) */
  searchable?: boolean;
  /** 정렬 방향을 지정하지 않으면 number 는 오른쪽, 그 밖은 왼쪽 */
  align?: 'left' | 'center' | 'right';
}

export interface GridSort {
  /** 열 key */
  id: string;
  /** 내림차순이면 true */
  desc: boolean;
}

export interface GridOptions {
  /** 한 페이지 행 수 (기본 10) */
  pageSize?: number;
  /** 처음 정렬 */
  sort?: GridSort[];
}

export const DEFAULT_PAGE_SIZE = 10;
/** 빈 값 표시 (`@wiax/dashboard-ui/format` 과 같은 기호) */
export const EMPTY_MARK = '–';

/** null · undefined · 빈 문자열 · NaN 은 빈 값 */
export function isEmpty(value: unknown): boolean {
  return value == null || value === '' || (typeof value === 'number' && Number.isNaN(value));
}

/** 기본 숫자 형식: 천 단위 쉼표, 소수 2자리까지, 빈 값·무한대는 "–" (`@wiax/dashboard-ui/format` 의 `fmt` 와 같은 결과) */
export function formatNumber(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : EMPTY_MARK;
}

/** 셀 값 */
export function cellValue<T>(column: GridColumn<T>, row: T): unknown {
  return row[column.key];
}

/** 셀 표시 문자열 */
export function formatCell<T>(column: GridColumn<T>, row: T): string {
  const value = cellValue(column, row);
  if (column.format) return column.format(value, row);
  if (column.type === 'number') return formatNumber(value);
  return isEmpty(value) ? EMPTY_MARK : String(value);
}

/** 셀 정렬 방향 */
export function cellAlign<T>(column: GridColumn<T>): 'left' | 'center' | 'right' {
  return column.align ?? (column.type === 'number' ? 'right' : 'left');
}

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

/**
 * 오름차순 비교. 둘 다 숫자면 크기로, 아니면 한국어 순서(숫자 부분은 숫자로: "2월" < "10월").
 * 빈 값은 비교 전에 걸러서 방향과 상관없이 항상 맨 뒤로 보낸다(열 정의의 sortUndefined: 'last').
 */
export function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  return collator.compare(String(a), String(b));
}

/** 검색어 정리: 유니코드 정규화(NFC) · 앞뒤 공백 제거 · 소문자 */
export function normalizeSearch(query: unknown): string {
  return typeof query === 'string' ? query.normalize('NFC').trim().toLocaleLowerCase('ko') : '';
}

/** 정리된 검색어가 후보 문자열 중 하나에 들어 있으면 true. 검색어가 비면 언제나 true */
export function matchesSearch(candidates: readonly string[], normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return candidates.some((text) => text.normalize('NFC').toLocaleLowerCase('ko').includes(normalizedQuery));
}

/** 셀에서 검색하는 문자열: 표시 문자열과 원래 값(예: "1,234" 와 "1234" 모두 찾힘) */
export function searchTexts<T>(column: GridColumn<T>, row: T): string[] {
  const value = cellValue(column, row);
  const shown = formatCell(column, row);
  return isEmpty(value) || String(value) === shown ? [shown] : [shown, String(value)];
}

/** 머리글 th 의 aria-sort 값 */
export function ariaSort(direction: false | 'asc' | 'desc'): 'ascending' | 'descending' | 'none' {
  return direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none';
}

/** 정렬 버튼이 누르면 할 일을 읽어 주는 설명 */
export function sortHint(next: false | 'asc' | 'desc'): string {
  return next === 'asc' ? '오름차순으로 정렬' : next === 'desc' ? '내림차순으로 정렬' : '정렬 해제';
}

export interface PageInfo {
  /** 1부터 시작하는 현재 페이지 (행이 없어도 1) */
  page: number;
  /** 전체 페이지 수 (행이 없어도 1) */
  pageCount: number;
  /** 이 페이지 첫 행·마지막 행 번호(1부터). 행이 없으면 0 */
  from: number;
  to: number;
  /** 검색 후 전체 행 수 */
  total: number;
}

/** 페이지 계산. 범위를 벗어난 pageIndex 는 마지막 페이지로 맞춘다 */
export function pageInfo(pageIndex: number, pageSize: number, total: number): PageInfo {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const count = Math.max(0, Math.floor(total) || 0);
  const pageCount = Math.max(1, Math.ceil(count / size));
  const index = Math.min(Math.max(0, Math.floor(pageIndex) || 0), pageCount - 1);
  return {
    page: index + 1,
    pageCount,
    from: count ? index * size + 1 : 0,
    to: Math.min(count, (index + 1) * size),
    total: count,
  };
}

/** 표 아래 요약 문구. 예: "11–20 / 24행" */
export function pageSummary(info: PageInfo): string {
  return info.total ? `${info.from}–${info.to} / ${info.total}행` : '0행';
}

/** 열 정의 → TanStack 열 정의 */
export function toColumnDefs<T extends RowData>(columns: readonly GridColumn<T>[]): ColumnDef<GridFeatures, T, unknown>[] {
  const sortFn: SortFn<GridFeatures, T> = (a, b, id) => compareValues(a.getValue(id), b.getValue(id));
  return columns.map((column) => ({
    id: column.key,
    header: column.header,
    // 빈 값은 undefined 로 바꿔 sortUndefined: 'last' 가 적용되게 한다
    accessorFn: (row: T) => {
      const value = cellValue(column, row);
      return isEmpty(value) ? undefined : value;
    },
    enableSorting: column.sortable !== false,
    enableGlobalFilter: column.searchable !== false,
    sortFn,
    sortUndefined: 'last' as const,
    // 숫자 열은 처음 누르면 큰 값부터
    sortDescFirst: column.type === 'number',
  }));
}

/** 전역 검색 함수: 열의 표시 문자열과 원래 값에서 찾는다 */
export function searchFn<T extends RowData>(columns: readonly GridColumn<T>[]): FilterFn<GridFeatures, T> {
  const byId = new Map(columns.map((column) => [column.key as string, column]));
  const fn: FilterFn<GridFeatures, T> = (row: Row<GridFeatures, T>, columnId: string, query: string) => {
    const column = byId.get(columnId);
    return !!column && matchesSearch(searchTexts(column, row.original), query);
  };
  fn.resolveFilterValue = (value) => normalizeSearch(value);
  fn.autoRemove = (value) => !normalizeSearch(value);
  return fn;
}

/**
 * 표 옵션(데이터 제외). Svelte 는 `createTable({ ...gridTableOptions(columns), get data() { … } })`,
 * 프레임워크 없이 쓸 때는 table-core 의 `constructTable` 에 reactivity 기능과 함께 넘긴다.
 */
export function gridTableOptions<T extends RowData>(columns: readonly GridColumn<T>[], options: GridOptions = {}) {
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE);
  return {
    features: gridFeatures,
    columns: toColumnDefs(columns),
    globalFilterFn: searchFn(columns),
    getColumnCanGlobalFilter: <F extends TableFeatures, D extends RowData, V extends CellData = CellData>(
      column: Column<F, D, V>,
    ) => (column.columnDef as { enableGlobalFilter?: boolean }).enableGlobalFilter !== false,
    enableSortingRemoval: true,
    initialState: {
      sorting: (options.sort ?? []).map((s) => ({ id: s.id, desc: s.desc })),
      globalFilter: '',
      pagination: { pageIndex: 0, pageSize },
    },
  };
}
