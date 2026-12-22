<!-- 상세 팝업 내용. 어떤 팝업인지는 d.modal.kind 로 정한다. -->
<script lang="ts">
  import Grade from '@wiax/dashboard-ui/Grade.svelte';
  import LinePlot from '@wiax/dashboard-ui/LinePlot.svelte';
  import { fmt, pct } from '@wiax/dashboard-ui/format';
  import type { Dash, ModalState } from '#lib/dash.svelte.ts';
  import { GRADE_KEYS, matchQuery, newPeriod, profitStats, WARNINGS } from '#lib/model.ts';

  let { d, modal }: { d: Dash; modal: ModalState } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const ACTIVITY_COLS = ['BU', '담당자', '방문 횟수', '목표 방문', '목표 방문 비중', '방문일', '일평균 방문', '최근 활동 등급'];

  let lookup = $state('');
  const compareRows: [string, readonly { ton: number | null; op: number | null; pg: string }[]][] = [
    [m.meta['prev_ym'] || '전월', m.prev],
    [m.month, m.cust],
  ];

  /** 거래처 상세: 실적, 월별 이력, 개선 활동 */
  function detailOf(id: number) {
    const c = m.cust[id];
    return {
      c,
      status: m.raw.det_status.find((r) => r.code === c.code),
      plans: m.raw.det_plan.filter((r) => r.code === c.code).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
      history: m.raw.hist.filter((r) => r.code === c.code).sort((a, b) => a.ym.localeCompare(b.ym)),
    };
  }

  const rules = (() => {
    try {
      return Object.entries(JSON.parse(m.meta['기준'] || '{}') as Record<string, unknown>);
    } catch {
      return [];
    }
  })();
</script>

