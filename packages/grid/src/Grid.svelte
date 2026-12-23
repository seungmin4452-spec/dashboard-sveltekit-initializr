<!--
  대시보드 표. 열 정의만 넘기면 정렬(머리글 버튼) · 전역 검색 · 페이지 나누기 · 빈 상태를 그린다.
  상태와 계산은 TanStack Table(@tanstack/svelte-table, Svelte 5 runes)이 맡고, 표시 규칙은 grid.ts 의 순수 함수다.
-->
<script lang="ts" generics="T extends RowData">
  import { createTable } from '@tanstack/svelte-table';
  import { untrack } from 'svelte';
  import {
    ariaSort,
    cellAlign,
    cellValue,
    formatCell,
    gridTableOptions,
    pageInfo,
    pageSummary,
    searchFn,
    sortHint,
    toColumnDefs,
    type GridColumn,
    type GridSort,
    type RowData,
  } from './grid.js';

  interface Props {
    /** 표에 넣을 행 (계약 검증을 마친 데이터) */
    rows: readonly T[];
    /** 열 정의 */
    columns: readonly GridColumn<T>[];
    /** 표 이름. 화면에는 숨기고 화면 낭독기가 읽는다(`<caption>`) */
    caption: string;
    /** 한 페이지 행 수 (기본 10, 처음 값만 쓴다) */
    pageSize?: number;
    /** 처음 정렬 (처음 값만 쓴다) */
    sort?: GridSort[];
    /** 검색 입력을 보일지 (기본 true) */
    search?: boolean;
    /** 검색 입력 라벨 */
    searchLabel?: string;
    /** 행이 하나도 없을 때 문구 */
    empty?: string;
    /** 검색 결과가 없을 때 문구 */
    noMatch?: string;
    /** 행 id (기본: 행 순번). 행이 바뀌어도 같은 행을 알아보게 하려면 넘긴다 */
    rowKey?: (row: T, index: number) => string;
  }

  let {
    rows,
    columns,
    caption,
    pageSize,
    sort,
    search = true,
    searchLabel = '표 검색',
    empty = '표시할 데이터가 없습니다.',
    noMatch = '검색 결과가 없습니다.',
    rowKey,
  }: Props = $props();

  // 페이지 크기·처음 정렬은 처음 값만 쓴다. 열·행은 바뀌면 따라간다.
  const initial = untrack(() => gridTableOptions(columns, { pageSize, sort }));
  const defs = $derived(toColumnDefs(columns));
  const filterFn = $derived(searchFn(columns));
  const data = $derived(rows as T[]);

  const table = createTable({
    ...initial,
    get columns() {
      return defs;
    },
    get globalFilterFn() {
      return filterFn;
    },
    get data() {
      return data;
    },
    getRowId: (row: T, index: number) => (rowKey ? rowKey(row, index) : String(index)),
  });

  /* 정렬 상태 (템플릿에서 읽으면 Svelte 가 변화를 추적한다) */
  const canSort = (key: string) => table.getColumn(key)?.getCanSort() ?? false;
  const sorted = (key: string) => table.getColumn(key)?.getIsSorted() ?? false;
  const nextSort = (key: string) => table.getColumn(key)?.getNextSortingOrder() ?? false;
  const toggle = (key: string) => table.getColumn(key)?.toggleSorting(undefined, false);
  /* 검색어가 바뀌면 바로 첫 페이지로 (TanStack 자동 초기화는 다음 마이크로태스크라 한 번 빈 페이지가 보일 수 있다) */
  const onSearch = (value: string) => {
    table.setGlobalFilter(value);
    table.setPageIndex(0);
  };
  const marks = { asc: '▲', desc: '▼', none: '↕' } as const;

  const uid = $props.id();
  const query = $derived((table.atoms.globalFilter.get() as string | undefined) ?? '');
  const pagination = $derived(table.atoms.pagination.get());
  const matched = $derived(table.getFilteredRowModel().rows.length);
  const info = $derived(pageInfo(pagination.pageIndex, pagination.pageSize, matched));
  const pageRows = $derived(table.getRowModel().rows);
  const message = $derived(rows.length === 0 ? empty : matched === 0 ? noMatch : '');
