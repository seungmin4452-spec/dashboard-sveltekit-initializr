<!-- 채권 관리: 채권 조기경보(#overview) · 거래처별 채권(#ledger) -->
<script lang="ts">
  import Grade from '@wiax/dashboard-ui/Grade.svelte';
  import { fmt, pct, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { eok, RISK, WARNINGS } from '#lib/model.ts';
  import Ledger from './Ledger.svelte';
  import Matrix from './Matrix.svelte';

  let { d }: { d: Dash } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const COLORS = ['#157c67', '#78879c', '#c48a22', '#bb3537'];
  const total = sum(m.cust, 'tot');

  const alerts = WARNINGS.map(([title, test], i) => ({ title, i, rows: m.cust.filter(test) }));
  const balances = ['총채권', '경보 대상 채권', '회전일 D 채권', '중단채권'].map((title, i) => ({ title, i, rows: m.cust.filter(RISK[i]) }));
  const quality = [...m.bu, '합계'].map((name, i) => {
    const rows = m.cust.filter((r) => i === m.bu.length || r.bu === name);
    const t = sum(rows, 'tot');
    return {
      name,
      b: i === m.bu.length ? -1 : i,
      rows,
      risk: pct(sum(rows.filter(RISK[1]), 'tot'), t),
      dist: ['A', 'B', 'C', 'D'].map((g) => (t ? Math.round((sum(rows.filter((r) => r.dg === g), 'tot') * 100) / t) : 0)),
      dRows: rows.filter(RISK[2]),
      stop: rows.filter(RISK[3]),
    };
  });
  const top = m.cust
    .filter(RISK[4])
    .sort((a, b) => (b.od ?? 0) - (a.od ?? 0))
    .slice(0, 5)
    .map((r) => ({ r, warn: WARNINGS.filter((w) => w[1](r)).slice(-2).map((w) => w[0]).join(' · ') }));
</script>

<div class="page" id="overview">
  <header>
    <div class="tools"><h1>채권 조기경보</h1><small>{m.month} 말</small></div>
    <div class="tools">
      <button class="link" onclick={() => d.navTo(1, 0)}>채권 중점 현황 ↑</button>
      <button class="btn" onclick={() => d.text('rules')}>경보·등급 기준</button>
      <button class="btn primary" onclick={() => d.drill()}>거래처별 채권 ↓</button>
    </div>
  </header>
  <section id="warnings">
    <div class="line"><h2>경보 관리 항목</h2><small id="warnCount">월 마감 · 항목 간 중복 포함</small></div>
    <div id="alerts">
      {#each alerts as a (a.title)}
        <button class={{ hot: a.i === 2 || a.i === 5 }} onclick={() => d.drill(5 + a.i)}>
          {a.title}<b>{fmt(a.rows.length)}<small> 개소</small></b><small>채권 {eok(a.rows)}억원</small>
        </button>
      {/each}
    </div>
  </section>
  <div id="debtMid">
    <section>
      <div class="line"><h2>채권 현황</h2><small>단위 억원</small></div>
      <div id="balances">
        {#each balances as bal (bal.title)}
          <button onclick={() => d.drill(bal.i)}>
            {bal.title}<b>{eok(bal.rows)} <small>억원</small></b><small>{fmt(bal.rows.length)}개소　{pct(sum(bal.rows, 'tot'), total)}</small>
          </button>
        {/each}
      </div>
    </section>
    <section>
      <div class="line"><h2>BU별 채권 건전성</h2><small>채권액 기준 · 억원</small></div>
      <div id="quality">
        <table>
          <thead><tr>{#each ['BU', '총채권', '경보 비중', '회전일 등급 비중', 'D등급', '중단'] as h (h)}<th>{h}</th>{/each}</tr></thead>
          <tbody>
            {#each quality as q (q.name)}
              <tr onclick={() => d.drill(0, q.b)}>
                <td>{q.name}</td><td>{eok(q.rows)}</td><td>{q.risk}</td>
                <td>
                  <div class="dist">
                    {#each q.dist as n, j (j)}<span style="background:{COLORS[j]};width:{n}%">{n > 5 ? n : ''}</span>{/each}
                  </div>
                </td>
                <td>{eok(q.dRows)}</td><td>{eok(q.stop)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div id="key">{#each COLORS as c, i (c)}<span><i style="background:{c}"></i>{'ABCD'[i]}</span>{/each}</div>
    </section>
  </div>
  <section id="priority">
    <div class="line">
      <div class="tools"><h2>중점 관리 거래처</h2><small>연체채권액 상위 5개소 · 백만원</small></div>
      <button class="link" onclick={() => d.drill(4)}>연체 거래처 전체 보기 ›</button>
    </div>
    <div id="focusTable">
      <table>
        <thead><tr>{#each ['거래처', 'BU', '담당자', '회전일 등급', '연체 등급', '총채권', '연체채권', '주요 경보'] as h (h)}<th>{h}</th>{/each}</tr></thead>
        <tbody>
          {#each top as { r, warn } (r.id)}
            <tr onclick={() => d.detail(r.id)}>
              <td>{r.name}</td><td>{r.bu}</td><td>{r.mgr_name}</td><td><Grade value={r.dg} /></td><td><Grade value={r.og} /></td>
              <td>{fmt(r.tot)}</td><td>{fmt(r.od)}</td><td>{warn}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  <footer>
    <span>경보·채권 카드 또는 BU를 선택하면 해당 거래처 목록으로 이동합니다.</span>
    <button class="link" onclick={() => d.navTo(1, 2)}>02 / 03　거래처별 채권 ↓</button>
  </footer>
</div>

<div class="page" id="ledger">
  <header>
    <div class="tools"><h1>거래처별 채권</h1><small>{m.month} 말 · 금액 백만원 / 매출량 톤 / 회전일 일</small></div>
    <div class="tools">
      <button class="btn" onclick={() => d.drill()}>선택 초기화</button>
      <button class="link" onclick={() => d.navTo(1, 1)}>03 / 03　채권 조기경보 ↑</button>
    </div>
  </header>
  <div class="pair"><Matrix {d} k={0} debt /><Matrix {d} k={1} debt /></div>
  <Ledger {d} debt />
  <footer><span>BU·축종을 함께 선택할 수 있습니다. 거래처를 누르면 채권 상세와 관리 과제가 열립니다.</span></footer>
</div>
