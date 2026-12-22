<!-- 이익 관리: 등급별 이익 현황(#one) · 거래처별 이익(#two) -->
<script lang="ts">
  import Delta from '@wiax/dashboard-ui/Delta.svelte';
  import Grade from '@wiax/dashboard-ui/Grade.svelte';
  import { fmt, pct } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { group, profitStats, PROFIT_GROUPS } from '#lib/model.ts';
  import Ledger from './Ledger.svelte';
  import Matrix from './Matrix.svelte';
  import ProfitPanel from './ProfitPanel.svelte';

  let { d }: { d: Dash } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const now = profitStats(m.cust);
  const old = profitStats(m.prev);
  const nowD = profitStats(group(m.cust, 'D'));
  const oldD = profitStats(group(m.prev, 'D'));
  const cards: [string, number | null, number | null, string][] = [
    ['영업이익', now[2], old[2], '백만원'],
    ['kg당 영업이익', now[3], old[3], '원/kg'],
    ['D등급 거래처', nowD[0], oldD[0], '개소'],
    ['D등급 영업이익', nowD[2], oldD[2], '백만원'],
  ];
  const summary = PROFIT_GROUPS.map((g, i) => ({
    g,
    i,
    a: profitStats(group(m.cust, g)),
    b: profitStats(group(m.prev, g)),
  }));
</script>

<div class="page" id="one">
  <header>
    <div class="tools"><h1>등급별 이익 현황</h1><small>전월 대비　<span class="delta">+ 증가</span>　<span class="delta bad">- 감소</span></small></div>
    <div class="tools">
      <button class="link" onclick={() => d.navTo(0, 0)}>이익 중점 현황 ↑</button>
      <button class="btn" onclick={() => d.text('criteria')}>등급 기준</button>
      <button class="btn primary" onclick={d.plans}>이익 개선계획 거래처　›</button>
    </div>
  </header>
  <div class="cards" id="cards">
    {#each cards as [label, value, base, unit], i (label)}
      <article class={{ risk: i >= 2 }}>
        <div class="khead">{label}</div>
        <div class="kpi">{fmt(value)}<small>{unit}</small></div>
        <Delta {value} {base} />
        <span class="note">전월 {fmt(base)}{unit}</span>
      </article>
    {/each}
  </div>
  <section class="summary">
    <div class="line">
      <div class="tools"><h2>등급별 이익 현황</h2><small>전월 대비 증감</small></div>
      <div class="tools">
        <button class="link" onclick={() => d.text('compare')}>전월·당월 비교</button>
        <button class="link" onclick={() => d.clients()}>거래처 목록 ↓</button>
      </div>
    </div>
    <div class="scroll" id="summary">
      <table>
        <thead>
          <tr><th rowspan="2">등급</th><th colspan="3">거래처 수</th><th colspan="3">매출량</th><th colspan="4">영업이익</th></tr>
          <tr>
            {#each ['당월 (개소)', '전월 대비', '비중', '당월 (톤)', '전월 대비', '비중', '당월 (백만원)', '전월 대비', 'kg당 (원)', '전월 대비'] as h, i (i)}<th>{h}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each summary as { g, i, a, b } (g)}
            <tr onclick={() => d.clients(i === 5 ? -1 : i)}>
              <td>{#if i < 4}<Grade value={g} />{:else}{g === '기타' ? '미평가' : g}{/if}</td>
              {#each a as v, j (j)}
                <td>{fmt(v)}</td>
                <td><Delta value={v} base={b[j]} /></td>
                {#if j < 2}<td>{pct(v, now[j])}</td>{/if}
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  <div class="pair" id="pair"><ProfitPanel {d} k={0} /><ProfitPanel {d} k={1} /></div>
  <footer>
    <span>BU별 이익 및 축종별 실적은 마감 기준입니다. 등급·BU·축종을 선택하면 마감 거래처를 조회합니다.</span>
    <button class="link" onclick={() => d.navTo(0, 2)}>02 / 03　거래처별 이익 ↓</button>
  </footer>
</div>

<div class="page" id="two">
  <header>
    <div class="tools"><h1>거래처별 이익</h1><small>{m.month} 마감 거래처 · BU와 축종을 함께 선택할 수 있습니다.</small></div>
    <div class="tools">
      <button class="btn" onclick={() => d.clients()}>선택 초기화</button>
      <button class="link" onclick={() => d.navTo(0, 1)}>03 / 03　등급별 이익 현황 ↑</button>
    </div>
  </header>
  <div class="pair"><Matrix {d} k={0} debt={false} /><Matrix {d} k={1} debt={false} /></div>
  <Ledger {d} debt={false} />
  <footer><span>상단 요약은 당월 전체 기준입니다. 선택 조건은 하단 목록과 합계에 적용됩니다.</span></footer>
</div>
