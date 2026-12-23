<!-- 관리 화면(admin 만): 사용자 목록과 역할 변경. 바뀐 역할은 그 사용자의 다음 요청부터 적용된다 -->
<script lang="ts">
  import { enhance } from '$app/forms';

  let { data, form } = $props();
  const when = (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '–');
</script>

<svelte:head><title>관리 · __DASH_NAME__</title></svelte:head>

<main class="starter">
  <header>
    <h1>사용자·역할 관리</h1>
    <span class="note">ADMIN_EMAILS 에 있는 사용자는 로그인할 때 관리자가 됩니다</span>
  </header>

  {#if form?.message}
    <p role={form.ok ? 'status' : 'alert'} class={{ bad: !form.ok }}>{form.message}</p>
  {/if}

  <section class="scroll">
    <table>
      <caption class="note">로그인한 적이 있는 사용자 {data.users.length}명</caption>
      <thead>
        <tr><th>이메일</th><th>이름</th><th>마지막 로그인</th><th>역할</th></tr>
      </thead>
      <tbody>
        {#each data.users as u (u.id)}
          <tr>
            <td>{u.email}</td>
            <td>{u.name ?? '–'}</td>
            <td>{when(u.lastLoginAt)}</td>
            <td>
              {#if u.id === data.me}
                관리자 (나)
              {:else}
                <form method="POST" action="?/role" {@attach enhance()}>
                  <input type="hidden" name="userId" value={u.id} />
                  <label>
                    <span class="sr">{u.email} 역할</span>
                    <select name="role" value={u.role}>
                      <option value="user">사용자</option>
                      <option value="admin">관리자</option>
                    </select>
                  </label>
                  <button type="submit">저장</button>
                </form>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
</main>

<style>
  :global(body) {
    overflow: auto;
  }
  .starter {
    margin: 0 auto;
    max-width: 1200px;
    height: auto;
    overflow: visible;
    scroll-snap-type: none;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: auto;
  }
  section {
    background: var(--panel, #fff);
    padding: 12px 14px;
  }
  form {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
