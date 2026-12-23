<!-- 로그인 화면: 회사 Google 계정으로 로그인 (STARTER_AUTH=google 일 때만 열림) -->
<script lang="ts">
  import { resolve } from '$app/paths';
  import Brand from '#lib/components/Brand.svelte';
  import ThemeToggle from '#lib/components/ThemeToggle.svelte';

  let { data } = $props();
  const start = $derived(`${resolve('/login/google')}?redirectTo=${encodeURIComponent(data.redirectTo)}`);
</script>

<svelte:head><title>로그인 · 대시보드 스타터</title></svelte:head>

<div class="page">
  <header class="top">
    <Brand size={32} />
    <ThemeToggle />
  </header>

  <main class="auth">
    <section aria-labelledby="login-h">
      <h1 id="login-h">로그인</h1>
      <p class="note">회사 Google 계정{data.domains.length ? ` (${data.domains.join(', ')})` : ''}으로 로그인합니다.</p>
      {#if data.loggedOut}
        <p role="status" class="ok">로그아웃했습니다.</p>
      {/if}
      {#if data.configured}
        {#if data.error}
          <p role="alert" class="bad">{data.error}</p>
        {/if}
        <!-- 서버 라우트(Google 로 302)로 가는 링크라 전체 이동. form 이 아니라 링크라서 CSP form-action 과 상관없다 -->
        <a class="btn primary" href={start} data-sveltekit-reload>Google 계정으로 로그인</a>
      {:else}
        <p role="alert" class="bad">로그인이 아직 설정되지 않았습니다. 관리자에게 문의하세요.</p>
      {/if}
    </section>
  </main>
</div>

<style>
  .page {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    border-top: 4px solid var(--brand);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 24px;
    border-bottom: 1px solid var(--line);
  }
  .auth {
    flex: 1;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 12vh 16px 48px;
  }
  section {
    width: 100%;
    max-width: 400px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 28px;
    background: var(--bg-soft);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  h1 {
    font-size: 20px;
  }
  .note {
    color: var(--muted);
    font-size: 14px;
  }
  .ok {
    font-size: 14px;
  }
  .bad {
    color: var(--danger);
    background: var(--danger-soft);
    border: 1px solid var(--danger-line);
    border-radius: var(--radius);
    padding: 8px 12px;
    font-size: 14px;
  }
  .btn {
    margin-top: 4px;
    min-height: 44px;
  }
</style>
