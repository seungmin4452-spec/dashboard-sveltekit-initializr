<script lang="ts">
  import '@wiax/dashboard-ui/styles.css';

  let { children } = $props();
</script>

<svelte:head><title>사료영업본부 · 통합 대시보드</title></svelte:head>
{@render children()}
