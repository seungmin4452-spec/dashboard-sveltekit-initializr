import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 마이그레이션 폴더(drizzle/) 점검. DB 없이 파일만 본다.
 * 실제 적용 확인은 로컬 Docker Postgres 에서 pnpm db:migrate 로 (README "DB" 절).
 */
const dir = 'drizzle';
const journal = JSON.parse(readFileSync(`${dir}/meta/_journal.json`, 'utf8')) as {
  dialect: string;
  entries: { idx: number; tag: string }[];
};
const sqlFiles = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

describe('drizzle 마이그레이션', () => {
  it('journal 항목과 SQL 파일이 하나씩 맞고 스냅샷이 있다', () => {
    expect(journal.dialect).toBe('postgresql');
    expect(journal.entries.map((e) => `${e.tag}.sql`)).toEqual(sqlFiles);
    for (const e of journal.entries) {
      expect(existsSync(`${dir}/meta/${String(e.idx).padStart(4, '0')}_snapshot.json`)).toBe(true);
    }
  });

  it('조직 DB 를 만들거나 지우지 않고, 스키마는 IF NOT EXISTS 로 만든다', () => {
    for (const file of sqlFiles) {
      const text = readFileSync(`${dir}/${file}`, 'utf8');
      expect(text).not.toMatch(/\b(create|drop|alter)\s+database\b/i);
      for (const m of text.matchAll(/create\s+schema\s+(if\s+not\s+exists\s+)?/gi)) expect(m[1]).toBeTruthy();
    }
  });

  it('첫 마이그레이션이 스키마 5개를 만든다', () => {
    const first = readFileSync(`${dir}/${sqlFiles[0]}`, 'utf8');
    for (const name of ['staging', 'mart', 'app', 'auth', 'audit']) {
      expect(first).toContain(`CREATE SCHEMA IF NOT EXISTS "${name}"`);
    }
  });
});
