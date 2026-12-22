<!-- 거래처 목록 (이익·채권 공통): 필터, 정렬, 합계 -->
<script lang="ts">
  import Grade from '@wiax/dashboard-ui/Grade.svelte';
  import { fmt, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { DIMS, G, GRADE_KEYS, group, matchQuery, profitStats, RISK, RISK_LABELS, type Customer } from '#lib/model.ts';

  let { d, debt }: { d: Dash; debt: boolean } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const TEXT = ['name', 'bu', 'sp', 'mgr_name'];
  const SUM = ['ton', 'amt', 'tot', 'od', 'op'];
  const cols = $derived(
    debt
    ? ['name', 'bu', 'dg', 'og', 'ton', 'amt', 'tot', 'od', 'cd', 'td', 'sr', 'rate', 'op']
    : ['bu', 'name', 'sp', 'mgr_name', 'pg', 'ton', 'op', 'opk'],
  );
  const labels = $derived(
    debt
    ? ['거래처', 'BU', '회전일 등급', '연체 등급', '판매량', '매출액', '총채권', '연체액', '약정일', '회전일', '담보율(%)', '이행률(%)', '영업이익']
    : ['BU', '거래처명', '축종', '담당자', '등급', '매출량(t)', '영업이익(백만원)', '원/kg'],
  );

  let view: HTMLDivElement;

  const rows = $derived.by(() => {
    const base = debt
      ? m.cust.filter(RISK[d.warningFilter]).filter((r) => (!d.cg || r.dg === d.cg) && (!d.ag || r.og === d.ag))
      : group(m.cust, [...G, '기타'][d.gradeFilter] ?? '합계');
    const q = debt ? d.dq : d.query;
    const names = [m.bu, m.species];
    const a = base.filter(
      (r) => d.filters.every((f, i) => f < 0 || r[DIMS[i]] === names[i][f]) && matchQuery(r, q),
    );
    const key = d.sort as keyof Customer;
    const textual = TEXT.includes(d.sort) || (GRADE_KEYS as readonly string[]).includes(d.sort);
    return a.sort((x, y) =>
      d.dir * (textual ? String(x[key] ?? '').localeCompare(String(y[key] ?? ''), 'ko') : Number(x[key] ?? 0) - Number(y[key] ?? 0)),
    );
  });

  const totals = $derived(
    cols.map((k, i) =>
      !i ? '합계' : SUM.includes(k) ? fmt(sum(rows, k as keyof Customer)) : k === 'opk' ? fmt(profitStats(rows)[3]) : '',
    ),
  );

  $effect(() => {
    void rows;
    if (view) view.scrollTop = 0;
  });

  const cell = (r: Customer, k: string) => (k in r ? (r[k as keyof Customer] as string | number | null) : null);
</script>

<section id={debt ? 'dlist' : 'list'}>
  <div class="line">
    {#if debt}
      <h2 id="dcount">{fmt(rows.length)}개소</h2>
      <div class="tools">
        <select id="warningFilter" aria-label="경보 구분" bind:value={d.warningFilter}>
          {#each RISK_LABELS as label, i (label)}<option value={i}>{label}</option>{/each}
        </select>
        <select id="cg" aria-label="회전일등급" bind:value={d.cg}>
          <option value="">회전일 전체</option>
          {#each [...G, '중단'] as g (g)}<option>{g}</option>{/each}
        </select>
        <select id="ag" aria-label="연체등급" bind:value={d.ag}>
          <option value="">연체 전체</option>
          {#each [...G, '중단'] as g (g)}<option>{g}</option>{/each}
        </select>
        <input type="search" id="dq" placeholder="거래처 · 담당자 검색" bind:value={d.dq} />
      </div>
    {:else}
      <div class="tools">
        <h2 id="caption">{fmt(rows.length)}개소</h2>
        <small>거래처를 클릭하면 월별 실적과 개선 활동을 확인할 수 있습니다.</small>
      </div>
      <div class="tools">
        <select id="filter" aria-label="등급 선택" bind:value={d.gradeFilter}>
          <option value={-1}>전체 등급</option>
          {#each G as g, i (g)}<option value={i}>{g}등급</option>{/each}
          <option value={4}>미평가</option>
        </select>
        <input id="query" type="search" placeholder="거래처명 · 담당자 검색" bind:value={d.query} />
      </div>
    {/if}
  </div>
  <div id={debt ? 'dview' : 'viewport'} bind:this={view}>
    <table>
      <thead id={debt ? 'dh' : 'sortHead'}>
        <tr>
          {#each cols as k, i (k)}
            <th class={{ sorted: d.sort === k }} aria-sort={d.sort !== k ? 'none' : d.dir === 1 ? 'ascending' : 'descending'}>
              <button onclick={() => d.order(k)}>{labels[i]}{d.sort === k ? (d.dir === 1 ? ' ↑' : ' ↓') : ' ↕'}</button>
            </th>
          {/each}
        </tr>
      </thead>
      <tbody id={debt ? 'dr' : 'rows'}>
        {#each rows as r (r.id)}
          <tr onclick={() => d.detail(r.id)}>
            {#each cols as k (k)}
              <td>
                {#if k === 'name'}<button>{r.name}</button>{#if debt}<small>{r.mgr_name}</small>{/if}
                {:else if TEXT.includes(k)}{cell(r, k)}
                {:else if (GRADE_KEYS as readonly string[]).includes(k)}<Grade value={String(cell(r, k) ?? '')} />
                {:else}{fmt(cell(r, k) as number | null)}{/if}
              </td>
            {/each}
          </tr>
        {:else}
          <tr><td colspan={cols.length}>조건에 맞는 거래처가 없습니다. 선택을 초기화해 주세요.</td></tr>
        {/each}
      </tbody>
      <tfoot id={debt ? 'debtFoot' : 'profitFoot'}>
        <tr>{#each totals as t, i (i)}<td>{t}</td>{/each}</tr>
      </tfoot>
    </table>
  </div>
</section>
