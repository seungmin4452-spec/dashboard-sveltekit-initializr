<!-- 내 계정: 로그인 정보, 로그아웃(POST), admin 이면 관리 화면 링크 -->
<script lang="ts">
  import { resolve } from '$app/paths';

  let { data, form } = $props();
</script>

<svelte:head><title>로그아웃 · __DASH_NAME__</title></svelte:head>

<main class="auth">
  <section>
    <h1>내 계정</h1>
    {#if data.user}
      <p>{data.user.name ?? data.user.email}<br /><span class="note">{data.user.email} · {data.user.role === 'admin' ? '관리자' : '사용자'}</span></p>
      {#if data.user.role === 'admin'}
        <p><a href={resolve('/admin')}>사용자·역할 관리</a></p>
      {/if}
    {/if}
    {#if form?.failed}
      <p role="alert" class="bad">로그아웃하지 못했습니다. 잠시 뒤 다시 시도하세요.</p>
    {/if}
    <form method="POST">
      <button type="submit">로그아웃</button>
    </form>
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
  button {
    padding: 10px 16px;
    cursor: pointer;
  }
</style>
