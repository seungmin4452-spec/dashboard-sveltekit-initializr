<!-- 매출 관리: 매출량 현황(#sHome) · 거래처별 매출(#sClients) -->
<script lang="ts">
  import Delta from '@wiax/dashboard-ui/Delta.svelte';
  import LinePlot from '@wiax/dashboard-ui/LinePlot.svelte';
  import { fmt, pct, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { buckets, inScope, isShort, ISSUES, matchQuery, series, weeklyRows, type Customer, type WeeklyRow } from '#lib/model.ts';
  import ScopeFilters from './ScopeFilters.svelte';

  let { d }: { d: Dash } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const weekly = weeklyRows(m);

  const base = $derived<(Customer | WeeklyRow)[]>(d.sw ? weekly : m.cust);
  const scoped = $derived(base.filter((r) => inScope(r, d.scope)));
  const charts = $derived(m.bu.map((b) => series(m, scoped.filter((r) => r.bu === b), d.sw)));
  const groups = $derived(buckets(scoped, d.level));
  const orgRows = $derived(
    groups.map(([label, rows]) => {
      const n = d.sw ? sum(rows as WeeklyRow[], 'cur') : sum(rows as Customer[], 'ton');
      const p = d.sw
        ? sum(rows as WeeklyRow[], 'prev')
        : (rows as Customer[]).reduce((t, r) => t + (m.previous.get(r.code)?.ton ?? 0), 0);
      const plan = d.sw ? sum(rows as WeeklyRow[], 'pmw') : sum(rows as Customer[], 'ct');
      const last = d.sw ? fmt(sum(rows as WeeklyRow[], 'mtd')) : pct(n, plan);
      return { label, rows, n, p, plan, last };
    }),
  );

  const cases = ['전체', ...ISSUES[2].map((x) => x[0])];
  const clients = $derived(
    m.cust.filter(
      (r) =>
        inScope(d.sw ? { ...r, sp: r.spg } : r, d.scope) &&
        matchQuery(r, d.sQuery) &&
        (!d.sCase || ISSUES[2][d.sCase - 1][1](r)),
    ),
  );
  const cards = $derived([
    ['당월 실적', fmt(sum(clients, 'ton')) + '톤'],
    ['약정 준수율', pct(sum(clients, 'ton'), sum(clients, 'ct'))],
    ['약정 미달', clients.filter(isShort).length + '개소'],
    ['전월 대비 감소', clients.filter((r) => (r.change ?? 0) < 0).length + '개소'],
  ]);

  function openGroup(label: string, rows: (Customer | WeeklyRow)[]) {
    if (d.sw) d.weekly(label, rows as WeeklyRow[]);
    else d.customers(label, rows as Customer[]);
  }
</script>

<div class="page" id="sHome">
  <header>
    <div class="tools"><h1>매출량 현황</h1><small class="when">{d.period}</small></div>
    <div class="tools">
      <button class="link" onclick={() => d.navTo(2, 0)}>매출 중점 현황 ↑</button>
      <button class="btn" onclick={() => d.text('basis')}>산출 기준</button>
      <button class="btn primary" onclick={() => d.navTo(2, 2)}>거래처별 매출 ↓</button>
    </div>
  </header>
  <div id="sCharts">
    {#each charts as points, i (m.bu[i])}
      <section role="button" tabindex="0" onkeydown={(e) => e.key === 'Enter' && d.chart(`${m.bu[i]} · 판매량`, points)} onclick={() => d.chart(`${m.bu[i]} · 판매량`, points)}>
        <div class="khead">{m.bu[i]}<small>　{d.sw ? '최근 10주' : '월별 이력'}</small></div>
        <div class="tools">
          <div><b>{fmt(points.at(-1)?.[1])}</b> 톤</div>
          <small>{d.sw ? '전주' : '전월'} 대비 <Delta value={points.at(-1)?.[1]} base={points.at(-2)?.[1]} /></small>
        </div>
        <LinePlot {points} unit="톤" labelFrom={d.sw ? 5 : 2} />
      </section>
    {/each}
  </div>
  <section class="sBox">
    <div class="line">
      <div class="tools">
        <h2>조직별 실적</h2>
        <div class="seg levels">
          {#each ['BU', '축종', '담당자'] as label, i (label)}<button class={{ on: d.level === i }} onclick={() => (d.level = i)}>{label}</button>{/each}
        </div>
      </div>
      <div class="tools filters"><ScopeFilters {d} rows={base} /></div>
    </div>
    <div id="orgArea" class="sScroll">
      <table id="org">
        <thead>
          <tr>
            {#each ['조직 구분', d.sw ? '전주' : '전월 동일 거래처', d.sw ? '금주' : '당월', '증감', d.sw ? '전월 주평균' : '월 약정', d.sw ? '월 누계' : '약정 준수율'] as h, i (i)}<th>{h}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each orgRows as row (row.label)}
            <tr onclick={() => openGroup(row.label, row.rows)}>
              <td>{row.label}</td><td>{fmt(row.p)}</td><td>{fmt(row.n)}</td><td><Delta value={row.n} base={row.p} /></td>
              <td>{fmt(row.plan)}</td><td>{row.last}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  <footer>
    <span>그래프를 선택하면 기간별 실적을 확인할 수 있습니다.　<span class="delta">+ 증가</span>　<span class="delta bad">- 감소</span></span>
    <button class="link" onclick={() => d.navTo(2, 2)}>02 / 03　거래처별 매출 ↓</button>
  </footer>
</div>

<div class="page" id="sClients">
  <header>
    <div class="tools"><h1>거래처별 매출</h1><small class="when">{m.month} 월 마감</small></div>
    <div class="tools">
      <button class="btn" onclick={() => d.text('basis')}>집계 기준</button>
      <button class="link" onclick={() => d.navTo(2, 1)}>03 / 03　매출량 현황 ↑</button>
    </div>
  </header>
  <div class="cards" id="sCards">
    {#each cards as [label, value] (label)}<article><span class="khead">{label}</span><b>{value}</b><small>{m.month}</small></article>{/each}
  </div>
  <section class="sBox">
    <div class="line">
      <h2 id="scount">{fmt(clients.length)}개소 · 월 마감</h2>
      <div class="tools filters"><ScopeFilters {d} rows={base} /></div>
    </div>
    <div class="line">
      <div class="seg" id="sCases">
        {#each cases as label, i (label)}<button class={{ on: d.sCase === i }} onclick={() => (d.sCase = i)}>{label}</button>{/each}
      </div>
      <div class="tools">
        <input type="search" id="sQuery" placeholder="거래처 · 지역부장 검색" bind:value={d.sQuery} />
        <button class="btn" onclick={d.resetFilters}>초기화</button>
      </div>
    </div>
    <div class="sScroll" id="sView">
      <table id="sTable">
        <thead>
          <tr>{#each ['거래처', 'BU', '담당자', '축종', '월 약정', '전월', '마감 실적', '준수율', '증감', `월중 누계 ${m.meta['누계기준일'] ?? ''}`] as h (h)}<th>{h}</th>{/each}</tr>
        </thead>
        <tbody>
          {#each clients as r (r.id)}
            <tr onclick={() => d.detail(r.id)}>
              <td>{r.name}</td><td>{r.bu}</td><td>{r.mgr_name}</td><td>{r.sp}</td><td>{fmt(r.ct)}</td>
              <td>{fmt(m.previous.get(r.code)?.ton)}</td><td>{fmt(r.ton)}</td><td>{r.ct ? fmt(r.rate) + '%' : '–'}</td>
              <td>{fmt(r.change)}</td><td>{fmt(r.mtd)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <td>합계</td><td></td><td></td><td></td><td>{fmt(sum(clients, 'ct'))}</td><td></td><td>{fmt(sum(clients, 'ton'))}</td>
            <td>{pct(sum(clients, 'ton'), sum(clients, 'ct'))}</td><td></td><td>{fmt(sum(clients, 'mtd'))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
  <footer><span>단위 톤 · 합계와 준수율은 반올림 전 물량으로 계산합니다. 거래처별 실적은 마감월 기준입니다.</span></footer>
</div>
