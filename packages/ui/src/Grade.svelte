<!-- 등급 배지: A·B·C·D 는 색 배지, 그 밖의 값(중단 등)은 글자, 빈 값은 – -->
<script lang="ts">
  let { value }: { value: string | null | undefined } = $props();
  const index = $derived(value ? 'DCBA'.indexOf(value) : -1);
</script>

{#if value && value.length === 1 && index >= 0}<span class="grade g{index}">{value}</span>{:else}{value || '–'}{/if}
