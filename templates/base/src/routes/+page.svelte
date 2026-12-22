<!-- 예시 화면 "실적 KPI": KPI 카드 + 추이 그래프 + 월별 표. 업무 화면으로 바꿔 쓴다 -->
<script lang="ts">
  import Delta from '@wiax/dashboard-ui/Delta.svelte';
  import LinePlot from '@wiax/dashboard-ui/LinePlot.svelte';
  import { fmt } from '@wiax/dashboard-ui/format';
  import { series, summarize } from '#lib/model.ts';

  let { data } = $props();
  const s = $derived(summarize(data.rows));
  const pctText = (value: number | null) => (value == null ? '–' : `${fmt(value)}%`);
</script>

<main class="starter">
  <header>
    <h1>__DASH_NAME__ · 실적 KPI</h1>
    <span class="note">{data.origin} · {data.updated.slice(0, 16).replace('T', ' ')}</span>
  </header>

  <div class="cards">
    <section>
      <div class="khead">누계 목표</div>
      <div class="kpi">{fmt(s.target)}</div>
    </section>
    <section>
      <div class="khead">누계 실적</div>
      <div class="kpi">{fmt(s.actual)} <small><Delta value={s.actual} base={s.target} /></small></div>
    </section>
    <section>
      <div class="khead">누계 달성률</div>
      <div class="kpi">{pctText(s.rate)}</div>
    </section>
    <section>
      <div class="khead">최근월 실적 {s.latest?.month ?? ''}</div>
      <div class="kpi">{fmt(s.latest?.actual)} <small>전월 대비 <Delta value={s.latest?.actual} base={s.previous?.actual} /></small></div>
    </section>
  </div>

  <section>
    <div class="line">월별 실적 추이</div>
    <div class="chart"><LinePlot points={series(s.rows, 'actual')} labelFrom={5} /></div>
  </section>

  <section class="scroll">
    <div class="line">월별 목표 대비 실적 · 달성 {s.achieved}/{s.rows.length}개월</div>
    <table>
      <thead>
        <tr><th>기준월</th><th>목표</th><th>실적</th><th>차이</th><th>달성률</th></tr>
      </thead>
      <tbody>
        {#each s.rows as r (r.month)}
          <tr>
            <td>{r.month}</td>
            <td>{fmt(r.target)}</td>
            <td>{fmt(r.actual)}</td>
            <td><Delta value={r.actual} base={r.target} /></td>
            <td class={{ bad: r.rate != null && r.rate < 100 }}>{pctText(r.rate)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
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
  .line {
    display: flex;
    align-items: center;
    padding: 0;
    font-weight: 600;
  }
  .chart {
    height: 220px;
    display: flex;
  }
  td,
  th {
    padding: 0 10px;
    height: 34px;
  }
</style>
