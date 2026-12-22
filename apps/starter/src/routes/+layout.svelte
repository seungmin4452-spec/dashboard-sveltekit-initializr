<script lang="ts">
  import '@wiax/dashboard-ui/styles.css';

  let { children } = $props();
</script>

<svelte:head><title>대시보드 스타터</title></svelte:head>
{@render children()}
