<!-- 증감 표시: value − base. 감소는 빨간색. 둘 중 하나라도 없으면 – -->
<script lang="ts">
  import { fmt } from './format.ts';

  let { value, base }: { value: number | null | undefined; base: number | null | undefined } = $props();
</script>

{#if value == null || base == null}–{:else}<span class={["delta", { bad: value < base }]}
    >{value > base ? '+' : ''}{fmt(value - base)}</span
  >{/if}
