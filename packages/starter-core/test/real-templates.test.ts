/**
 * 저장소의 실제 templates/를 loadTemplates로 읽어 기본 메타데이터로 생성해 본다.
 *
 * 주의: templates/base(또는 기능 조각)를 바꾸면 이 파일의 스냅샷이 깨진다.
 * 바뀐 내용이 의도한 것인지 확인한 뒤 `pnpm --filter @wiax/starter-core test -u`로 갱신한다.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { featurePathProblems, generateFiles } from '../src/generate.ts';
import { loadTemplates } from '../src/loader.ts';
import { defaultMetadata } from '../src/metadata.ts';
import { assertSafeFiles, forbiddenReason } from '../src/safety.ts';
import type { GeneratedFile, StarterRequest } from '../src/types.ts';
import { STARTER_VERSION } from '../src/version.ts';
import { text } from './helpers.ts';

const TEMPLATES_DIR = fileURLToPath(new URL('../../../templates/', import.meta.url));
const NOW = new Date('2026-01-02T03:04:05.000Z');

const request: StarterRequest = { name: '사료영업본부', slug: 'feed', orgDb: 'feed', features: [] };
const gen = (now = NOW) => generateFiles(request, defaultMetadata, loadTemplates(TEMPLATES_DIR), now);

describe('실제 템플릿 (기본 메타데이터, 기능 없음)', () => {
  const files = gen();

  it('파일 목록', () => {
    expect(files.map((f) => f.path)).toMatchSnapshot();
  });

  it('모든 파일의 내용 해시 (어느 파일이 바뀌어도 알아챈다, .wiax/starter.json 제외)', () => {
    const hashes = Object.fromEntries(
      files
        .filter((f) => f.path !== '.wiax/starter.json')
        .map((f) => [f.path, createHash('sha256').update(f.content).digest('hex').slice(0, 16)]),
    );
    expect(hashes).toMatchSnapshot();
  });

  it('package.json', () => {
    const pkg = text(files, 'package.json');
    expect(pkg).toMatchSnapshot();
    const parsed = JSON.parse(pkg);
    expect(parsed.name).toBe('feed-dashboard');
    expect(parsed.dependencies['@wiax/dashboard-core']).toBe(defaultMetadata.packages['@wiax/dashboard-core']);
    expect(parsed.dependencies['@wiax/dashboard-ui']).toBe(defaultMetadata.packages['@wiax/dashboard-ui']);
    for (const section of ['dependencies', 'devDependencies'] as const) {
      for (const [name, range] of Object.entries(parsed[section] ?? {})) {
        expect(range, name).not.toMatch(/^(latest|\*|workspace:.*)$/);
      }
    }
  });

  it('.wiax/starter.json (generatedAt 고정)', () => {
    expect(JSON.parse(text(files, '.wiax/starter.json'))).toEqual({
      starterVersion: STARTER_VERSION,
      request,
      features: [],
      generatedAt: NOW.toISOString(),
    });
  });

  it('README 끝 (기능이 없으면 "켜진 기능" 절이 없다)', () => {
    const readme = text(files, 'README.md');
    expect(readme).not.toContain('## 켜진 기능');
    expect(readme.split('\n').slice(-20).join('\n')).toMatchSnapshot();
  });

  it('vite.config.ts', () => {
    expect(text(files, 'vite.config.ts')).toMatchSnapshot();
  });

  it('남은 토큰 0개', () => {
    const left = files.filter(
      (f) => typeof f.content === 'string' && /__(DASH_NAME|DASH_SLUG|ORG_DB|STARTER_VERSION)__/.test(f.content),
    );
    expect(left.map((f) => f.path)).toEqual([]);
  });

  it('금지 검사 통과 (.env는 없고 .env.example은 있다)', () => {
    expect(() => assertSafeFiles(files)).not.toThrow();
    expect(files.some((f) => f.path === '.env.example')).toBe(true);
    expect(files.some((f) => f.path === '.env' || f.path.startsWith('.env.') && f.path !== '.env.example')).toBe(false);
    expect(files.some((f) => f.path === '.npmrc')).toBe(true);
  });

  it('같은 요청 두 번 → generatedAt 외 동일', () => {
    const strip = (fs: GeneratedFile[]) =>
      fs.map((f) =>
        f.path === '.wiax/starter.json'
          ? { path: f.path, content: { ...JSON.parse(f.content as string), generatedAt: null } }
          : f,
      );
    expect(gen(NOW)).toEqual(files);
    expect(strip(gen(new Date('2030-01-01T00:00:00Z')))).toEqual(strip(files));
  });
});

describe('실제 템플릿: 기능 조각은 새 파일만 더한다', () => {
  const templates = loadTemplates(TEMPLATES_DIR);
  const available = defaultMetadata.features.filter((f) => f.available && Object.hasOwn(templates.features, f.id));
  const baseText = (path: string) => {
    const f = templates.base.find((x) => x.path === path);
    if (!f || typeof f.content !== 'string') throw new Error(`no base ${path}`);
    return f.content;
  };

  it('켜진 기능 하나씩, 모두 함께 생성해도 오류가 없다', () => {
    for (const f of available) {
      expect(() => generateFiles({ ...request, features: [f.id] }, defaultMetadata, templates, NOW), f.id).not.toThrow();
    }
    expect(() =>
      generateFiles({ ...request, features: available.map((f) => f.id) }, defaultMetadata, templates, NOW),
    ).not.toThrow();
  });

  it('조각 경로 규칙(3단계 보안 L2)·base 경로 ASCII·drizzle SQL에 데이터 문장 없음', () => {
    for (const [id, f] of Object.entries(templates.features)) {
      expect(featurePathProblems(templates.base, [{ id, files: f.files }]), id).toEqual([]);
    }
    expect(templates.base.filter((f) => !/^[\x20-\x7e]+$/.test(f.path)).map((f) => f.path)).toEqual([]);
    const init = templates.features.db?.files.find((f) => f.path === 'drizzle/0000_init.sql');
    expect(init).toBeDefined();
    expect(forbiddenReason(init as GeneratedFile)).toBeUndefined();
  });

  it('db: .gitlab-ci.yml은 base 그대로, .gitlab/ci/db.yml이 더해진다', () => {
    const files = generateFiles({ ...request, features: ['db'] }, defaultMetadata, templates, NOW);
    expect(text(files, '.gitlab-ci.yml')).toBe(text(gen(), '.gitlab-ci.yml'));
    expect(baseText('.gitlab-ci.yml')).toContain(".gitlab/ci/*.yml");
    expect(text(files, '.gitlab/ci/00-common.yml')).toBe(baseText('.gitlab/ci/00-common.yml'));
    const db = templates.features.db?.files.find((f) => f.path === '.gitlab/ci/db.yml');
    expect(typeof db?.content).toBe('string');
    expect(text(files, '.gitlab/ci/db.yml')).toBe(db?.content);
    // base 파일 + db 조각 파일 + .wiax/starter.json (겹침 없음)
    const expected = new Set([...gen().map((f) => f.path), ...(templates.features.db?.files ?? []).map((f) => f.path)]);
    expect(files.map((f) => f.path).sort()).toEqual([...expected].sort());
  });
});
