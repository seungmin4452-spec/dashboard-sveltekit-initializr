<!-- D등급 현황 -->
<script lang="ts">
  import { fmt, pct, sum } from '@wiax/dashboard-ui/format';
  import type { Dash } from '#lib/dash.svelte.ts';
  import { dRows, D_LABELS, G, GRADE_KEYS } from '#lib/model.ts';

  let { d }: { d: Dash } = $props();
  // d 는 페이지가 한 번 만들어 넘기는 고정 객체라 초기값만 읽어도 된다.
  // svelte-ignore state_referenced_locally
  const m = d.m;
  const impact = ['영업이익', '총채권액', '연체액'];
  const impactKey = ['op', 'tot', 'od'] as const;
  const tiles = D_LABELS.map((label, k) => {
    const rows = dRows(m, k);
    const rated = m.cust.filter((r) => (G as readonly string[]).includes(r[GRADE_KEYS[k]])).length;
    return { label, k, count: rows.length, share: pct(rows.length, rated), impact: impact[k], amount: fmt(sum(rows, impactKey[k])) };
  });
</script>

<div class="wrap">
  <header>
    <div class="tools"><h1>D등급 현황</h1><small id="dWhen">{d.period}</small></div>
    <button class="btn" onclick={() => d.dOpen(-1)}>D등급 거래처 목록　›</button>
  </header>
  <div class="banner" id="dBanner">
    {#each ['D등급 거래처', '복수 항목 D등급', '세 항목 D'] as label, i (label)}
      <button onclick={() => d.dOpen(-1 - i)}>{label} <b>{fmt(dRows(m, -1 - i).length)}<small> 개소</small></b>　›</button>
    {/each}
  </div>
  <div id="dTiles">
    {#each tiles as t (t.k)}
      <button onclick={() => d.dOpen(t.k)}>
        <strong>{t.label} D등급<span>상세 보기　›</span></strong>
        <div class="big">{t.count}<small> 개소　·　평가 대상의 {t.share}</small></div>
        <div class="impact">{t.impact}<b>{t.amount}백만원</b></div>
      </button>
    {/each}
  </div>
  <section id="dByBU">
    <div class="line"><h2>BU별 D등급 거래처</h2><small>숫자를 선택하면 해당 거래처를 확인할 수 있습니다.　단위 개소</small></div>
    <table id="dBU">
      <thead><tr>{#each ['BU', 'D등급 거래처', '이익 D', '회전일 D', '연체 D', '복수 항목 D등급'] as h (h)}<th>{h}</th>{/each}</tr></thead>
      <tbody>
        {#each m.bu as bu, b (bu)}
          <tr>
            <td>{bu}</td>
            {#each [-1, 0, 1, 2, -2] as k (k)}
              <td><button onclick={() => d.dOpen(k, b)}>{fmt(dRows(m, k, b).length)}</button></td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
  <footer>
    <span>마감 등급 기준이며 중단은 별도로 표시합니다. 복수 항목 D등급은 두 항목 이상이 D인 거래처이며, 세 항목 D는 이익·회전일·연체 등급이 모두 D인 거래처입니다.</span>
  </footer>
</div>
