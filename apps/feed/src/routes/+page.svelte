<!-- 사료영업본부 대시보드 셸: 상단 메뉴, 왼쪽 탐색, 메뉴별 3단계 화면, 상세 팝업 -->
<script lang="ts">
  import { tick } from 'svelte';
  import Modal from '@wiax/dashboard-ui/Modal.svelte';
  import { Dash } from '#lib/dash.svelte.ts';
  import DHome from '#lib/components/DHome.svelte';
  import Logo from '#lib/components/Logo.svelte';

  let { data } = $props();
  // svelte-ignore state_referenced_locally
  const d = new Dash(data.snapshot, data.origin);

  const MENUS = [
    { id: 'pages', title: '이익 관리', top: 'tab0', stages: ['profitStart', 'one', 'two'], items: ['이익 중점 현황', '등급별 이익 현황', '거래처별 이익'] },
    { id: 'debt', title: '채권 관리', top: 'dt0', stages: ['debtStart', 'overview', 'ledger'], items: ['채권 중점 현황', '채권 조기경보', '거래처별 채권'] },
    { id: 'sales', title: '매출 관리', top: 'sTab', stages: ['salesStart', 'sHome', 'sClients'], items: ['매출 중점 현황', '매출량 현황', '거래처별 매출'] },
    { id: 'activity', title: '활동 관리', top: 'actTab', stages: ['actStart', 'actOrg', 'actFarms'], items: ['활동 중점 현황', '판매4단계 및 영업 활동', '담당자별 활동'] },
  ];
  const HBH = 'https://hbhsite.sunjin.com/p/feed-sales';

  const panels: HTMLElement[] = [];
  const el = (id: string) => document.getElementById(id)!;
  const stageY = (k: number, n: number) =>
    el(MENUS[k].stages[n]).getBoundingClientRect().top - el(MENUS[k].stages[0]).getBoundingClientRect().top;
  function currentStage(k: number) {
    const p = panels[k];
    const y = p.scrollTop + p.clientHeight * 0.49;
    return y >= stageY(k, 2) ? 2 : y >= stageY(k, 1) ? 1 : 0;
  }

  async function navTo(k: number, n: number) {
    const changed = d.focused !== k;
    d.ensure(k);
    d.stage = n;
    await d.ready();
    await tick();
    if (d.focused !== k || !d.screens) return;
    panels[k].scrollTo({ top: stageY(k, n), behavior: changed ? 'instant' : 'smooth' });
  }
  d.navTo = navTo;

  function focusOpen(k: number) {
    if (d.focused === k) return navTo(k, 0);
    navTo(k, 0);
  }

  /* 휠 한 번에 한 단계씩 이동 (화면이 충분히 클 때). 표 안쪽 스크롤은 그대로 둔다. */
  $effect(() => {
    const cleanups = panels.map((panel, k) => {
      let until = 0;
      let lastDir = 0;
      const onScroll = () => {
        if (!panel.hidden) d.stage = currentStage(k);
      };
      const onWheel = (e: WheelEvent) => {
        const tall = MENUS[k].stages.some((id) => el(id).clientHeight > panel.clientHeight + 1);
        if (e.ctrlKey || d.modalOpen || innerWidth <= 980 || Math.abs(e.deltaY) < Math.abs(e.deltaX) || !e.deltaY || tall) return;
        const inner = (e.target as Element).closest('#viewport,#dview,.sScroll,.scroll');
        const dir = Math.sign(e.deltaY);
        if (inner && ((dir < 0 && inner.scrollTop > 1) || (dir > 0 && inner.scrollTop + inner.clientHeight < inner.scrollHeight - 1))) return;
        e.preventDefault();
        if (performance.now() < until && lastDir === dir) return;
        const next = currentStage(k) + dir;
        if (next >= 0 && next <= 2) {
          navTo(k, next);
          until = performance.now() + 520;
          lastDir = dir;
        }
      };
      panel.addEventListener('scroll', onScroll);
      panel.addEventListener('wheel', onWheel, { passive: false });
      return () => {
        panel.removeEventListener('scroll', onScroll);
        panel.removeEventListener('wheel', onWheel);
      };
    });
    return () => cleanups.forEach((c) => c());
  });
</script>

<!-- 포인터·키보드가 들어오면 메뉴 화면과 나머지 데이터를 미리 받아 둔다 -->
<svelte:body onpointerover={d.ready} onfocusin={d.ready} />

<div id="top">
  <Logo />
  <strong>사료영업본부 대시보드</strong>
  <button class={["dNav", { sel: d.focused === -1 }]} onclick={d.homeD}>D등급 현황</button>
  {#each MENUS as menu, k (menu.id)}
    <button class={[menu.top, { sel: d.focused === k }]} onclick={() => focusOpen(k)}>{menu.title}</button>
  {/each}
  <a class="tab2" href={HBH} target="_blank" rel="noopener" title="새 창에서 열기">영업사원별 실적 ↗</a>
  <div class="seg">
    <button class={{ on: d.focused >= 2 && d.sw }} id="weekly" disabled={d.focused < 2} onclick={() => d.periodSet(true)}>주간</button>
    <button class={{ on: d.focused < 2 || !d.sw }} id="monthly" onclick={() => d.periodSet(false)}>월간</button>
  </div>
  <span id="period" title="{d.origin} · 동기화 {new Date(data.updated).toLocaleString('ko-KR')}">{d.period}</span>
</div>

<aside>
  <strong>사료영업본부</strong>
  <nav>
    <button class={["dNav", { sel: d.focused === -1 }]} onclick={d.homeD}>D등급 현황</button>
    <a class="tab2" href={HBH} target="_blank" rel="noopener" title="새 창에서 열기">영업사원별 실적 ↗</a>
    {#each MENUS as menu, k (menu.id)}
      <div role="button" tabindex="0" style="cursor:pointer" onclick={() => focusOpen(k)} onkeydown={(e) => e.key === 'Enter' && focusOpen(k)}>
        {k + 1}. {menu.title} <span>-</span>
      </div>
      {#each menu.items as item, n (item)}
        <button class={{ sel: d.focused === k && d.stage === n }} onclick={() => (n === 0 ? focusOpen(k) : navTo(k, n))}>{item}</button>
      {/each}
    {/each}
  </nav>
  <small>사료영업본부 · {d.origin}</small>
</aside>

<main id="dHome" hidden={d.focused !== -1}><DHome {d} /></main>

{#each MENUS as menu, k (menu.id)}
  <!-- 선택한 메뉴만 그린다: 첫 화면의 DOM·하이드레이션 비용을 D등급 현황만큼으로 줄인다 -->
  <main id={menu.id} hidden={d.focused !== k} bind:this={panels[k]}>
    {#if d.focused === k}
      {#if d.screens}
        <div id={menu.stages[0]} class="page isFocus"><d.screens.FocusHome {d} {k} /></div>
        {#if k === 0}<d.screens.Profit {d} />{:else if k === 1}<d.screens.Debt {d} />{:else if k === 2}<d.screens.Sales {d} />{:else}<d.screens.Activity {d} />{/if}
      {:else}
        <div class="page isFocus"><p class="info">{d.loadError || '불러오는 중…'}</p></div>
      {/if}
    {/if}
  </main>
{/each}

<Modal bind:open={d.modalOpen} title={d.modal?.title ?? ''}>
  {#if d.modal}
    {#if d.screens}
      {#key d.modal}<d.screens.Popups {d} modal={d.modal} />{/key}
    {:else}
      <p class="info">{d.loadError || '불러오는 중…'}</p>
    {/if}
  {/if}
</Modal>
