<!-- 로그인 화면: 회사 Google 계정으로 로그인 -->
<script lang="ts">
  import { resolve } from '$app/paths';

  let { data } = $props();
  const start = $derived(`${resolve('/login/google')}?redirectTo=${encodeURIComponent(data.redirectTo)}`);
</script>

<svelte:head><title>로그인 · __DASH_NAME__</title></svelte:head>

<main class="auth">
  <section>
    <h1>__DASH_NAME__</h1>
    <p class="note">회사 Google 계정{data.domains.length ? ` (${data.domains.join(', ')})` : ''}으로 로그인합니다.</p>
    {#if data.loggedOut}
      <p role="status">로그아웃했습니다.</p>
    {/if}
    {#if data.error}
      <p role="alert" class="bad">{data.error}</p>
    {/if}
    {#if data.configured}
      <!-- 서버 라우트로 가는 링크라 전체 이동(data-sveltekit-reload) -->
      <a class="button" href={start} data-sveltekit-reload>Google 계정으로 로그인</a>
    {:else}
      <p role="alert" class="bad">로그인이 아직 설정되지 않았습니다. 관리자에게 문의하세요.</p>
    {/if}
  </section>
</main>

<style>
  :global(body) {
    overflow: auto;
  }
  .auth {
    display: flex;
    justify-content: center;
    height: auto;
    padding: 64px 16px;
  }
  section {
    width: 100%;
    max-width: 420px;
    background: var(--panel, #fff);
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .button {
    display: inline-block;
    text-align: center;
    padding: 10px 16px;
    border-radius: 4px;
    background: var(--blue, #245ac6);
    color: #fff;
    text-decoration: none;
  }
</style>
