<!-- 작은 추이 그래프. points = [라벨, 값][] -->
<script lang="ts">
  import { fmt } from './format.ts';

  let {
    points,
    unit = '',
    labelFrom = 0,
  }: { points: [string, number][]; unit?: string; labelFrom?: number } = $props();

  const geometry = $derived.by(() => {
    const values = points.map((p) => p[1]);
    const lo = Math.min(...values);
    const span = Math.max(1, Math.max(...values) - lo);
    const step = Math.ceil(values.length / 4);
    return points.map(([label, value], i) => ({
      label,
      value,
      x: 28 + (303 * i) / Math.max(1, values.length - 1),
      y: 91 - (67 * (value - lo)) / span,
      tick: i % step === 0 || i === values.length - 1,
    }));
  });
</script>

{#if !points.length}자료 없음{:else}
  <svg class="plot" viewBox="0 0 360 124" role="img">
    {#each [24, 57, 91] as y (y)}<path stroke="#dde4ed" d="M15 {y}H350" />{/each}
    <polyline fill="none" stroke="#285bcb" stroke-width="2.5" points={geometry.map((p) => `${p.x},${p.y}`).join(' ')} />
    {#each geometry as p (p.label)}
      <circle cx={p.x} cy={p.y} r="3" fill="#285bcb"><title>{p.label} · {fmt(p.value)}{unit}</title></circle>
      {#if p.tick}
        <text text-anchor="middle" font-size="10" x={p.x} y="113">{p.label.slice(labelFrom)}</text>
        <text text-anchor="middle" font-size="10" x={p.x} y={p.y - 8}>{fmt(p.value)}</text>
      {/if}
    {/each}
  </svg>
{/if}
