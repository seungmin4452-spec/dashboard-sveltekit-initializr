<!-- BU → 축종 → 담당자 단계 선택 (매출·활동 공통) -->
<script lang="ts">
  import { unique } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { DIMS, inScope, type Filterable } from '#lib/model.ts';

  let { d, rows, reset = false }: { d: Dash; rows: readonly Filterable[]; reset?: boolean } = $props();
</script>

{#each ['BU', '축종', '담당자'] as label, i (label)}
  <select aria-label={label} value={d.scope[i]} onchange={(e) => d.setScope(i, e.currentTarget.value)}>
    <option value="">전체 {label}</option>
    {#each unique(rows.filter((r) => inScope(r, d.scope, i)), DIMS[i]) as v (v)}<option value={v}>{v}</option>{/each}
  </select>
{/each}
{#if reset}<button class="btn" onclick={d.resetFilters}>초기화</button>{/if}
