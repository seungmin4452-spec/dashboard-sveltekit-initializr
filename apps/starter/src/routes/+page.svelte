<!--
  대시보드 스타터 선택 화면 (Spring Initializr 구성):
  왼쪽 "프로젝트"(고정 정보 + 메타데이터 입력), 오른쪽 "기능"(추가 모달 + 선택 카드),
  아래 고정 바 "생성(zip)" · "공유…"(링크·CLI 명령). 파일 미리보기는 두지 않고,
  /api/preview 는 입력 검증(필드 오류, 함께 켜지는 기능, 안내, 생성 가능 여부)에만 쓴다.
-->
<script lang="ts">
  import { replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onDestroy, onMount, tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fade, fly } from 'svelte/transition';
  import Brand from '#lib/components/Brand.svelte';
  import ThemeToggle from '#lib/components/ThemeToggle.svelte';
  import { cliCommand } from '#lib/cli.ts';
  import { toSearch, type StarterRequestValues } from '#lib/query.ts';

  interface Issue {
    path: (string | number)[];
    message: string;
  }
  interface PreviewBody {
    files: { path: string; size: number }[];
    features: string[];
    notices: string[];
  }
  type PreviewState =
    | { kind: 'idle' }
    | { kind: 'loading'; last: PreviewBody | null }
    | { kind: 'ok'; body: PreviewBody; request: StarterRequestValues }
    | { kind: 'error'; status: number; error: string; issues: Issue[] };
  type Field = 'name' | 'slug' | 'orgDb';
  type FeatureDef = (typeof data.meta.features)[number];

  let { data, form } = $props();

  // 링크로 연 첫 값만 쓴다(이후에는 화면의 선택이 기준)
  // svelte-ignore state_referenced_locally
  const initial = data.initial;
  // svelte-ignore state_referenced_locally
  const meta = data.meta;

  let name = $state(initial.name);
  let slug = $state(initial.slug);
  let orgDb = $state(initial.orgDb);
  let features = $state<string[]>([...initial.features]);
  /** 조직 DB를 직접 고치기 전까지는 슬러그를 따라간다(CLI 기본값과 같음: - → _) */
  let orgDbEdited = $state(initial.orgDb !== '' && initial.orgDb !== initial.slug.replaceAll('-', '_'));
  // svelte-ignore state_referenced_locally
  let touched = $state<Record<Field, boolean>>({ name: data.fromLink, slug: data.fromLink, orgDb: data.fromLink });

  function fromOutcome(o: typeof data.preview): PreviewState {
    if (!o) return { kind: 'idle' };
    return o.ok
      ? { kind: 'ok', body: o.value, request: { ...initial, features: [...initial.features] } }
      : { kind: 'error', status: o.status, error: o.body.error, issues: o.body.issues ?? [] };
  }
  // svelte-ignore state_referenced_locally
  let preview = $state<PreviewState>(fromOutcome(data.preview));
  /** 복사 결과 안내. 열린 모달 안(모달 밖은 inert라 읽히지 않음) 또는 하단 바에 보인다. */
  let copyMessage = $state<{ where: 'bar' | 'share'; text: string }>({ where: 'bar', text: '' });
  /** 하단 바 상태 줄에 잠깐 덧붙이는 안내(생성 단축키를 눌렀는데 준비 안 됐을 때 등) */
  let hint = $state('');

  const request = $derived<StarterRequestValues>({ name, slug, orgDb, features });
  const search = $derived(toSearch(request));
  const previewApi = resolve('/api/preview');
  const zipApi = resolve('/api/starter.zip');

  const current = $derived<PreviewBody | null>(
    preview.kind === 'ok' ? preview.body : preview.kind === 'loading' ? preview.last : null,
  );
  /** 서버 검증을 통과한 마지막 요청. 지금 입력과 같을 때만 zip·CLI 명령에 쓴다(검증 안 된 입력으로 명령을 만들지 않음). */
  const okRequest = $derived(preview.kind === 'ok' && toSearch(preview.request) === search ? preview.request : null);
  const okSearch = $derived(okRequest ? toSearch(okRequest) : '');
  const ready = $derived(okRequest !== null);
  const issues = $derived(preview.kind === 'error' ? preview.issues : []);
  const command = $derived.by(() => {
    if (!okRequest) return '';
    try {
      return cliCommand(okRequest);
    } catch {
      return '';
    }
  });
  /** 요청하지 않았지만 다른 기능에 필요해서 켜진 기능 */
  const isAuto = (id: string) => !features.includes(id) && (current?.features.includes(id) ?? false);
  const isChosen = (id: string) => features.includes(id) || isAuto(id);
  const featureName = (id: string) => meta.features.find((f) => f.id === id)?.name ?? id;

  function issuesFor(key: string): string[] {
    return issues.filter((i) => i.path[0] === key).map((i) => i.message);
  }
  const fieldIssues = $derived({
    name: touched.name ? issuesFor('name') : [],
    slug: touched.slug ? issuesFor('slug') : [],
    orgDb: touched.orgDb ? issuesFor('orgDb') : [],
  });
  const featureIssues = $derived(issuesFor('features'));
  const otherIssues = $derived(
    issues.filter((i) => !['name', 'slug', 'orgDb', 'features'].includes(String(i.path[0] ?? ''))).map((i) => i.message),
  );
  const missingInput = $derived(!name || !slug || !orgDb);
  /** 필수 입력이 비어서 난 400 은 경고 띠 대신 입력 옆 안내로 충분하다 */
  const showProblem = $derived(preview.kind === 'error' && !(preview.status === 400 && missingInput && otherIssues.length === 0));
  /** 기능 카드: 직접 고른 것과 함께 켜진 것, 메타데이터 순서 */
  const shownFeatures = $derived(meta.features.filter((f) => isChosen(f.id)));

  const status = $derived.by((): { tone: 'ok' | 'busy' | 'warn'; text: string } => {
    if (ready && current) return { tone: 'ok', text: `준비됨 · 파일 ${current.files.length}개` };
    if (preview.kind === 'loading' || (preview.kind === 'ok' && !ready)) return { tone: 'busy', text: '확인 중…' };
    if (missingInput) return { tone: 'warn', text: '이름·슬러그·조직 DB를 입력하세요' };
    return { tone: 'warn', text: '입력을 확인하세요' };
  });

  // ---- 서버 검증(미리보기 API) ----
  let userChanged = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previewAbort: AbortController | undefined;

  async function readJson(res: Response): Promise<{ error?: string; issues?: Issue[] } & Record<string, unknown>> {
    try {
      return (await res.json()) as { error?: string; issues?: Issue[] };
    } catch {
      return { error: `서버 응답을 읽지 못했습니다 (${res.status}).` };
    }
  }

  async function loadPreview(qs: string, snapshot: StarterRequestValues) {
    previewAbort?.abort();
    const ctrl = new AbortController();
    previewAbort = ctrl;
    preview = { kind: 'loading', last: current };
    try {
      const res = await fetch(`${previewApi}?${qs}`, { signal: ctrl.signal });
      const body = await readJson(res);
      if (ctrl.signal.aborted) return;
      preview = res.ok
        ? { kind: 'ok', body: body as unknown as PreviewBody, request: snapshot }
        : { kind: 'error', status: res.status, error: body.error ?? '입력을 확인하지 못했습니다.', issues: body.issues ?? [] };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      preview = { kind: 'error', status: 0, error: '서버에 연결하지 못했습니다.', issues: [] };
    }
  }

  $effect(() => {
    const qs = search;
    const snapshot = $state.snapshot(request) as StarterRequestValues;
    if (!userChanged) return; // 첫 렌더링은 서버가 준 결과를 그대로 쓴다
    replaceState(`?${qs}`, {});
    clearTimeout(timer);
    timer = setTimeout(() => void loadPreview(qs, snapshot), 250);
  });

  onDestroy(() => {
    clearTimeout(timer);
    previewAbort?.abort();
  });

  function changed(field?: Field) {
    userChanged = true;
    hint = '';
    if (field) touched[field] = true;
  }

  function onSlugInput() {
    if (!orgDbEdited) orgDb = slug.replaceAll('-', '_');
    changed('slug');
  }

  function onOrgDbInput() {
    orgDbEdited = true;
    changed('orgDb');
  }

  function toggleFeature(id: string, on: boolean) {
    const set = new Set(features);
    if (on) set.add(id);
    else set.delete(id);
    // 메타데이터 순서로 둔다(링크·CLI 명령이 선택 순서에 따라 달라지지 않게)
    features = meta.features.map((f) => f.id).filter((f) => set.has(f));
    changed();
  }

  // ---- 복사 ----
  async function copyText(text: string, label: string, where: 'bar' | 'share') {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // http 등 보안 컨텍스트가 아니면 clipboard API가 없다. 예전 방식으로 한 번 더 시도한다.
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      (area.closest('dialog') ?? document.querySelector('dialog[open]') ?? document.body).append(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
    }
    copyMessage = { where, text: ok ? `${label}을(를) 복사했습니다.` : `${label}을(를) 복사하지 못했습니다. 직접 선택해 복사하세요.` };
  }

  let pageUrl = $state('');
  const shareLink = $derived(pageUrl ? `${pageUrl}?${search}` : `?${search}`);

  // ---- 단축키 ----
  let isMac = $state(false);
  let reduceMotion = $state(false);
  onMount(() => {
    pageUrl = `${location.origin}${location.pathname}`;
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    isMac = /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? navigator.platform ?? '');
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    reduceMotion = mq.matches;
    const onMq = () => (reduceMotion = mq.matches);
    mq.addEventListener('change', onMq);
    return () => mq.removeEventListener('change', onMq);
  });
  const mod = $derived(isMac ? '⌘' : 'Ctrl');
  const ms = (n: number) => (reduceMotion ? 0 : n);

  let zipLink = $state<HTMLAnchorElement>();
  const fieldEls: Partial<Record<Field, HTMLInputElement>> = {};

  /** 생성: 준비됐으면 zip 받기, 아니면 오류를 모두 드러내고 첫 문제 입력으로 */
  async function generate() {
    if (ready && zipLink) {
      zipLink.click();
      return;
    }
    touched = { name: true, slug: true, orgDb: true };
    hint = preview.kind === 'loading' ? '확인이 끝나면 다시 눌러 주세요.' : '';
    await tick();
    const first = (['name', 'slug', 'orgDb'] as const).find((f) => !request[f] || fieldIssues[f].length > 0);
    if (first) fieldEls[first]?.focus();
  }

  function onGlobalKey(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.isComposing) return;
    if (document.querySelector('dialog[open]')) return; // 모달 안에서는 모달의 키만
    if (e.key === 'Enter') {
      e.preventDefault();
      void generate();
    } else if (e.code === 'KeyB' || e.key.toLowerCase() === 'b') {
      e.preventDefault();
      openAdd();
    }
  }

  // ---- 기능 추가 모달 ----
  let addDialog = $state<HTMLDialogElement>();
  let addButton = $state<HTMLButtonElement>();
  let searchInput = $state<HTMLInputElement>();
  let query = $state('');
  let active = $state(0);

  const canAdd = (f: FeatureDef) => f.available && !isChosen(f.id);
  const matches = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return meta.features;
    return meta.features.filter((f) => `${f.name} ${f.id} ${f.description}`.toLowerCase().includes(q));
  });
  const firstAddable = () => Math.max(0, matches.findIndex(canAdd));

  function openAdd() {
    if (!addDialog || addDialog.open) return;
    query = '';
    active = firstAddable();
    addDialog.showModal();
    searchInput?.focus();
  }

  function pick(f: FeatureDef | undefined, keepOpen: boolean) {
    if (!f || !canAdd(f)) return;
    toggleFeature(f.id, true);
    if (!keepOpen) addDialog?.close();
  }

  function onSearchKey(e: KeyboardEvent) {
    const n = matches.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      active = (active + 1) % n;
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      active = (active - 1 + n) % n;
    } else if (e.key === 'Home' && n && !query) {
      e.preventDefault();
      active = 0;
    } else if (e.key === 'End' && n && !query) {
      e.preventDefault();
      active = n - 1;
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      pick(matches[active], e.ctrlKey || e.metaKey);
    }
  }

  $effect(() => {
    const id = matches[active]?.id;
    if (id) document.getElementById(`opt-${id}`)?.scrollIntoView({ block: 'nearest' });
  });

  function removeFeature(id: string) {
    toggleFeature(id, false);
    addButton?.focus(); // 지운 카드의 버튼이 사라지므로 포커스를 기능 추가 버튼으로
  }

  // ---- 공유 모달 ----
  let shareDialog = $state<HTMLDialogElement>();
  function openShare() {
    copyMessage = { where: 'share', text: '' };
    shareDialog?.showModal();
  }

  /** 모달 바깥(배경)을 누르면 닫는다 */
  function backdropClose(e: MouseEvent) {
    if (e.target === e.currentTarget) (e.currentTarget as HTMLDialogElement).close();
  }
