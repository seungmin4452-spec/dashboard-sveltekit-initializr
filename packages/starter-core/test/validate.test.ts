import { describe, expect, it } from 'vitest';
import { StarterValidationError } from '../src/errors.ts';
import { checkRequest, validateMetadata, validateRequest } from '../src/validate.ts';
import { req, testMeta } from './helpers.ts';

function issuesFor(input: unknown) {
  const r = checkRequest(input, testMeta);
  return r.ok ? [] : r.issues;
}

describe('name', () => {
  it('0자 거부, 1자·40자 허용, 41자 거부', () => {
    expect(issuesFor(req({ name: '' }))[0]?.path).toEqual(['name']);
    expect(issuesFor(req({ name: '가' }))).toEqual([]);
    expect(issuesFor(req({ name: '가'.repeat(40) }))).toEqual([]);
    expect(issuesFor(req({ name: '가'.repeat(41) }))[0]?.path).toEqual(['name']);
  });

  it('영문·혼합 40자 경계', () => {
    expect(issuesFor(req({ name: 'a'.repeat(40) }))).toEqual([]);
    expect(issuesFor(req({ name: 'a'.repeat(41) }))).not.toEqual([]);
  });

  it('허용 목록: 정상 이름 통과', () => {
    for (const name of ['사료영업본부', 'Sales Team (A&B)', '영업·마케팅', '사료 영업본부 (2팀) & 기획-1', 'team_2.0', 'A']) {
      expect(issuesFor(req({ name })), name).toEqual([]);
    }
  });

  it('허용 목록: 코드·줄 구분·제어·양방향 문자 거부 (보안 M1·M2 재현 사례)', () => {
    const bad = [
      'x */ process.exit(7) /*',
      'a\u2028j:\u2028  script: id',
      'a\u2029b',
      'a\u0085b',
      'a\u202eb',
      'a\u009b2Jb',
      'a\u200bb',
      'a\ufeffb',
      '영\n업',
      'a\tb',
      '<script>', '{x}', 'a"b', "a'b", 'a`b', 'a\\b', '$x', 'a/b', 'a*b', 'a#b', 'a:b', 'a;b', 'a%b',
      '😀',
      'ㄱㄴ',
      ' 영업', '영업 ',
    ];
    for (const name of bad) {
      expect(issuesFor(req({ name })), JSON.stringify(name)).not.toEqual([]);
    }
  });
});

describe('slug', () => {
  it('정규식 경계: 2자·31자 허용, 1자·32자 거부', () => {
    expect(issuesFor(req({ slug: 'ab' }))).toEqual([]);
    expect(issuesFor(req({ slug: 'a' + 'b'.repeat(30) }))).toEqual([]);
    expect(issuesFor(req({ slug: 'a' }))).not.toEqual([]);
    expect(issuesFor(req({ slug: 'a' + 'b'.repeat(31) }))).not.toEqual([]);
  });

  it('형식 위반 거부', () => {
    for (const slug of ['1feed', '-feed', 'Feed', 'fe_ed', 'fe.ed', 'fe/ed', '../x', 'fe ed', '피드', '']) {
      expect(issuesFor(req({ slug })), slug).not.toEqual([]);
    }
    expect(issuesFor(req({ slug: 'feed-2' }))).toEqual([]);
  });

  it('예약어 거부', () => {
    for (const slug of ['admin', 'api', 'health', 'starter']) {
      const issues = issuesFor(req({ slug }));
      expect(issues[0]?.path, slug).toEqual(['slug']);
      expect(issues[0]?.message).toContain('예약어');
    }
    expect(issuesFor(req({ slug: 'admins' }))).toEqual([]);
  });
});

describe('orgDb', () => {
  it('정규식 경계', () => {
    expect(issuesFor(req({ orgDb: 'ab' }))).toEqual([]);
    expect(issuesFor(req({ orgDb: 'feed_sales_2' }))).toEqual([]);
    expect(issuesFor(req({ orgDb: 'a' + 'b'.repeat(30) }))).toEqual([]);
    for (const orgDb of ['a', 'a' + 'b'.repeat(31), 'feed-sales', '_feed', '1feed', 'Feed', 'feed;drop', '../x']) {
      expect(issuesFor(req({ orgDb })), orgDb).not.toEqual([]);
    }
  });
});

describe('features', () => {
  it('알 수 없는 기능 거부', () => {
    const issues = issuesFor(req({ features: ['alpha', 'nope'] }));
    expect(issues).toEqual([{ path: ['features', 1], message: expect.stringContaining('알 수 없는 기능') }]);
  });

  it('준비 중 기능 거부', () => {
    const issues = issuesFor(req({ features: ['wip'] }));
    expect(issues[0]?.message).toContain('준비 중');
  });

  it('다른 필드 오류와 기능 오류를 함께 돌려준다 (2단계 참고 미결)', () => {
    const issues = issuesFor(req({ slug: 'api', orgDb: 'Bad', features: ['alpha', 'nope', 'wip'] }));
    expect(issues.map((i) => i.path)).toEqual([['slug'], ['orgDb'], ['features', 1], ['features', 2]]);
    expect(issues[3]?.message).toContain('준비 중');
  });

  it('모양 오류가 있어도 문자열 기능 id는 검사하고, 문자열이 아닌 항목은 한 번만 알린다', () => {
    const issues = issuesFor({ ...req(), extra: 1, features: [1, 'nope'] });
    expect(issues.filter((i) => i.path[0] === 'features').map((i) => i.path)).toEqual([['features', 0], ['features', 1]]);
    expect(issuesFor({ ...req({ slug: 'api' }), features: 'alpha' }).map((i) => i.path)).toEqual([['slug'], ['features']]);
  });

  it('경로 탈출 형태의 기능 id 거부', () => {
    expect(issuesFor(req({ features: ['../alpha'] }))).not.toEqual([]);
  });
});

describe('모양', () => {
  it('모르는 필드·잘못된 타입 거부', () => {
    expect(issuesFor({ ...req(), extra: 1 })).not.toEqual([]);
    expect(issuesFor({ ...req(), features: 'alpha' })).not.toEqual([]);
    expect(issuesFor(null)).not.toEqual([]);
  });

  it('validateRequest는 StarterValidationError를 던진다', () => {
    try {
      validateRequest(req({ slug: 'api' }), testMeta);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StarterValidationError);
      expect((e as StarterValidationError).issues[0]?.path).toEqual(['slug']);
    }
  });
});

describe('validateMetadata', () => {
  it('중복 id, 알 수 없는 requires, 자기 참조, latest 버전 거부', () => {
    const base = { starterVersion: '1.0.0', packages: {}, features: [] };
    const f = (id: string, extra = {}) => ({ id, name: id, description: id, default: false, available: true, ...extra });
    expect(() => validateMetadata({ ...base, features: [f('a'), f('a')] })).toThrow(StarterValidationError);
    expect(() => validateMetadata({ ...base, features: [f('a', { requires: ['b'] })] })).toThrow(StarterValidationError);
    expect(() => validateMetadata({ ...base, features: [f('a', { conflicts: ['a'] })] })).toThrow(StarterValidationError);
    expect(() => validateMetadata({ ...base, packages: { x: 'latest' } })).toThrow(StarterValidationError);
    expect(validateMetadata(testMeta)).toEqual(testMeta);
  });
});
