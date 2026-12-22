<!-- BU·축종군별 등급 현황 (당월 / 전월 / 증감 전환) -->
<script lang="ts">
  import Delta from '@wiax/dashboard-ui/Delta.svelte';
  import { fmt } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { G, group, profitStats } from '#lib/model.ts';

  let { d, k }: { d: Dash; k: 0 | 1 } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const key = $derived(k ? 'spg' : 'bu');
  const names = $derived([...new Set([...m.cust, ...m.prev].map((r) => r[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')));
  const columns = [...G, '합계'];
  let mode = $state(0);

  const table = $derived([...names, '합계'].map((name) => {
    const pick = <T extends { bu: string; spg: string }>(rows: readonly T[]) => rows.filter((r) => name === '합계' || r[key] === name);
    const now = pick(m.cust);
    const old = pick(m.prev);
    return { name, cells: columns.map((g) => ({ v: profitStats(group(now, g)), w: profitStats(group(old, g)) })) };
  }));
</script>

<section id="p{k}">
  <div class="line">
    <div class="tools"><h2>{k ? '축종군' : 'BU'}별 현황</h2><small>거래처 수 · 영업이익(백만원)</small></div>
    <div class="seg">
      {#each ['당월', '전월', '증감'] as label, i (label)}<button class={{ on: mode === i }} onclick={() => (mode = i)}>{label}</button>{/each}
    </div>
  </div>
  <div class="scroll">
    <table>
      <thead><tr><th>구분</th>{#each columns as c (c)}<th>{c}</th>{/each}</tr></thead>
      <tbody>
        {#each table as row (row.name)}
          <tr onclick={() => d.panelList(key, row.name === '합계' ? '' : row.name)}>
            <td>{row.name}</td>
            {#each row.cells as { v, w }, j (j)}
              <td>
                {#if mode === 2}<Delta value={v[0]} base={w[0]} /><small><Delta value={v[2]} base={w[2]} /></small>
                {:else}{fmt((mode ? w : v)[0])}<small>{fmt((mode ? w : v)[2])}</small>{/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