</script>

<svelte:window onkeydown={onGlobalKey} />

{#snippet zipButton()}
  {#if ready}
    <a
      bind:this={zipLink}
      class="btn primary gen"
      href="{zipApi}?{okSearch}"
      download="{okRequest?.slug}-dashboard.zip"
      aria-keyshortcuts="Control+Enter Meta+Enter"
    >
      생성 <kbd>{mod} Enter</kbd>
    </a>
  {:else}
    <button type="button" class="btn primary gen" aria-disabled="true" aria-keyshortcuts="Control+Enter Meta+Enter" onclick={generate}>
      생성 <kbd>{mod} Enter</kbd>
    </button>
  {/if}
{/snippet}

<div class="shell">
  <aside class="rail" aria-label="화면 설정">
    <ThemeToggle />
  </aside>

  <div class="frame">
    <header class="top">
      <a class="home" href={resolve('/')} aria-label="대시보드 스타터 처음 화면" data-sveltekit-reload>
        <Brand />
      </a>
      <div class="side">
        <span class="version" title="스타터 버전">v{meta.starterVersion}</span>
        {#if data.user}
          <form class="account" method="POST" action="?/logout" aria-label="로그인한 계정">
            <span class="who" title={data.user.email}>{data.user.name ?? data.user.email}</span>
            <button type="submit" class="link-btn">로그아웃</button>
          </form>
        {/if}
        <ThemeToggle class="narrow-only" />
      </div>
    </header>

    {#if form?.logoutFailed}
      <p role="alert" class="banner danger">로그아웃하지 못했습니다. 잠시 뒤 다시 시도하세요.</p>
    {/if}
    <div role="alert" class="banner-slot">
      {#if showProblem && preview.kind === 'error'}
        <p class="banner danger">
          <strong>{preview.error}</strong>
          {#each otherIssues as m, i (i)}<br />{m}{/each}
          {#if preview.status === 400 && !otherIssues.length}<br /><small>입력 아래 안내를 확인하세요.</small>{/if}
        </p>
      {/if}
    </div>

    <main class="cols">
      <!-- 왼쪽: 프로젝트 -->
      <form class="col project" aria-labelledby="project-h" onsubmit={(e) => e.preventDefault()} novalidate>
        <h2 id="project-h" class="sec">프로젝트</h2>
        <dl class="facts">
          <div>
            <dt>프레임워크</dt>
            <dd><span class="chip">SvelteKit</span></dd>
          </div>
          <div>
            <dt>런타임</dt>
            <dd><span class="chip">Node 22</span></dd>
          </div>
          <div>
            <dt>스타터</dt>
            <dd><span class="chip">{meta.starterVersion}</span></dd>
          </div>
        </dl>

        <h2 class="sec">프로젝트 메타데이터</h2>
        <div class="fields">
          <div class="field">
            <label for="f-name">대시보드 이름</label>
            <div class="control">
              <input
                id="f-name"
                name="name"
                autocomplete="off"
                maxlength="40"
                placeholder="예: 사료영업본부"
                bind:this={fieldEls.name}
                bind:value={name}
                oninput={() => changed('name')}
                onblur={() => (touched.name = true)}
                aria-invalid={fieldIssues.name.length > 0}
                aria-describedby="f-name-hint{fieldIssues.name.length > 0 ? ' f-name-err' : ''}"
              />
              {#if fieldIssues.name.length > 0}
                <p class="err" id="f-name-err">{fieldIssues.name.join(' ')}</p>
              {/if}
              <small id="f-name-hint">화면 제목과 README에 들어갑니다. 한글·영문·숫자·공백과 - _ . ( ) · & 만, 40자까지.</small>
            </div>
          </div>

          <div class="field">
            <label for="f-slug">슬러그</label>
            <div class="control">
              <input
                id="f-slug"
                name="slug"
                class="mono"
                autocomplete="off"
                spellcheck="false"
                autocapitalize="none"
                maxlength="31"
                placeholder="예: feed"
                bind:this={fieldEls.slug}
                bind:value={slug}
                oninput={onSlugInput}
                onblur={() => (touched.slug = true)}
                aria-invalid={fieldIssues.slug.length > 0}
                aria-describedby="f-slug-hint f-slug-out{fieldIssues.slug.length > 0 ? ' f-slug-err' : ''}"
              />
              {#if fieldIssues.slug.length > 0}
                <p class="err" id="f-slug-err">{fieldIssues.slug.join(' ')}</p>
              {/if}
              <small id="f-slug-hint">영문 소문자로 시작, 소문자·숫자·- 로 2~31자.</small>
              <p class="derived" id="f-slug-out">
                <span>배포 경로 <code>/{slug || '<슬러그>'}/</code></span>
                <span>패키지 <code>{slug || '<슬러그>'}-dashboard</code></span>
              </p>
            </div>
          </div>

          <div class="field">
            <label for="f-orgdb">조직 DB</label>
            <div class="control">
              <input
                id="f-orgdb"
                name="orgDb"
                class="mono"
                autocomplete="off"
                spellcheck="false"
                autocapitalize="none"
                maxlength="31"
                placeholder="예: feed"
                bind:this={fieldEls.orgDb}
                bind:value={orgDb}
                oninput={onOrgDbInput}
                onblur={() => (touched.orgDb = true)}
                aria-invalid={fieldIssues.orgDb.length > 0}
                aria-describedby="f-orgdb-hint{fieldIssues.orgDb.length > 0 ? ' f-orgdb-err' : ''}"
              />
              {#if fieldIssues.orgDb.length > 0}
                <p class="err" id="f-orgdb-err">{fieldIssues.orgDb.join(' ')}</p>
              {/if}
              <small id="f-orgdb-hint">
                DB 관리자가 만든 조직 DB 이름. 영문 소문자로 시작, 소문자·숫자·_ 로 2~31자.
                {orgDbEdited ? '' : '슬러그를 따라 채워집니다(- → _).'}
              </small>
            </div>
          </div>
        </div>
      </form>

      <!-- 오른쪽: 기능 -->
      <section class="col feats" aria-labelledby="feats-h" aria-describedby={featureIssues.length > 0 ? 'f-feat-err' : undefined}>
        <div class="feats-head">
          <h2 id="feats-h" class="sec">기능</h2>
          <button
            type="button"
            class="btn add"
            bind:this={addButton}
            onclick={openAdd}
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+B Meta+B"
          >
            기능 추가… <kbd>{mod} B</kbd>
          </button>
        </div>

        <div class="notices" role="status">
          {#if preview.kind === 'ok' && preview.body.notices.length > 0}
            <ul>
              {#each preview.body.notices as n, i (i)}<li>{n}</li>{/each}
            </ul>
          {/if}
        </div>

        {#if featureIssues.length > 0}
          <p class="err" id="f-feat-err">{featureIssues.join(' ')}</p>
        {/if}

        {#if shownFeatures.length > 0}
          <ul class="cards" aria-label="선택한 기능">
            {#each shownFeatures as f (f.id)}
              <li
                class={['card', { auto: isAuto(f.id) }]}
                animate:flip={{ duration: ms(200) }}
                in:fly={{ y: 8, duration: ms(180) }}
                out:fade={{ duration: ms(120) }}
              >
                <div class="card-main">
                  <h3>
                    {f.name}
                    {#if isAuto(f.id)}<span class="tag auto">함께 켜짐</span>{/if}
                  </h3>
                  <p class="desc">{f.description}</p>
                  {#if f.requires?.length}
                    <p class="rel">함께 켜지는 기능: {f.requires.map(featureName).join(', ')}</p>
                  {/if}
                  {#if f.conflicts?.length}
                    <p class="rel">함께 켤 수 없는 기능: {f.conflicts.map(featureName).join(', ')}</p>
                  {/if}
                  {#if isAuto(f.id)}
                    <p class="rel">다른 기능에 필요해 켜졌습니다. 그 기능을 빼면 꺼집니다.</p>
                  {/if}
                </div>
                {#if !isAuto(f.id)}
                  <button type="button" class="icon-btn remove" aria-label="{f.name} 빼기" title="빼기" onclick={() => removeFeature(f.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <div class="empty">
            <p>선택한 기능이 없습니다.</p>
            <small>기본 예시 화면(실적 KPI)만 만듭니다. 필요한 기능은 <strong>기능 추가</strong>로 넣으세요.</small>
          </div>
        {/if}
        {#if meta.features.every((f) => !f.available)}
          <p class="info">기능 조각은 공통 패키지가 준비되는 대로 열립니다.</p>
        {/if}
      </section>
    </main>

    <footer class="bar" aria-label="생성">
      <p class={['status', status.tone]}>
        <span class="dot" aria-hidden="true"></span>{status.text}{#if hint}<span class="hint"> · {hint}</span>{/if}
      </p>
      <div class="bar-buttons">
        {@render zipButton()}
        <button type="button" class="btn" aria-haspopup="dialog" onclick={openShare}>공유…</button>
      </div>
      <p class="copied" role="status">{copyMessage.where === 'bar' ? copyMessage.text : ''}</p>
    </footer>
  </div>
</div>

<!-- 기능 추가 모달 -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Esc 는 dialog 기본 동작) -->
<dialog class="modal add-modal" bind:this={addDialog} aria-labelledby="add-h" onclick={backdropClose}>
  <div class="modal-body">
    <div class="modal-head">
      <h2 id="add-h">기능 추가</h2>
      <button type="button" class="icon-btn" aria-label="닫기" onclick={() => addDialog?.close()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <div class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input
        bind:this={searchInput}
        bind:value={query}
        oninput={() => (active = firstAddable())}
        onkeydown={onSearchKey}
        type="text"
        role="combobox"
        aria-label="기능 찾기"
        aria-expanded="true"
        aria-controls="add-list"
        aria-autocomplete="list"
        aria-activedescendant={matches[active] ? `opt-${matches[active].id}` : undefined}
        placeholder="기능 이름이나 설명으로 찾기"
        autocomplete="off"
        spellcheck="false"
      />
    </div>
    {#if matches.length > 0}
      <ul id="add-list" class="options" role="listbox" aria-label="기능 목록">
        {#each matches as f, i (f.id)}
          <li
            id="opt-{f.id}"
            role="option"
            tabindex="-1"
            aria-selected={i === active}
            aria-disabled={!canAdd(f)}
            class={['option', { active: i === active, off: !canAdd(f) }]}
            onclick={(e) => pick(f, e.ctrlKey || e.metaKey)}
            onkeydown={() => {}}
            onmousemove={() => (active = i)}
          >
            <span class="opt-name">
              {f.name}
              {#if !f.available}<span class="tag pending">준비 중</span>
              {:else if isAuto(f.id)}<span class="tag auto">함께 켜짐</span>
              {:else if features.includes(f.id)}<span class="tag on">선택됨</span>{/if}
            </span>
            <span class="opt-desc">{f.description}</span>
            {#if f.requires?.length}<span class="opt-rel">함께 켜짐: {f.requires.map(featureName).join(', ')}</span>{/if}
            {#if f.conflicts?.length}<span class="opt-rel">함께 못 켬: {f.conflicts.map(featureName).join(', ')}</span>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p id="add-list" class="no-match" role="status">찾는 기능이 없습니다.</p>
    {/if}
    <p class="modal-foot">
      <span><kbd>↑</kbd> <kbd>↓</kbd> 고르기</span>
      <span><kbd>Enter</kbd> 추가</span>
      <span><kbd>{mod} Enter</kbd> 추가하고 계속</span>
      <span><kbd>Esc</kbd> 닫기</span>
    </p>
  </div>
</dialog>

<!-- 공유 모달 -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Esc 는 dialog 기본 동작) -->
<dialog class="modal share-modal" bind:this={shareDialog} aria-labelledby="share-h" onclick={backdropClose}>
  <div class="modal-body">
    <div class="modal-head">
      <h2 id="share-h">공유</h2>
      <button type="button" class="icon-btn" aria-label="닫기" onclick={() => shareDialog?.close()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <div class="share-block">
      <label for="share-link">공유 링크</label>
      <p class="share-note" id="share-link-note">지금 고른 값으로 이 화면을 엽니다.</p>
      <div class="copy-row">
        <input id="share-link" class="mono" readonly value={shareLink} aria-describedby="share-link-note" onfocus={(e) => e.currentTarget.select()} />
        <button type="button" class="btn" onclick={() => copyText(shareLink, '공유 링크', 'share')}>복사</button>
      </div>
    </div>
    <div class="share-block">
      <h3 id="cli-h">CLI 명령</h3>
      {#if command}
        <div class="copy-row">
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (긴 명령을 키보드로 스크롤할 수 있게) -->
          <pre class="cmd" tabindex="0" aria-labelledby="cli-h"><code>{command}</code></pre>
          <button type="button" class="btn" onclick={() => copyText(command, 'CLI 명령', 'share')}>복사</button>
        </div>
      {:else}
        <p class="share-note">입력이 올바르면 같은 프로젝트를 만드는 CLI 명령이 나옵니다.</p>
      {/if}
    </div>
    <p class="copied" role="status">{copyMessage.where === 'share' ? copyMessage.text : ''}</p>
  </div>
</dialog>

<style>
  /* ---- 뼈대: 왼쪽 얇은 바 + 본문(헤더 / 2열 / 하단 고정 바) ---- */
  .shell {
    display: flex;
    min-height: 100dvh;
  }
  .rail {
    position: sticky;
    top: 0;
    flex: none;
    width: 56px;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    padding: 12px 0;
    background: var(--rail);
    color: #d5d8de;
    border-top: 4px solid var(--brand);
  }
  .frame {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 18px 32px;
    border-bottom: 1px solid var(--line);
  }
  .home {
    color: inherit;
    text-decoration: none;
    border-radius: var(--radius);
    min-width: 0;
  }
  .side {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    font-size: 13px;
  }
  .version {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 2px 10px;
  }
  .account {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .who {
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .link-btn {
    border: 0;
    background: none;
    padding: 4px 2px;
    color: var(--muted);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .link-btn:hover {
    color: var(--text);
  }
  .side :global(.narrow-only) {
    display: none;
  }

  .banner-slot:empty {
    display: none;
  }
  .banner {
    margin: 16px 32px 0;
    padding: 10px 14px;
    border-radius: var(--radius);
    font-size: 14px;
  }
  .banner.danger {
    background: var(--danger-soft);
    border: 1px solid var(--danger-line);
    color: var(--danger);
  }

  /* ---- 2열 ---- */
  .cols {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    width: 100%;
    /* 1920px 모니터 기준 양옆 여백 약 90px (세로 바 56px 제외) */
    max-width: 1680px;
    margin: 0 auto;
  }
  .col {
    min-width: 0;
    padding: 28px 40px 40px;
  }
  .col + .col {
    border-left: 1px solid var(--line);
  }
  .sec {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--muted);
    padding-bottom: 8px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--line);
  }
  .sec:not(:first-child) {
    margin-top: 32px;
  }

  /* 고정 정보: 라벨 + 선택된 칩 */
  .facts {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .facts div {
    display: grid;
    grid-template-columns: 120px 1fr;
    align-items: center;
  }
  .facts dt {
    font-size: 14px;
    color: var(--muted);
  }
  .facts dd {
    margin: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
  }
  .chip::before {
    content: '';
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 4px solid var(--accent);
    background: var(--bg);
    box-sizing: border-box;
  }

  /* 메타데이터: 왼쪽 라벨, 오른쪽 밑줄 입력 */
  .fields {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .field {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    align-items: start;
  }
  .field label {
    font-size: 14px;
    color: var(--muted);
    padding-top: 8px;
  }
  .control {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .control input {
    width: 100%;
    padding: 7px 2px;
    border: 0;
    border-bottom: 1px solid var(--line-strong);
    border-radius: 0;
    background: transparent;
    font-size: 15px;
    transition: border-color 0.15s;
  }
  .control input::placeholder {
    color: color-mix(in srgb, var(--muted) 70%, transparent);
  }
  .control input:hover {
    border-bottom-color: var(--muted);
  }
  .control input:focus-visible {
    outline: none;
    border-bottom: 2px solid var(--accent);
    padding-bottom: 6px;
  }
  .control input[aria-invalid='true'] {
    border-bottom-color: var(--danger);
  }
  .mono {
    font-family: var(--mono);
  }
  .control small {
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .derived {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    font-size: 12px;
    color: var(--muted);
  }
  .derived code {
    font-size: 12px;
    color: var(--text);
    background: var(--bg-sunken);
    padding: 1px 5px;
    border-radius: 4px;
    overflow-wrap: anywhere;
  }
  .err {
    font-size: 13px;
    color: var(--danger);
  }

  /* ---- 기능 ---- */
  .feats-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--line);
    margin-bottom: 14px;
  }
  .feats-head .sec {
    border: 0;
    margin: 0;
  }
  .btn.add {
    min-height: 30px;
    padding: 0 12px;
    /* 버튼이 머리줄을 밀어 내리지 않게: 왼쪽 "프로젝트" 제목과 같은 높이에 맞춘다 */
    margin-top: -12px;
    margin-bottom: 4px;
    font-size: 13px;
  }
  .notices:not(:empty) {
    background: var(--warn-soft);
    border: 1px solid var(--warn-line);
    border-radius: var(--radius);
    padding: 8px 12px;
    margin-bottom: 12px;
    font-size: 13px;
  }
  .notices ul {
    margin: 0;
    padding-left: 18px;
  }
  .feats > .err {
    margin-bottom: 12px;
  }
  .cards {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .card {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 12px 8px 12px 16px;
    background: var(--bg-soft);
    border: 1px solid var(--line);
    border-left: 3px solid var(--accent);
    border-radius: var(--radius);
  }
  .card.auto {
    border-left-style: dashed;
    border-left-color: var(--accent-line);
  }
  .card-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .card h3 {
    font-size: 15px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .desc {
    font-size: 13px;
    color: var(--muted);
    line-height: 1.5;
  }
  .rel {
    font-size: 12px;
    color: var(--text);
    opacity: 0.85;
  }
  .remove {
    color: var(--muted);
    flex: none;
  }
  .remove:hover {
    color: var(--danger);
  }
  .tag {
    font-size: 11px;
    font-weight: 700;
    border-radius: 4px;
    padding: 1px 6px;
    letter-spacing: 0;
  }
  .tag.auto,
  .tag.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .tag.pending {
    background: var(--bg-sunken);
    color: var(--muted);
    border: 1px solid var(--line);
  }
  .empty {
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius);
    padding: 28px 20px;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .empty p {
    font-weight: 600;
  }
  .empty small {
    color: var(--muted);
    font-size: 13px;
  }
  .info {
    margin-top: 12px;
    font-size: 12px;
    color: var(--muted);
  }

  /* ---- 하단 고정 바 ---- */
  .bar {
    position: sticky;
    bottom: 0;
    z-index: 2;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 8px 16px;
    padding: 12px 32px;
    background: color-mix(in srgb, var(--bg-soft) 92%, transparent);
    backdrop-filter: blur(8px);
    border-top: 1px solid var(--line);
    box-shadow: var(--shadow);
  }
  .bar-buttons {
    display: flex;
    gap: 10px;
    justify-content: center;
    flex-wrap: wrap;
  }
  .btn.gen {
    min-width: 168px;
  }
  .btn.gen[aria-disabled='true'] {
    opacity: 0.55;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--muted);
    min-width: 0;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--line-strong);
  }
  .status.ok .dot {
    background: #2f9e44;
  }
  .status.busy .dot {
    background: var(--brand);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  .status.warn .dot {
    background: #e8a317;
  }
  .status.ok {
    color: var(--text);
  }
  .hint {
    color: var(--muted);
  }
  .copied {
    justify-self: end;
    font-size: 13px;
    color: var(--muted);
    text-align: right;
  }
  @keyframes pulse {
    from {
      opacity: 0.35;
    }
  }

  /* ---- 모달 ---- */
  .modal {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    box-shadow: var(--shadow-pop);
    width: min(640px, calc(100vw - 24px));
    max-height: min(720px, calc(100dvh - 48px));
  }
  .modal[open] {
    animation: pop 0.16s ease-out;
  }
  .modal::backdrop {
    background: #0b0d12a6;
  }
  .modal[open]::backdrop {
    animation: fadein 0.16s ease-out;
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
  }
  @keyframes fadein {
    from {
      opacity: 0;
    }
  }
  .modal-body {
    display: flex;
    flex-direction: column;
    max-height: inherit;
  }
  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 12px 20px;
    border-bottom: 1px solid var(--line);
  }
  .modal-head h2 {
    font-size: 16px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 20px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
  }
  .search svg {
    width: 18px;
    height: 18px;
    flex: none;
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    padding: 14px 0;
    font-size: 15px;
    color: var(--text);
  }
  .search input:focus-visible {
    outline: none;
  }
  .search:focus-within {
    box-shadow: inset 0 -2px var(--accent);
  }
  .options {
    list-style: none;
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    min-height: 0;
    flex: 1;
  }
  .option {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 14px;
    border-radius: var(--radius);
    cursor: pointer;
    border-left: 3px solid transparent;
  }
  .option.active {
    background: var(--bg-hover);
    border-left-color: var(--accent);
  }
  .option.off {
    cursor: default;
  }
  .option.off .opt-name,
  .option.off .opt-desc {
    opacity: 0.6;
  }
  .opt-name {
    font-weight: 700;
    font-size: 14px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .opt-desc {
    font-size: 13px;
    color: var(--muted);
  }
  .opt-rel {
    font-size: 12px;
    color: var(--muted);
  }
  .no-match {
    padding: 24px 20px;
    color: var(--muted);
    text-align: center;
  }
  .modal-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    padding: 10px 20px;
    border-top: 1px solid var(--line);
    background: var(--bg-soft);
    font-size: 12px;
    color: var(--muted);
  }
  kbd {
    font-size: 11px;
    padding: 1px 5px;
    border: 1px solid var(--line-strong);
    border-bottom-width: 2px;
    border-radius: 4px;
    background: var(--bg);
  }
  .btn kbd {
    background: transparent;
  }

  .share-modal .modal-body {
    gap: 0;
  }
  .share-block {
    padding: 16px 20px 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .share-block label,
  .share-block h3 {
    font-size: 14px;
    font-weight: 700;
  }
  .share-note {
    font-size: 12px;
    color: var(--muted);
  }
  .copy-row {
    display: flex;
    gap: 8px;
    align-items: stretch;
    min-width: 0;
  }
  .copy-row input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--bg-sunken);
    font-size: 13px;
  }
  .cmd {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 10px 12px;
    background: var(--bg-sunken);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    overflow-x: auto;
    font-size: 13px;
    line-height: 1.5;
    white-space: pre;
  }
  .share-modal .copied {
    padding: 12px 20px 16px;
    text-align: left;
    min-height: 1.5em;
    box-sizing: content-box;
  }

  /* ---- 반응형 ---- */
  @media (max-width: 1100px) {
    .rail {
      display: none;
    }
    .side :global(.narrow-only) {
      display: inline-grid;
    }
  }
  @media (max-width: 900px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
    .col + .col {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
    .top,
    .col {
      padding-left: 20px;
      padding-right: 20px;
    }
    .banner {
      margin-inline: 20px;
    }
    .bar {
      grid-template-columns: minmax(0, 1fr);
      justify-items: center;
      padding: 10px 16px;
    }
    .status,
    .copied {
      justify-self: center;
      text-align: center;
    }
    .copied:empty {
      display: none;
    }
  }
  @media (max-width: 640px) {
    .top {
      padding-block: 12px;
    }
    .field,
    .facts div {
      grid-template-columns: minmax(0, 1fr);
    }
    .field label {
      padding-top: 0;
    }
    .facts {
      flex-direction: row;
      flex-wrap: wrap;
      gap: 12px 20px;
    }
    .facts div {
      gap: 2px;
    }
    .facts dt {
      font-size: 12px;
    }
    .btn kbd,
    .modal-foot {
      display: none;
    }
    .btn.gen {
      min-width: 0;
      flex: 1;
    }
    .bar-buttons {
      width: 100%;
    }
    .copy-row {
      flex-direction: column;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .modal[open],
    .modal[open]::backdrop,
    .status.busy .dot {
      animation: none;
    }
  }
</style>
