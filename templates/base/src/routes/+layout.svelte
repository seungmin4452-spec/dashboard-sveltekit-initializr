<script lang="ts">
  import '@wiax/dashboard-ui/styles.css';

  let { children } = $props();
</script>

<svelte:head><title>__DASH_NAME__ · 대시보드</title></svelte:head>
{@render children()}