{#if modal.kind === 'customers'}
  <input type="search" id="lookup" placeholder="거래처 · 담당자 검색" bind:value={lookup} />
  <div class="scroll" id="hits">
    <table>
      <thead><tr>{#each ['거래처', 'BU', '담당자', '이익', '회전일', '연체', '톤', '이익(백만원)', '채권', '연체액'] as h (h)}<th>{h}</th>{/each}</tr></thead>
      <tbody>
        {#each modal.rows.filter((r) => matchQuery(r, lookup)) as r (r.id)}
          <tr onclick={() => d.detail(r.id)}>
            <td>{r.name}</td><td>{r.bu}</td><td>{r.mgr_name}</td>
            {#each GRADE_KEYS as k (k)}<td><Grade value={r[k]} /></td>{/each}
            <td>{fmt(r.ton)}</td><td>{fmt(r.op)}</td><td>{fmt(r.tot)}</td><td>{fmt(r.od)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if modal.kind === 'detail'}
  {@render detail(detailOf(modal.id))}
{:else if modal.kind === 'reps'}
  <table>
    <thead><tr>{#each ACTIVITY_COLS as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      {#each modal.rows as r (r.mid)}
        <tr onclick={() => d.repDetail(r)}>
          <td>{r.bu || '미배정'}</td><td>{r.name}</td><td>{fmt(r.nv)}</td><td>{fmt(r.ntg)}</td><td>{pct(r.ntg, r.nv)}</td>
          <td>{fmt(r.nd)}</td><td>{r.nd ? fmt((r.nv ?? 0) / r.nd) : '–'}</td><td><Grade value={r.ag} /></td>
        </tr>
      {/each}
    </tbody>
  </table>
{:else if modal.kind === 'repDetail'}
  <table>
    <thead><tr>{#each ['주 시작일', '방문', '목표 방문', '방문일', '일평균', '활동 등급'] as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      {#each m.reps.filter((r) => modal.kind === 'repDetail' && r.mid === modal.rep.mid).sort((a, b) => a.wk.localeCompare(b.wk)) as r (r.wk)}
        <tr><td>{r.wk}</td><td>{fmt(r.nv)}</td><td>{fmt(r.ntg)}</td><td>{fmt(r.nd)}</td><td>{fmt(r.dv)}</td><td><Grade value={r.ag} /></td></tr>
      {/each}
    </tbody>
  </table>
{:else if modal.kind === 'weekly'}
  <table>
    <thead><tr>{#each ['BU', '담당자', '전주(t)', '금주(t)', '전월 주평균(t)', '매출 등급'] as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      {#each modal.rows as r (r.mid)}
        <tr><td>{r.bu}</td><td>{r.name}</td><td>{fmt(r.prev)}</td><td>{fmt(r.cur)}</td><td>{fmt(r.pmw)}</td><td><Grade value={r.sg} /></td></tr>
      {/each}
    </tbody>
  </table>
{:else if modal.kind === 'chart'}
  <LinePlot points={modal.points} unit="톤" />
  <table>
    <thead><tr><th>기간</th><th>판매량(t)</th></tr></thead>
    <tbody>{#each modal.points as [x, v] (x)}<tr><td>{x}</td><td>{fmt(v)}</td></tr>{/each}</tbody>
  </table>
{:else if modal.topic === 'criteria'}
  <p class="info">이익은 pg, 회전일은 dg, 연체는 og 기준입니다. 연체 등급에는 약정 이행률도 반영됩니다. 미평가와 중단은 합계에 포함됩니다. kg당 이익은 이익 자료가 있는 거래처의 판매량 기준입니다.</p>
  <table>
    <thead><tr><th>기준</th><th>설정값</th></tr></thead>
    <tbody>{#each rules as [k, v] (k)}<tr><td>{k}</td><td>{JSON.stringify(v)}</td></tr>{/each}</tbody>
  </table>
{:else if modal.topic === 'rules'}
  <table>
    <thead><tr><th>항목</th><th>조건</th></tr></thead>
    <tbody>{#each WARNINGS as [title, , rule] (title)}<tr><td>{title}</td><td>{rule}</td></tr>{/each}</tbody>
  </table>
  <p class="info">경보 대상 채권은 중복 거래처를 제외합니다. 연체 등급은 약정 이행률과 연체액을 함께 반영합니다.</p>
{:else if modal.topic === 'basis'}
  <p>주간은 담당자별 최근 10주 판매량입니다. 월간은 거래처별 마감 이력입니다. 거래처별 약정과 실적은 마감월 기준이며, 전월 비교는 동일 거래처 코드로 연결합니다. 미래 예상량과 전년 실적은 원천에 없습니다.</p>
{:else if modal.topic === 'actRules'}
  <p>담당자별 방문 횟수와 목표 거래처 방문 횟수를 집계합니다. 월간은 가장 최근 완료 주의 종료일과 같은 달에 끝난 주차의 합입니다. 신규 영입은 별도 계산월 기준이며 담당자별 활동은 BU 배정 인원 기준입니다. 판매 단계와 농장별 방문 이력은 제공되지 않습니다.</p>
{:else if modal.topic === 'compare'}
  <table>
    <thead><tr>{#each ['기간', '거래처', '톤', '영업이익(백만원)', '원/kg'] as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      {#each compareRows as [label, rows] (label)}
        <tr><td>{label}</td>{#each profitStats(rows) as v, i (i)}<td>{fmt(v)}</td>{/each}</tr>
      {/each}
    </tbody>
  </table>
{:else if modal.topic === 'newAccounts'}
  <p class="info">{newPeriod(m)}</p>
  <table>
    <thead><tr><th>담당자</th><th>신규 영입 건수</th></tr></thead>
    <tbody>
      {#each [...m.raw.newacc].sort((a, b) => (b.cnt ?? 0) - (a.cnt ?? 0)) as r (r.mgr_name)}<tr><td>{r.mgr_name}</td><td>{fmt(r.cnt)}</td></tr>{/each}
    </tbody>
  </table>
{/if}

{#snippet detail({ c, status, plans, history }: ReturnType<typeof detailOf>)}
  <p class="info">{[c.bu, c.sp, c.mgr_name, m.month].join(' · ')}　금액 백만원</p>
  <table>
    <thead><tr>{#each ['이익', '회전일', '연체', '판매량(t)', '영업이익', '총채권', '연체액', '약정(t)'] as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      <tr>
        {#each GRADE_KEYS as k (k)}<td><Grade value={c[k]} /></td>{/each}
        {#each [c.ton, c.op, c.tot, c.od, c.ct] as v, i (i)}<td>{fmt(v)}</td>{/each}
      </tr>
    </tbody>
  </table>
  <h3>월별 실적</h3>
  <table>
    <thead><tr>{#each ['월', '판매량(t)', '영업이익', '채권', '연체', '수금'] as h (h)}<th>{h}</th>{/each}</tr></thead>
    <tbody>
      {#each history as h (h.ym)}<tr><td>{h.ym}</td><td>{fmt(h.ton)}</td><td>{fmt(h.op)}</td><td>{fmt(h.tot)}</td><td>{fmt(h.od)}</td><td>{fmt(h.paid)}</td></tr>{/each}
    </tbody>
  </table>
  <h3>개선 활동 · {status?.ok || '–'}　기한 {status?.due || '–'}</h3>
  {#if plans.length}
    <table>
      <thead><tr>{#each ['월', '영역', '항목', '내용'] as h (h)}<th>{h}</th>{/each}</tr></thead>
      <tbody>{#each plans as p (p.seq)}<tr><td>{p.ym}</td><td>{p.a}</td><td>{p.label}</td><td>{p.text}</td></tr>{/each}</tbody>
    </table>
  {:else}등록된 계획 없음{/if}
{/snippet}
