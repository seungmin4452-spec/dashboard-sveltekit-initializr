<!-- 예시 화면 "월별 실적 표": @wiax/dashboard-grid 의 Grid(정렬·검색·페이지 나누기). 업무 표로 바꿔 쓴다 -->
<script lang="ts">
  import Grid from '@wiax/dashboard-grid/Grid.svelte';
  import type { GridColumn } from '@wiax/dashboard-grid/grid';
  import { fmt } from '@wiax/dashboard-ui/format';
  import type { MonthRow } from '#lib/model.ts';

  let { data } = $props();

  const pctText = (value: unknown) => (typeof value === 'number' ? `${fmt(value)}%` : '–');
  const below = (value: unknown, limit: number) => (typeof value === 'number' && value < limit ? 'bad' : undefined);

  /* 열 정의: key 는 행의 필드, type 'number' 는 오른쪽 정렬·숫자 정렬. format 을 주면 표시와 검색에 그 문자열을 쓴다 */
  const columns: GridColumn<MonthRow>[] = [
    { key: 'month', header: '기준월' },
    { key: 'target', header: '목표', type: 'number', format: fmt },
    { key: 'actual', header: '실적', type: 'number', format: fmt },
    { key: 'gap', header: '차이', type: 'number', format: fmt, cellClass: (v) => below(v, 0) },
    { key: 'rate', header: '달성률', type: 'number', format: pctText, cellClass: (v) => below(v, 100) },
  ];
</script>

<main class="starter">
  <header>
    <h1>__DASH_NAME__ · 월별 실적 표</h1>
    <span class="note">{data.origin} · {data.updated.slice(0, 16).replace('T', ' ')}</span>
  </header>

  <section>
    <Grid
      rows={data.rows}
      {columns}
      caption="월별 목표 대비 실적"
      pageSize={6}
      sort={[{ id: 'month', desc: true }]}
      rowKey={(row) => row.month}
    />
  </section>
</main>

<style>
  /* 공통 스타일(@wiax/dashboard-ui/styles.css)은 왼쪽 메뉴가 있는 화면 기준이다. 예시는 메뉴 없이 쓴다 */
  :global(body) {
    overflow: auto;
  }
  .starter {
    margin: 0 auto;
    max-width: 1200px;
    height: auto;
    overflow: visible;
    scroll-snap-type: none;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: auto;
  }
  section {
    background: var(--panel, #fff);
    padding: 12px 14px;
  }
</style>
