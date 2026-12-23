<!-- 로고 마크 + 워드마크 "dashboard starter" + 부제 -->
<script lang="ts">
  import Logo from './Logo.svelte';

  let { size = 36, sub = 'WIAX · SvelteKit' }: { size?: number; sub?: string } = $props();
</script>

<span class="brand">
  <Logo {size} />
  <span class="words">
    <span class="mark">dashboard <b>starter</b></span>
    {#if sub}<span class="sub">{sub}</span>{/if}
  </span>
</span>

<style>
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .words {
    display: flex;
    flex-direction: column;
    line-height: 1.1;
    min-width: 0;
  }
  .mark {
    font-size: 22px;
    font-weight: 500;
    letter-spacing: -0.03em;
    white-space: nowrap;
  }
  .mark b {
    font-weight: 800;
    color: var(--accent);
  }
  .sub {
    margin-top: 3px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
</style>
