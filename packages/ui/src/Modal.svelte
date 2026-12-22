<!-- 공통 상세 팝업. 배경을 누르거나 Esc·× 로 닫는다. -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let { open = $bindable(false), title, children }: { open?: boolean; title: string; children: Snippet } = $props();
  let dialog: HTMLDialogElement;
  let content: HTMLDivElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
  $effect(() => {
    void title;
    if (content) content.scrollTop = 0;
  });
</script>

<dialog
  id="modal"
  bind:this={dialog}
  onclose={() => (open = false)}
  onclick={(event) => {
    if (event.target === dialog) open = false;
  }}
>
  <div class="line">
    <h2 id="title">{title}</h2>
    <button class="close" aria-label="닫기" onclick={() => (open = false)}>×</button>
  </div>
  <div id="content" bind:this={content}>
    {#if open}{@render children()}{/if}
  </div>
</dialog>