</script>

<div class="grid">
  {#if search}
    <div class="grid-tools">
      <label for="{uid}-q">{searchLabel}</label>
      <input
        id="{uid}-q"
        type="search"
        autocomplete="off"
        value={query}
        oninput={(e) => onSearch(e.currentTarget.value)}
      />
    </div>
  {/if}

  <div class="grid-scroll">
    <table>
      <caption class="sr-only">{caption}</caption>
      <thead>
        <tr>
          {#each columns as column (column.key)}
            {#if canSort(column.key)}
              <th scope="col" class={cellAlign(column)} aria-sort={ariaSort(sorted(column.key))}>
                <button type="button" class={{ sorted: sorted(column.key) }} onclick={() => toggle(column.key)}>
                  {column.header}<span class="mark" aria-hidden="true">{marks[sorted(column.key) || 'none']}</span
                  ><span class="sr-only">, {sortHint(nextSort(column.key))}</span>
                </button>
              </th>
            {:else}
              <th scope="col" class={cellAlign(column)}>{column.header}</th>
            {/if}
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each pageRows as row (row.id)}
          <tr>
            {#each columns as column (column.key)}
              <td class={[cellAlign(column), column.cellClass?.(cellValue(column, row.original), row.original)]}>
                {formatCell(column, row.original)}
              </td>
            {/each}
          </tr>
        {:else}
          <tr>
            <td class="grid-empty" colspan={columns.length}>{message}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="grid-foot">
    <p role="status" aria-live="polite">{query ? `검색 결과 ${pageSummary(info)}` : pageSummary(info)}</p>
    {#if info.pageCount > 1}
      <nav aria-label="{caption} 페이지">
        <button type="button" onclick={() => table.firstPage()} disabled={!table.getCanPreviousPage()} aria-label="첫 페이지">«</button>
        <button type="button" onclick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} aria-label="이전 페이지">‹</button>
        <span aria-current="page">{info.page} / {info.pageCount}</span>
        <button type="button" onclick={() => table.nextPage()} disabled={!table.getCanNextPage()} aria-label="다음 페이지">›</button>
        <button type="button" onclick={() => table.lastPage()} disabled={!table.getCanNextPage()} aria-label="마지막 페이지">»</button>
      </nav>
    {/if}
  </div>
</div>

<style>
  /* @wiax/dashboard-ui/styles.css 의 표 스타일 위에 얹는다. 색은 ui 테마 변수(--blue, --muted)를 쓴다 */
  .grid {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .grid-tools {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    font-size: 13px;
    color: var(--muted, #64748b);
  }
  .grid-tools input {
    width: min(240px, 100%);
    font-weight: 400;
  }
  .grid-scroll {
    overflow: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 0 10px;
    height: 34px;
  }
  th button {
    width: 100%;
    height: 100%;
    font-weight: inherit;
    color: inherit;
    text-align: inherit;
    white-space: nowrap;
  }
  th button:focus-visible,
  .grid-foot button:focus-visible {
    outline: 2px solid var(--blue, #245ac6);
    outline-offset: -2px;
  }
  .mark {
    margin-left: 4px;
    font-size: 10px;
    opacity: 0.45;
  }
  .sorted .mark {
    opacity: 1;
  }
  .left {
    text-align: left;
  }
  .center {
    text-align: center;
  }
  .right {
    text-align: right;
  }
  td.grid-empty {
    text-align: center;
    color: var(--muted, #64748b);
    font-weight: 400;
    height: 72px;
  }
  .grid-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--muted, #64748b);
  }
  .grid-foot nav {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .grid-foot nav button {
    min-width: 28px;
    height: 28px;
    border: 1px solid #d7dee9;
    border-radius: 5px;
    background: #fff;
    color: var(--blue, #245ac6);
    font-weight: bold;
  }
  .grid-foot nav button:disabled {
    color: #b5bfcc;
    cursor: default;
    filter: none;
  }
  .grid-foot nav span {
    padding: 0 6px;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
