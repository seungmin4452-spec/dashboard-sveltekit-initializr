import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import Grid from '../src/Grid.svelte';
import type { GridColumn } from '../src/grid.ts';

interface Row {
  month: string;
  actual: number | null;
}
const columns: GridColumn<Row>[] = [
  { key: 'month', header: '기준월' },
  { key: 'actual', header: '실적', type: 'number', cellClass: (v) => (typeof v === 'number' && v < 0 ? 'bad' : undefined) },
];

test('서버 렌더: 표 의미 구조 · aria-sort · 숫자 형식 · 페이지', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, actual: i === 3 ? -1 : 1000 * (i + 1) }));
  const { body } = render(Grid<Row>, {
    props: { rows, columns, caption: '월별 실적', pageSize: 5, sort: [{ id: 'month', desc: false }] },
  });
  expect(body).toContain('<caption');
  expect(body).toContain('월별 실적');
  expect(body).toMatch(/<th scope="col"[^>]*aria-sort="ascending"/);
  expect(body).toMatch(/<th scope="col"[^>]*aria-sort="none"/);
  expect(body).toContain('<button type="button"');
  expect(body).toContain('1,000');
  expect(body).toContain('5,000');
  expect(body).not.toContain('6,000'); // 두 번째 페이지
  expect(body).toMatch(/class="right[^"]*bad/);
  expect(body).toContain('1–5 / 12행');
  expect(body).toContain('1 / 3');
  expect(body).toContain('type="search"');
});

test('서버 렌더: 빈 상태와 검색 끄기', () => {
  const { body } = render(Grid<Row>, { props: { rows: [], columns, caption: '빈 표', search: false } });
  expect(body).toContain('표시할 데이터가 없습니다.');
  expect(body).toContain('colspan="2"');
  expect(body).not.toContain('type="search"');
  expect(body).toContain('0행');
  expect(body).not.toContain('aria-label="다음 페이지"');
});
