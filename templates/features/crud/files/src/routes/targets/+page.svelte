<!-- 예시 화면 "월별 목표 입력": app.kpi_targets 목록 + 한 달 목표 편집 폼(sveltekit-superforms + Zod 계약) -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { superForm } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import { fmt } from '@wiax/dashboard-ui/format';
  import { NOTE_MAX, targetSchema } from '#lib/crud/targets.ts';

  let { data } = $props();

  // 처음 값만 넘긴다. 이후 ?month= 이동·저장 뒤 다시 읽은 값은 superforms 가 같은 폼 id 로 받아 갱신한다
  const { form, errors, message, constraints, enhance, submitting } = superForm(
    untrack(() => data.form),
    {
      // 브라우저에서도 같은 계약으로 먼저 검증한다 (서버는 항상 다시 검증)
      validators: zod4Client(targetSchema),
      // 저장 뒤 서버가 돌려준 값(새 version)을 그대로 둔다
      resetForm: false,
    },
  );

  const when = (iso: string) => iso.slice(0, 16).replace('T', ' ');
  const href = (month: string) => `${resolve('/targets')}?month=${month}`;
</script>

<svelte:head><title>목표 입력 · __DASH_NAME__</title></svelte:head>

<main class="starter">
  <header>
    <h1>__DASH_NAME__ · 월별 목표</h1>
    <span class="note">{data.canEdit ? '저장하면 변경 내용이 감사 기록에 남습니다' : '목표는 관리자만 고칠 수 있습니다'}</span>
  </header>

  <section>
    <form method="GET" class="pick">
      <label>
        기준월
        <input type="month" name="month" value={$form.month} required />
      </label>
      <button type="submit">불러오기</button>
    </form>

    {#if $message}
      <p role={$message.type === 'error' ? 'alert' : 'status'} class={{ bad: $message.type === 'error' }}>
        {$message.text}
        {#if $message.type === 'error'}
          <a href={href($form.month)} data-sveltekit-reload>최신 값 다시 불러오기</a>
        {/if}
      </p>
    {/if}

    {#if data.canEdit}
      <form method="POST" class="edit" use:enhance>
        <input type="hidden" name="month" value={$form.month} />
        <input type="hidden" name="version" value={$form.version} />
        <h2>{$form.month} 목표 {data.exists ? `(버전 ${$form.version})` : '(새로 만들기)'}</h2>
        <label>
          목표
          <input
            type="number"
            name="target"
            step="0.01"
            inputmode="decimal"
            bind:value={$form.target}
            aria-invalid={$errors.target ? 'true' : undefined}
            {...$constraints.target}
          />
        </label>
        {#if $errors.target}<span class="bad">{$errors.target[0]}</span>{/if}
        <label>
          메모
          <input
            type="text"
            name="note"
            maxlength={NOTE_MAX}
            bind:value={$form.note}
            aria-invalid={$errors.note ? 'true' : undefined}
          />
        </label>
        {#if $errors.note}<span class="bad">{$errors.note[0]}</span>{/if}
        {#if $errors.month}<span class="bad">{$errors.month[0]}</span>{/if}
        <button type="submit" disabled={$submitting}>{$submitting ? '저장 중…' : '저장'}</button>
      </form>
    {/if}
  </section>

  <section class="scroll">
    <table>
      <caption class="note">입력된 목표 {data.rows.length}개월 (최근 달부터)</caption>
      <thead>
        <tr><th>기준월</th><th class="num">목표</th><th>메모</th><th class="num">버전</th><th>마지막 수정</th></tr>
      </thead>
      <tbody>
        {#each data.rows as row (row.month)}
          <tr>
            <td>{#if data.canEdit}<a href={href(row.month)}>{row.month}</a>{:else}{row.month}{/if}</td>
            <td class="num">{fmt(row.target)}</td>
            <td>{row.note ?? '–'}</td>
            <td class="num">{row.version}</td>
            <td>{when(row.updatedAt)}{row.editor ? ` · ${row.editor}` : ''}</td>
          </tr>
        {:else}
          <tr><td colspan="5" class="note">아직 입력된 목표가 없습니다.</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
</main>

<style>
  /* 공통 스타일(@wiax/dashboard-ui/styles.css)은 왼쪽 메뉴가 있는 화면 기준이다. 예시는 메뉴 없이 쓴다 */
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
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .edit h2 {
    flex-basis: 100%;
    margin: 0;
    font-size: 1rem;
  }
  .num {
    text-align: right;
  }
</style>
