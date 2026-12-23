<!-- 로그인 화면: 회사 Google 계정으로 로그인 (STARTER_AUTH=google 일 때만 열림) -->
<script lang="ts">
  import { resolve } from '$app/paths';

  let { data } = $props();
  const start = $derived(`${resolve('/login/google')}?redirectTo=${encodeURIComponent(data.redirectTo)}`);
</script>

<svelte:head><title>로그인 · 대시보드 스타터</title></svelte:head>

<main class="auth">
  <section aria-labelledby="login-h">
    <h1 id="login-h">대시보드 스타터</h1>
    <p class="note">회사 Google 계정{data.domains.length ? ` (${data.domains.join(', ')})` : ''}으로 로그인합니다.</p>
    {#if data.loggedOut}
      <p role="status">로그아웃했습니다.</p>
    {/if}
    {#if data.configured}
      {#if data.error}
        <p role="alert" class="bad">{data.error}</p>
      {/if}
      <!-- 서버 라우트(Google 로 302)로 가는 링크라 전체 이동. form 이 아니라 링크라서 CSP form-action 과 상관없다 -->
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
  :global(:focus-visible) {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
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
    background: white;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .note {
    color: var(--muted);
  }
  .bad {
    color: #b42318;
  }
  .button {
    display: inline-block;
    text-align: center;
    padding: 10px 16px;
    border-radius: 6px;
    background: var(--blue, #245ac6);
    color: #fff;
    font-weight: 700;
    text-decoration: none;
  }
</style>
