<!-- 메뉴별 중점 현황 (첫 화면) -->
<script lang="ts">
  import { fmt, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { activityCards, issueCards, newPeriod, weeklyCards, type ActivityRow, type Customer, type FocusCard, type WeeklyRow } from '#lib/model.ts';

  let { d, k }: { d: Dash; k: number } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const TITLES = ['이익 관리', '채권 관리', '매출 관리', '활동 중점 현황'];
  const NEXT = ['등급별 이익 현황', '채권 조기경보', '매출량 현황', '판매4단계 및 영업 활동'];
  const RULES = ['criteria', 'rules', 'basis', 'actRules'] as const;

  const weeklySales = $derived(k === 2 && d.sw);
  const cards = $derived<FocusCard<{ bu: string }>[]>(
    k === 3 ? activityCards(d.activity) : weeklySales ? weeklyCards(m) : issueCards(m, k),
  );
  const note = $derived(
    k === 3
      ? sum(d.activity, 'nv') === 0
        ? '원본 주간 방문 집계가 모두 0건입니다. 활동 등록 여부를 확인하세요.'
        : `목표 방문은 방문 횟수 기준입니다. 신규 영입은 ${newPeriod(m)} 기준입니다.`
      : weeklySales
        ? '직전 주와 비교한 담당자별 실적입니다.'
        : '월 마감 기준 · 항목 간 중복이 있습니다.',
  );

  const rowsOf = (c: FocusCard<{ bu: string }>, b = -1) => c.rows.filter((r) => b < 0 || r.bu === m.bu[b]);
  const count = (c: FocusCard<{ bu: string }>, b = -1) => {
    const rows = rowsOf(c, b);
    return c.totalKey ? sum(rows as Record<string, unknown>[], c.totalKey) : rows.length;
  };

  function open(i: number, b = -1) {
    const c = cards[i];
    const rows = rowsOf(c, b);
    if (k === 3) return d.reps(c.title, rows as ActivityRow[]);
    if (weeklySales) return d.weekly(c.title, rows as WeeklyRow[]);
    d.customers(c.title, rows as Customer[]);
  }
</script>

<div id="focusHome">
  <div class="wrap">
    <header>
      <div><h1>{TITLES[k]}</h1><span class="whenF">{d.period}</span></div>
      <div class="tools">
        <button class="btn" onclick={() => d.text(RULES[k])}>관리 기준</button>
        <button class="btn primary" onclick={() => d.navTo(k, 1)}>{NEXT[k]}　›</button>
      </div>
    </header>
    <div class="tilesF">
      {#each cards as c, i (c.title)}
        <button onclick={() => open(i)}>
          <strong>{c.title}<span>상세 보기 ›</span></strong>
          <div class="quantity">{fmt(count(c))}<small>{c.unit}</small></div>
          <div class="metric">{c.label}<b>{c.value}</b></div>
        </button>
      {/each}
    </div>
    <section>
      <div class="line"><h2>BU별 관리 대상</h2><small>숫자를 선택하면 상세 내역이 열립니다.</small></div>
      <table>
        <thead><tr><th>BU</th>{#each cards as c (c.title)}<th>{c.title}</th>{/each}</tr></thead>
        <tbody>
          {#each m.bu as bu, b (bu)}
            <tr>
              <td>{bu}</td>
              {#each cards as c, i (c.title)}<td><button onclick={() => open(i, b)}>{fmt(count(c, b))}</button></td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
    <footer>
      <span>{note}</span>
      <button class="link" onclick={() => d.navTo(k, 1)}>01 / 03　{NEXT[k]} ↓</button>
    </footer>
  </div>
</div>
