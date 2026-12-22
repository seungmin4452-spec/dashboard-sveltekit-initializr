import { describe, expect, it } from 'vitest';
import { StarterValidationError } from '../src/errors.ts';
import { resolveFeatures } from '../src/resolve.ts';
import type { StarterMetadata } from '../src/types.ts';
import { testMeta } from './helpers.ts';

const r = (features: string[], meta: StarterMetadata = testMeta) => resolveFeatures({ features }, meta);

describe('resolveFeatures', () => {
  it('빈 요청', () => {
    expect(r([])).toEqual({ features: [], notices: [] });
  });

  it('메타데이터 순서로 정렬하고 중복을 없앤다', () => {
    expect(r(['delta', 'alpha', 'alpha'])).toEqual({ features: ['alpha', 'delta'], notices: [] });
  });

  it('requires 자동 추가와 알림', () => {
    expect(r(['gamma'])).toEqual({
      features: ['alpha', 'gamma'],
      notices: ['알파을(를) 켰습니다: 감마에 필요합니다.'],
    });
  });

  it('필요한 기능을 직접 요청했으면 알리지 않는다', () => {
    expect(r(['gamma', 'alpha'])).toEqual({ features: ['alpha', 'gamma'], notices: [] });
  });

  it('requires는 이어서 따라간다', () => {
    const meta: StarterMetadata = {
      ...testMeta,
      features: [
        { id: 'a', name: 'A', description: 'a', default: false, available: true },
        { id: 'b', name: 'B', description: 'b', default: false, available: true, requires: ['a'] },
        { id: 'c', name: 'C', description: 'c', default: false, available: true, requires: ['b'] },
      ],
    };
    const out = r(['c'], meta);
    expect(out.features).toEqual(['a', 'b', 'c']);
    expect(out.notices).toHaveLength(2);
  });

  it('conflicts: 메타데이터 순서상 앞선 기능을 남기고 뒤 기능을 빼며 알린다 (어느 쪽에 적혀도)', () => {
    expect(r(['delta', 'beta'])).toEqual({
      features: ['beta'],
      notices: ['델타을(를) 뺐습니다: 베타와(과) 함께 켤 수 없습니다.'],
    });
  });

  it('conflicts: 필요한 기능이 충돌하면 요청한 기능을 뺀다', () => {
    const meta: StarterMetadata = {
      ...testMeta,
      features: [
        { id: 'x', name: 'X', description: 'x', default: false, available: true, conflicts: ['y'] },
        { id: 'y', name: 'Y', description: 'y', default: false, available: true },
        { id: 'z', name: 'Z', description: 'z', default: false, available: true, requires: ['y'] },
      ],
    };
    expect(r(['x', 'z'], meta)).toEqual({
      features: ['x'],
      notices: ['Z을(를) 뺐습니다: X와(과) 함께 켤 수 없습니다 (필요한 Y 때문).'],
    });
  });

  it('알 수 없는 기능·준비 중 기능·준비 중 기능에 기대는 기능은 오류', () => {
    expect(() => r(['nope'])).toThrow(StarterValidationError);
    expect(() => r(['wip'])).toThrow(StarterValidationError);
    expect(() => r(['needs-wip'])).toThrow(/준비 중/);
  });
});
