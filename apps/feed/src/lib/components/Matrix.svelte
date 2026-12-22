<!-- BU·축종별 요약 표. 행을 누르면 아래 목록을 그 조건으로 거른다. -->
<script lang="ts">
  import { fmt, pct, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { group, profitStats } from '#lib/model.ts';

  let { d, k, debt }: { d: Dash; k: 0 | 1; debt: boolean } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const names = $derived(k ? m.species : m.bu);
  const label = $derived(k ? '축종' : 'BU');
  const columns = $derived([label, '거래처', ...(debt ? ['총채권', '연체채권', '연체율', '회전일 D'] : ['D등급', '매출량(t)', '이익', '원/kg'])]);
  const rows = $derived(names.map((name) => {
    const a = m.cust.filter((r) => (k ? r.sp : r.bu) === name);
    const cells = debt
      ? [fmt(sum(a, 'tot')), fmt(sum(a, 'od')), pct(sum(a, 'od'), sum(a, 'tot')), String(a.filter((r) => r.dg === 'D').length)]
      : [String(group(a, 'D').length), ...profitStats(a).slice(1).map((v) => fmt(v))];
    return { name, count: fmt(a.length), cells };
  }));
</script>

<section class="matrix" id="{debt ? 'dm' : 'm'}{k}">
  <div class="line"><h2>{label}별 {debt ? '채권' : '영업이익'}</h2><small>전체 기준 · 백만원</small></div>
  <div class="scroll">
    <table>
      <thead><tr>{#each columns as c (c)}<th>{c}</th>{/each}</tr></thead>
      <tbody>
        {#each rows as r, i (r.name)}
          <tr class={{ active: d.filters[k] === i }} onclick={() => d.choose(k, i)}>
            <td>{r.name}</td><td>{r.count}</td>
            {#each r.cells as c, j (j)}<td>{c}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
