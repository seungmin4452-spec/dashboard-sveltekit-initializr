<!-- 대시보드 스타터 선택 화면: 왼쪽 입력·기능, 오른쪽 파일 미리보기, 아래 zip·CLI·공유 링크 -->
<script lang="ts">
  import { replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onDestroy } from 'svelte';
  import { cliCommand } from '#lib/cli.ts';
  import { toSearch, type StarterRequestValues } from '#lib/query.ts';
  import { buildTree, formatSize, type TreeNode } from '#lib/tree.ts';

  interface Issue {
    path: (string | number)[];
    message: string;
  }
  interface PreviewBody {
    files: { path: string; size: number }[];
    features: string[];
    notices: string[];
  }
  interface FileBody {
    path: string;
    size: number;
    binary: boolean;
    content: string | null;
  }
  type PreviewState =
    | { kind: 'idle' }
    | { kind: 'loading'; last: PreviewBody | null }
    | { kind: 'ok'; body: PreviewBody; request: StarterRequestValues }
    | { kind: 'error'; status: number; error: string; issues: Issue[] };
  type FileState =
    | { kind: 'idle' }
    | { kind: 'loading'; path: string }
    | { kind: 'ok'; file: FileBody }
    | { kind: 'error'; path: string; error: string };
  type Field = 'name' | 'slug' | 'orgDb';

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
  let selected = $state<string | null>(null);
  let fileView = $state<FileState>({ kind: 'idle' });
  let copyMessage = $state('');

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
  const tree = $derived(current ? buildTree(current.files) : []);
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

  // ---- 서버 미리보기 ----
  let userChanged = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previewAbort: AbortController | undefined;
  let fileAbort: AbortController | undefined;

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
      if (res.ok) {
        preview = { kind: 'ok', body: body as unknown as PreviewBody, request: snapshot };
        if (selected && !(body as unknown as PreviewBody).files.some((f) => f.path === selected)) {
          selected = null;
          fileView = { kind: 'idle' };
        } else if (selected) {
          void loadFile(selected);
        }
      } else {
        preview = { kind: 'error', status: res.status, error: body.error ?? '미리보기를 만들지 못했습니다.', issues: body.issues ?? [] };
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      preview = { kind: 'error', status: 0, error: '서버에 연결하지 못했습니다.', issues: [] };
    }
  }

  async function loadFile(path: string) {
    fileAbort?.abort();
    const ctrl = new AbortController();
    fileAbort = ctrl;
    fileView = { kind: 'loading', path };
    try {
      const res = await fetch(`${previewApi}?${search}&file=${encodeURIComponent(path)}`, { signal: ctrl.signal });
      const body = await readJson(res);
      if (ctrl.signal.aborted) return;
      fileView = res.ok
        ? { kind: 'ok', file: body as unknown as FileBody }
        : { kind: 'error', path, error: body.error ?? '파일을 불러오지 못했습니다.' };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      fileView = { kind: 'error', path, error: '서버에 연결하지 못했습니다.' };
    }
  }

  function selectFile(path: string) {
    selected = path;
    void loadFile(path);
  }

  $effect(() => {
    const qs = search;
    const snapshot = $state.snapshot(request) as StarterRequestValues;
    if (!userChanged) return; // 첫 렌더링은 서버가 준 미리보기를 그대로 쓴다
    replaceState(`?${qs}`, {});
    clearTimeout(timer);
    timer = setTimeout(() => void loadPreview(qs, snapshot), 250);
  });

  onDestroy(() => {
    clearTimeout(timer);
    previewAbort?.abort();
    fileAbort?.abort();
  });

  function changed(field?: Field) {
    userChanged = true;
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
  async function copyText(text: string, label: string) {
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
      document.body.append(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
    }
    copyMessage = ok ? `${label}을(를) 복사했습니다.` : `${label}을(를) 복사하지 못했습니다. 직접 선택해 복사하세요.`;
  }

  function shareUrl(): string {
    return `${location.origin}${location.pathname}?${search}`;
  }
</script>

{#snippet treeNodes(nodes: TreeNode[])}
  <ul>
    {#each nodes as node (node.path)}
      <li>
        {#if node.kind === 'folder'}
          <details open={!node.path.includes('/')}>
            <summary><span class="folder" aria-hidden="true"></span>{node.name}</summary>
            {@render treeNodes(node.children)}
          </details>
        {:else}
          <button
            type="button"
            class="file"
            aria-current={selected === node.path ? 'true' : undefined}
            onclick={() => selectFile(node.path)}
          >
            <span class="fname">{node.name}</span>
            <small>{formatSize(node.size)}</small>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<main class="app">
  <header class="top">
    <div>
      <h1>대시보드 스타터</h1>
      <p class="lead">부서 대시보드 프로젝트를 만듭니다. 이름과 기능을 고르면 생성될 파일을 바로 보여 줍니다.</p>
    </div>
    <div class="side">
      <small class="version">스타터 {meta.starterVersion}</small>
      {#if data.user}
        <form class="account" method="POST" action="?/logout" aria-label="로그인한 계정">
          <span class="who" title={data.user.email}>{data.user.name ?? data.user.email}</span>
          <button type="submit">로그아웃</button>
        </form>
      {/if}
    </div>
    {#if form?.logoutFailed}
      <p role="alert" class="logout-failed">로그아웃하지 못했습니다. 잠시 뒤 다시 시도하세요.</p>
    {/if}
  </header>

  <div class="layout">
    <form class="panel options" aria-labelledby="options-h" onsubmit={(e) => e.preventDefault()} novalidate>
      <h2 id="options-h">프로젝트 설정</h2>

      <div class="field">
        <label for="f-name">대시보드 이름</label>
        <input
          id="f-name"
          name="name"
          autocomplete="off"
          maxlength="40"
          placeholder="예: 사료영업본부"
          bind:value={name}
          oninput={() => changed('name')}
          onblur={() => (touched.name = true)}
          aria-invalid={fieldIssues.name.length > 0}
          aria-describedby="f-name-hint{fieldIssues.name.length > 0 ? ' f-name-err' : ''}"
        />
        <small id="f-name-hint">화면 제목과 README에 들어갑니다. 한글·영문·숫자·공백과 - _ . ( ) · & 만, 40자까지.</small>
        {#if fieldIssues.name.length > 0}
          <p class="err" id="f-name-err">{fieldIssues.name.join(' ')}</p>
        {/if}
      </div>

      <div class="field">
        <label for="f-slug">슬러그</label>
        <input
          id="f-slug"
          name="slug"
          autocomplete="off"
          spellcheck="false"
          autocapitalize="none"
          maxlength="31"
          placeholder="예: feed"
          bind:value={slug}
          oninput={onSlugInput}
          onblur={() => (touched.slug = true)}
          aria-invalid={fieldIssues.slug.length > 0}
          aria-describedby="f-slug-hint{fieldIssues.slug.length > 0 ? ' f-slug-err' : ''}"
        />
        <small id="f-slug-hint">
          배포 경로 <code>/{slug || '<슬러그>'}/</code>와 패키지 이름이 됩니다. 영문 소문자로 시작, 소문자·숫자·- 로 2~31자.
        </small>
        {#if fieldIssues.slug.length > 0}
          <p class="err" id="f-slug-err">{fieldIssues.slug.join(' ')}</p>
        {/if}
      </div>

      <div class="field">
        <label for="f-orgdb">조직 DB</label>
        <input
          id="f-orgdb"
          name="orgDb"
          autocomplete="off"
          spellcheck="false"
          autocapitalize="none"
          maxlength="31"
          placeholder="예: feed"
          bind:value={orgDb}
          oninput={onOrgDbInput}
          onblur={() => (touched.orgDb = true)}
          aria-invalid={fieldIssues.orgDb.length > 0}
          aria-describedby="f-orgdb-hint{fieldIssues.orgDb.length > 0 ? ' f-orgdb-err' : ''}"
        />
        <small id="f-orgdb-hint">DB 관리자가 만든 조직 DB 이름. 영문 소문자로 시작, 소문자·숫자·_ 로 2~31자. 기본값은 슬러그의 - 를 _ 로.</small>
        {#if fieldIssues.orgDb.length > 0}
          <p class="err" id="f-orgdb-err">{fieldIssues.orgDb.join(' ')}</p>
        {/if}
      </div>

      <fieldset class="features" aria-describedby={featureIssues.length > 0 ? 'f-feat-err' : undefined}>
        <legend>기능</legend>
        {#each meta.features as f (f.id)}
          <div class={['feature', { off: !f.available }]}>
            <input
              type="checkbox"
              id="feat-{f.id}"
              checked={features.includes(f.id) || isAuto(f.id)}
              disabled={!f.available}
              aria-describedby="feat-{f.id}-desc"
              onchange={(e) => {
                // 다른 기능에 필요해서 켜진 기능은 여기서 끌 수 없다(그 기능을 꺼야 꺼진다)
                if (isAuto(f.id)) e.currentTarget.checked = true;
                else toggleFeature(f.id, e.currentTarget.checked);
              }}
            />
            <div>
              <label for="feat-{f.id}">
                {f.name}
                {#if !f.available}<span class="tag pending">준비 중</span>{/if}
                {#if isAuto(f.id)}<span class="tag auto">함께 켜짐</span>{/if}
              </label>
              <p id="feat-{f.id}-desc" class="desc">
                {f.description}
                {#if f.requires?.length}
                  <span class="req">함께 켜지는 기능: {f.requires.map(featureName).join(', ')}</span>
                {/if}
                {#if f.conflicts?.length}
                  <span class="req">함께 켤 수 없는 기능: {f.conflicts.map(featureName).join(', ')}</span>
                {/if}
              </p>
            </div>
          </div>
        {/each}
        {#if meta.features.every((f) => !f.available)}
          <p class="info">기능 조각은 공통 패키지가 준비되는 대로 열립니다. 지금은 기본 예시 화면(실적 KPI)만 만듭니다.</p>
        {/if}
        {#if featureIssues.length > 0}
          <p class="err" id="f-feat-err">{featureIssues.join(' ')}</p>
        {/if}
      </fieldset>
    </form>

    <section class="panel preview" aria-labelledby="preview-h" aria-busy={preview.kind === 'loading'}>
      <div class="phead">
        <h2 id="preview-h">미리보기</h2>
        {#if current}
          <small>
            <code>{slug}-dashboard/</code> · 파일 {current.files.length}개 · 기능
            {current.features.length > 0 ? current.features.map(featureName).join(', ') : '없음'}
          </small>
        {/if}
      </div>

      <div class="notices" role="status">
        {#if preview.kind === 'ok' && preview.body.notices.length > 0}
          <ul>
            {#each preview.body.notices as n, i (i)}<li>{n}</li>{/each}
          </ul>
        {/if}
      </div>

      {#if preview.kind === 'error' && !(preview.status === 400 && missingInput && otherIssues.length === 0)}
        <p class="problem" role="alert">
          {preview.error}
          {#each otherIssues as m, i (i)}<br />{m}{/each}
          {#if preview.status === 400 && !otherIssues.length}<br /><small>입력 옆의 안내를 확인하세요.</small>{/if}
        </p>
      {/if}

      {#if current}
        <div class={['browser', { stale: preview.kind !== 'ok' }]}>
          <nav class="tree" aria-label="생성될 파일">
            {@render treeNodes(tree)}
          </nav>
          <div class="viewer">
            {#if fileView.kind === 'idle'}
              <p class="empty">왼쪽 목록에서 파일을 고르면 내용을 보여 줍니다.</p>
            {:else if fileView.kind === 'loading'}
              <p class="empty">{fileView.path} 불러오는 중…</p>
            {:else if fileView.kind === 'error'}
              <p class="problem">{fileView.path}: {fileView.error}</p>
            {:else}
              <div class="vhead">
                <code>{fileView.file.path}</code>
                <small>{formatSize(fileView.file.size)}</small>
              </div>
              {#if fileView.file.binary}
                <p class="empty">바이너리 파일이라 내용을 보여 주지 않습니다.</p>
              {:else}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex (스크롤 영역을 키보드로 움직일 수 있게) -->
                <pre tabindex="0" aria-label="{fileView.file.path} 내용"><code>{fileView.file.content}</code></pre>
              {/if}
            {/if}
          </div>
        </div>
      {:else if preview.kind === 'loading'}
        <p class="empty">미리보기를 만드는 중…</p>
      {:else}
        <p class="empty">이름, 슬러그, 조직 DB를 입력하면 생성될 파일 목록이 여기에 나옵니다.</p>
      {/if}
    </section>
  </div>

  <footer class="actions" aria-label="받기">
    <div class="buttons">
      {#if ready}
        <a class="btn primary" href="{zipApi}?{okSearch}" download="{okRequest?.slug}-dashboard.zip">zip 받기</a>
      {:else}
        <button type="button" class="btn primary" disabled>zip 받기</button>
      {/if}
      <button type="button" class="btn" disabled={!command} onclick={() => copyText(command, 'CLI 명령')}>CLI 명령 복사</button>
      <button type="button" class="btn" onclick={() => copyText(shareUrl(), '공유 링크')}>공유 링크 복사</button>
      <span class="copied" role="status">{copyMessage}</span>
    </div>
    {#if command}
      <code class="cmd" aria-label="CLI 명령">{command}</code>
    {:else}
      <small>입력이 올바르면 zip 받기와 CLI 명령을 쓸 수 있습니다.</small>
    {/if}
  </footer>
</main>

<style>
  /* 공통 스타일(@wiax/dashboard-ui/styles.css)은 왼쪽 메뉴가 있는 대시보드 기준이라 이 화면에 맞게 덮어쓴다 */
  :global(body) {
    overflow: auto;
  }
  :global(:focus-visible) {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }
  main.app {
    margin: 0 auto;
    padding: 0 16px;
    max-width: 1440px;
    height: auto;
    overflow: visible;
    scroll-snap-type: none;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 100dvh;
  }
  header.top {
    height: auto;
    padding: 16px 0 4px;
    align-items: flex-end;
    flex-wrap: wrap;
  }
  .side {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin-left: auto;
  }
  .account {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .who {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .account button {
    padding: 4px 10px;
    border: 1px solid #d0d5dd;
    border-radius: 6px;
    background: white;
    cursor: pointer;
  }
  .logout-failed {
    flex-basis: 100%;
    color: #b42318;
  }
  .lead {
    color: var(--muted);
    margin-top: 4px;
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
    gap: 12px;
    align-items: start;
    flex: 1;
  }
  .panel {
    background: white;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    padding: 14px 16px;
    margin: 0;
    min-width: 0;
  }
  h2 {
    margin-bottom: 10px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 14px;
  }
  .field label,
  legend {
    font-weight: 700;
  }
  .field input {
    font-weight: 400;
    font-size: 14px;
    padding: 8px 10px;
  }
  .field input[aria-invalid='true'] {
    border-color: var(--red);
  }
  .err,
  .problem {
    color: var(--red);
    font-size: 13px;
  }
  .problem {
    background: #fff5f5;
    border: 1px solid #ffd8d8;
    border-radius: 6px;
    padding: 8px 12px;
    margin-bottom: 10px;
  }
  code {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12px;
  }
  .features {
    border: 0;
    padding: 0;
    margin: 4px 0 0;
  }
  legend {
    padding: 0;
    margin-bottom: 6px;
  }
  .feature {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px;
    padding: 8px 0;
    border-top: 1px solid #eef0f3;
  }
  .feature input {
    margin: 3px 0 0;
    width: 16px;
    height: 16px;
    padding: 0;
  }
  .feature label {
    font-weight: 600;
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .feature.off label {
    color: #6b7280;
  }
  .desc {
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
    margin-top: 2px;
  }
  .req {
    display: block;
    color: #374151;
  }
  .tag {
    font-size: 11px;
    font-weight: 600;
    border-radius: 4px;
    padding: 1px 6px;
  }
  .pending {
    background: #f1f3f5;
    color: #495057;
  }
  .auto {
    background: #eef2fb;
    color: var(--blue);
  }
  .features .info {
    margin-top: 8px;
    font-size: 12px;
    line-height: 1.5;
  }
  .phead {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .phead h2 {
    margin: 0;
  }
  .notices:not(:empty) {
    background: #fff8e6;
    border: 1px solid #ffe3a3;
    border-radius: 6px;
    padding: 8px 12px;
    margin-bottom: 10px;
    font-size: 13px;
  }
  .notices ul {
    margin: 0;
    padding-left: 18px;
  }
  .browser {
    display: grid;
    grid-template-columns: minmax(200px, 280px) minmax(0, 1fr);
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    min-height: 420px;
    max-height: calc(100dvh - 260px);
  }
  .browser.stale {
    opacity: 0.6;
  }
  .tree {
    border-right: 1px solid #e5e7eb;
    overflow: auto;
    padding: 6px 4px;
    font-size: 13px;
  }
  .tree ul {
    list-style: none;
    margin: 0;
    padding-left: 14px;
  }
  .tree > ul {
    padding-left: 0;
  }
  .tree summary {
    cursor: pointer;
    padding: 3px 6px;
    border-radius: 4px;
    font-weight: 600;
    white-space: nowrap;
  }
  .folder::before {
    content: '▸';
    display: inline-block;
    width: 12px;
    color: var(--muted);
  }
  details[open] > summary .folder::before {
    content: '▾';
  }
  .tree summary {
    list-style: none;
  }
  .tree summary::-webkit-details-marker {
    display: none;
  }
  .file {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    text-align: left;
    padding: 3px 6px 3px 18px;
    border-radius: 4px;
    font-size: 13px;
  }
  .file:hover {
    background: #f3f5f9;
    filter: none;
  }
  .file[aria-current='true'] {
    background: #eef2fb;
    color: var(--blue);
    font-weight: 600;
  }
  .fname {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .viewer {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .vhead {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid #e5e7eb;
    background: #fafbfc;
  }
  pre {
    margin: 0;
    padding: 12px;
    overflow: auto;
    flex: 1;
    font-size: 12px;
    line-height: 1.55;
    tab-size: 2;
  }
  .empty {
    color: var(--muted);
    padding: 16px;
  }
  footer.actions {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 10px 16px;
    margin: 0 -16px;
    background: white;
    border-top: 1px solid #e5e7eb;
    box-shadow: 0 -2px 8px #0000000a;
  }
  .buttons {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .btn {
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    min-height: 36px;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .copied {
    font-size: 13px;
    color: var(--muted);
  }
  .cmd {
    display: block;
    overflow-x: auto;
    white-space: nowrap;
    background: #f6f8fb;
    border-radius: 6px;
    padding: 6px 10px;
    user-select: all;
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 640px) {
    .browser {
      grid-template-columns: 1fr;
      max-height: none;
    }
    .tree {
      border-right: 0;
      border-bottom: 1px solid #e5e7eb;
      max-height: 320px;
    }
    pre {
      max-height: 60vh;
    }
  }
</style>
