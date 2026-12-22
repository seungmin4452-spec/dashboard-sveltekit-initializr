import { describe, expect, it } from 'vitest';
import { MAX_QUERY_VALUE, parseFeatureList, readQuery, toRequest, toSearch } from './query.ts';

const q = (s: string) => new URLSearchParams(s);

describe('parseFeatureList', () => {
  it('쉼표로 나누고 앞뒤 공백·빈 값·중복을 뺀다', () => {
    expect(parseFeatureList(' auth , ,log,auth,, ')).toEqual(['auth', 'log']);
    expect(parseFeatureList('')).toEqual([]);
    expect(parseFeatureList(' , ')).toEqual([]);
  });
});

describe('readQuery / toRequest', () => {
  it('features 쿼리가 없으면 기본 기능을 쓴다', () => {
    const r = readQuery(q('name=a&slug=feed&orgDb=feed'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.query.features).toBeNull();
    expect(toRequest(r.query, ['log']).features).toEqual(['log']);
  });

  it('features 쿼리가 있지만 비었으면 기능 없음', () => {
    const r = readQuery(q('name=a&slug=feed&orgDb=feed&features='));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.query.features).toEqual([]);
    expect(toRequest(r.query, ['log']).features).toEqual([]);
  });

  it('없는 값은 빈 문자열(검증은 starter-core가 한다)', () => {
    const r = readQuery(q(''));
    expect(r.ok && r.query).toEqual({ name: '', slug: '', orgDb: '', features: null });
  });

  it('값 하나가 너무 길면 이슈를 돌려준다(file 포함)', () => {
    const long = 'a'.repeat(MAX_QUERY_VALUE + 1);
    const r = readQuery(q(`name=${long}&slug=feed`));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues).toEqual([{ path: ['name'], message: expect.any(String) }]);

    const f = readQuery(q(`slug=feed&file=${long}`), ['file']);
    expect(f.ok).toBe(false);
    expect(readQuery(q(`slug=feed&file=${long}`)).ok).toBe(true);
    expect(readQuery(q(`name=${'a'.repeat(MAX_QUERY_VALUE)}`)).ok).toBe(true);
  });
});

describe('toSearch', () => {
  it('네 값을 고정 순서로 넣고 features는 비어도 넣는다(왕복 시 그대로 복원)', () => {
    const req = { name: '사료영업본부 (1)', slug: 'feed', orgDb: 'feed_db', features: [] };
    const s = toSearch(req);
    expect(s.startsWith('name=')).toBe(true);
    expect(s.endsWith('features=')).toBe(true);
    const r = readQuery(q(s));
    expect(r.ok && toRequest(r.query, ['log'])).toEqual(req);

    const withFeatures = { ...req, features: ['auth', 'db'] };
    const r2 = readQuery(q(toSearch(withFeatures)));
    expect(r2.ok && toRequest(r2.query, [])).toEqual(withFeatures);
  });
});
