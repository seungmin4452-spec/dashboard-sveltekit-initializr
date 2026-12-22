import { describe, expect, it } from 'vitest';
import { cliCommand } from './cli.ts';

describe('cliCommand', () => {
  it('공유 계약 형식 그대로 만든다(큰따옴표 name, --features=)', () => {
    expect(cliCommand({ name: '사료영업본부', slug: 'feed', orgDb: 'feed', features: ['auth', 'log'] })).toBe(
      'pnpm create @wiax/dashboard feed --name "사료영업본부" --slug feed --org-db feed --features=auth,log --yes',
    );
  });

  it('기능이 없으면 --features=', () => {
    expect(cliCommand({ name: 'Sales & Ops (KR)', slug: 'sales-ops', orgDb: 'sales_ops', features: [] })).toBe(
      'pnpm create @wiax/dashboard sales-ops --name "Sales & Ops (KR)" --slug sales-ops --org-db sales_ops --features= --yes',
    );
  });

  it('허용 목록 밖의 값은 명령을 만들지 않는다', () => {
    const ok = { name: 'a팀', slug: 'feed', orgDb: 'feed', features: [] as string[] };
    for (const name of ["a'b", 'a"b', 'a\nb', 'a$b', 'a`b', 'a\\b', 'a!b', 'a%PATH%', ' a', 'a ', '', 'a'.repeat(41)]) {
      expect(() => cliCommand({ ...ok, name }), JSON.stringify(name)).toThrow();
    }
    for (const slug of ['feed;rm', 'Feed', 'f', 'feed&x', '-feed']) {
      expect(() => cliCommand({ ...ok, slug }), slug).toThrow();
    }
    for (const orgDb of ['feed-db', 'x', 'db;x']) {
      expect(() => cliCommand({ ...ok, orgDb }), orgDb).toThrow();
    }
    for (const f of ['$(x)', 'a,b', 'A', 'a b', '']) {
      expect(() => cliCommand({ ...ok, features: [f] }), f).toThrow();
    }
    expect(cliCommand({ ...ok, name: 'a'.repeat(40) })).toContain('--name "');
  });
});
