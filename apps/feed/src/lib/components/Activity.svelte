<!-- 활동 관리: 판매4단계 및 영업 활동(#actOrg) · 담당자별 활동(#actFarms) -->
<script lang="ts">
  import Grade from '@wiax/dashboard-ui/Grade.svelte';
  import { fmt, pct, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { ACTIVITY_TESTS, buckets, inScope, matchQuery, newPeriod } from '#lib/model.ts';
  import ScopeFilters from './ScopeFilters.svelte';

  let { d }: { d: Dash } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const COLS = ['BU', '담당자', '방문 횟수', '목표 방문', '목표 방문 비중', '방문일', '일평균 방문', '최근 활동 등급'];

  const rows = $derived(d.activity.filter((r) => inScope(r, d.scope)));
  const kpis = $derived([
    { title: '영업 방문', n: sum(rows, 'nv'), unit: '회', note: `담당자 ${rows.length}명`, open: () => d.aList(-1) },
    { title: '신규 영입', n: sum(m.raw.newacc, 'cnt'), unit: '건', note: `전체 · ${newPeriod(m)}`, open: () => d.text('newAccounts') },
    { title: '목표 방문', n: sum(rows, 'ntg'), unit: '회', note: `방문 비중 ${pct(sum(rows, 'ntg'), sum(rows, 'nv'))}`, open: () => d.aList(0) },
    { title: '목표 미방문', n: rows.filter((r) => !r.ntg).length, unit: '명', note: '담당자 기준', open: () => d.aList(1) },
  ]);
  const groups = $derived(
    buckets(rows, d.level).map(([label, rs]) => ({ label, rs, n: sum(rs, 'nv'), t: sum(rs, 'ntg'), days: sum(rs, 'nd') })),
  );
  const listed = $derived(d.activity.filter((r) => inScope(r, d.scope) && matchQuery(r, d.aQ)));
  const selected = $derived(d.aStep + 1);
  const shown = $derived(listed.filter(ACTIVITY_TESTS[selected][1]));
</script>

<div class="page" id="actOrg">
  <header>
    <div class="tools"><h1>판매4단계 및 영업 활동</h1><small class="aDate">{d.period}</small></div>
    <div class="tools">
      <button class="link" onclick={() => d.navTo(3, 0)}>활동 중점 현황 ↑</button>
      <button class="btn" onclick={() => d.text('actRules')}>관리 기준</button>
      <button class="btn primary" onclick={() => d.aList(-1)}>담당자별 활동 ↓</button>
    </div>
  </header>
  <div class="aFilter"><ScopeFilters {d} rows={d.activity} reset /></div>
  <div class="cards" id="aKPIs">
    {#each kpis as k (k.title)}
      <button onclick={k.open}>{k.title}<b>{fmt(k.n)}<small>{k.unit}</small></b><small>{k.note}</small></button>
    {/each}
  </div>
  <section class="stagePanel">
    <div class="line"><h2>단계별 목표 거래처</h2><small>단계별 원천 자료 없음</small></div>
    <div id="aStages">
      {#each ['현상', '제시', '입증', '결정'] as step, i (step)}
        <button disabled><strong><span><em>0{i + 1}</em>{step}</span>–</strong><i></i><small>자료 없음</small></button>
      {/each}
    </div>
  </section>
  <section class="aPanel">
    <div class="line">
      <div class="tools">
        <h2>조직별 활동 실적</h2>
        <div class="seg" id="aLevels">
          {#each ['BU', '축종', '담당자'] as label, i (label)}<button class={{ on: d.level === i }} onclick={() => (d.level = i)}>{label}</button>{/each}
        </div>
      </div>
      <small>행을 선택하면 담당자별 실적이 열립니다.</small>
    </div>
    <div class="sScroll">
      <table id="aOrgTable">
        <thead><tr>{#each ['조직', '담당자', '방문 횟수', '목표 방문', '방문 비중', '목표 미방문 담당자', '방문일 합계', '일평균 방문'] as h (h)}<th>{h}</th>{/each}</tr></thead>
        <tbody>
          {#each groups as { label, rs, n, t, days }, i (label)}
            <tr class={{ sumA: i === 0 }} onclick={() => d.reps(label, rs)}>
              <td>{label}</td><td>{rs.length}</td><td>{fmt(n)}</td><td>{fmt(t)}</td><td>{pct(t, n)}</td>
              <td>{rs.filter((r) => !r.ntg).length}</td><td>{fmt(days)}</td><td>{days ? fmt(n / days) : '–'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  <footer>
    <span>주간은 토~금, 월간은 해당 월에 종료한 주차 합계입니다.</span>
    <button class="link" onclick={() => d.aList(-1)}>02 / 03　담당자별 활동 ↓</button>
  </footer>
</div>

<div class="page" id="actFarms">
  <header>
    <div class="tools"><h1>담당자별 활동</h1><small class="aDate">{d.period}</small></div>
    <div class="tools">
      <button class="btn" onclick={() => d.text('actRules')}>관리 기준</button>
      <button class="link" onclick={() => d.navTo(3, 1)}>03 / 03　판매4단계 및 영업 활동 ↑</button>
    </div>
  </header>
  <div class="aFilter"><ScopeFilters {d} rows={d.activity} reset /></div>
  <div id="aCounts" style="--n:5">
    {#each ACTIVITY_TESTS as [label, test], i (label)}
      <button class={{ chosen: selected === i }} onclick={() => (d.aStep = i - 1)}>{label}<b>{listed.filter(test).length}<small>명</small></b></button>
    {/each}
  </div>
  <section class="aPanel">
    <div class="line">
      <h2 id="aCount">{shown.length}명</h2>
      <div class="tools">
        <select id="aStep" aria-label="활동 구분" bind:value={d.aStep}>
          <option value={-1}>전체 활동</option><option value={0}>목표 방문 있음</option><option value={1}>목표 방문 없음</option>
          <option value={2}>방문 있음</option><option value={3}>방문 없음</option>
        </select>
        <input id="aQ" type="search" placeholder="담당자 · BU 검색" bind:value={d.aQ} />
      </div>
    </div>
    <div id="aScroll" class="sScroll">
      <table id="aTable">
        <thead><tr>{#each COLS as h (h)}<th>{h}</th>{/each}</tr></thead>
        <tbody>
          {#each shown as r (r.id)}
            <tr onclick={() => d.repDetail(r)}>
              <td>{r.bu || '미배정'}</td><td>{r.name}</td><td>{fmt(r.nv)}</td><td>{fmt(r.ntg)}</td><td>{pct(r.ntg, r.nv)}</td>
              <td>{fmt(r.nd)}</td><td>{r.nd ? fmt((r.nv ?? 0) / r.nd) : '–'}</td><td><Grade value={r.ag} /></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  <footer><span>담당자 선택 시 주차별 방문 기록을 확인합니다. 농장별 방문 원장은 제공되지 않습니다.</span></footer>
</div>
