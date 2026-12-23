import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseTemplateBundle, serializeTemplates } from '../src/bundle.ts';
import { StarterGenerateError } from '../src/errors.ts';
import { isBinaryPath, loadTemplates } from '../src/loader.ts';
import { FIXTURE_DIR } from './helpers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'starter-core-loader-'));
  dirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
}

describe('loadTemplates', () => {
  it('제외 목록: node_modules, .svelte-kit, build, dist, pnpm-lock.yaml, .env, .env.* (.env.example은 포함)', () => {
    const root = tree({
      'base/package.json': '{}',
      'base/.env.example': 'A=\n',
      'base/.env': 'DUMMY=\n',
      'base/.env.local': 'DUMMY=\n',
      'base/pnpm-lock.yaml': 'x',
      'base/node_modules/x/index.js': 'x',
      'base/.svelte-kit/types.d.ts': 'x',
      'base/build/index.js': 'x',
      'base/dist/index.js': 'x',
      'base/src/lib/node_modules/y.js': 'x',
      'base/src/app.html': 'x',
      'features/alpha/feature.json': '{}',
      'features/alpha/files/src/a.ts': 'x',
      'features/alpha/files/.env.production': 'DUMMY=\n',
      'features/alpha/files/node_modules/z.js': 'x',
    });
    const set = loadTemplates(root);
    expect(set.base.map((f) => f.path)).toEqual(['.env.example', 'package.json', 'src/app.html']);
    expect(set.features.alpha?.files.map((f) => f.path)).toEqual(['src/a.ts']);
  });

  it('추가 제외 (L3, 대소문자 무시): coverage, .pnpm-store, data, logs, *.log, .DS_Store', () => {
    const root = tree({
      'base/package.json': '{}',
      'base/coverage/index.html': 'x',
      'base/.pnpm-store/v3/x': 'x',
      'base/data/snapshot.json': '[]',
      'base/src/data/x.json': '[]',
      'base/logs/app.txt': 'x',
      'base/Logs/b.txt': 'x',
      'base/debug.log': 'x',
      'base/src/npm-debug.LOG': 'x',
      'base/.DS_Store': 'x',
      'base/src/.ds_store': 'x',
      'base/Node_Modules/x.js': 'x',
      'base/DIST/x.js': 'x',
      'base/.ENV': 'DUMMY=\n',
      'base/src/keep.ts': 'x',
    });
    expect(loadTemplates(root).base.map((f) => f.path)).toEqual(['package.json', 'src/keep.ts']);
  });

  it('텍스트는 문자열, 바이너리 확장자는 Uint8Array, 줄 끝 유지', () => {
    const root = tree({ 'base/a.txt': 'x\r\ny\n', 'base/img/logo.PNG': 'bin', 'base/font.woff2': 'bin' });
    const set = loadTemplates(root);
    expect(set.base.find((f) => f.path === 'a.txt')?.content).toBe('x\r\ny\n');
    expect(set.base.find((f) => f.path === 'img/logo.PNG')?.content).toBeInstanceOf(Uint8Array);
    expect(set.base.find((f) => f.path === 'font.woff2')?.content).toBeInstanceOf(Uint8Array);
  });

  it('base 폴더가 없으면 missing-template', () => {
    const root = tree({ 'other/x': '' });
    expect(() => loadTemplates(root)).toThrow(expect.objectContaining({ code: 'missing-template' }));
  });

  it('기능 조각 형식 검사: feature.json 필수, 다른 파일 금지, 폴더 이름 형식', () => {
    expect(() => loadTemplates(tree({ 'base/a': '', 'features/x/files/a': '' }))).toThrow(StarterGenerateError);
    expect(() => loadTemplates(tree({ 'base/a': '', 'features/x/feature.json': '{}', 'features/x/README.md': '' }))).toThrow(
      /feature.json과 files/,
    );
    expect(() => loadTemplates(tree({ 'base/a': '', 'features/Bad_Name/feature.json': '{}' }))).toThrow(StarterGenerateError);
    expect(() => loadTemplates(tree({ 'base/a': '', 'features/x/feature.json': '{oops' }))).toThrow(StarterGenerateError);
  });

  it('조각이 base 경로(대소문자 무시)·병합 파일에 쓰면 읽는 시점에 invalid-template (빌드 때 일찍 실패)', () => {
    const files = (extra: Record<string, string>) => ({
      'base/package.json': '{}',
      'base/.gitlab-ci.yml': 'x',
      'base/src/hooks.server.ts': 'x',
      'features/alpha/feature.json': '{}',
      'features/alpha/files/.gitlab/ci/alpha.yml': 'x',
      ...extra,
    });
    expect(loadTemplates(tree(files({}))).features.alpha?.files.map((f) => f.path)).toEqual(['.gitlab/ci/alpha.yml']);
    for (const rel of ['.gitlab-ci.yml', 'src/hooks.server.ts', 'SRC/Hooks.server.ts', 'README.md', '.env.example', 'package.json']) {
      let err: unknown;
      try {
        loadTemplates(tree(files({ 'features/zeta/feature.json': '{}', [`features/zeta/files/${rel}`]: 'y' })));
      } catch (e) {
        err = e;
      }
      expect(err, rel).toBeInstanceOf(StarterGenerateError);
      expect((err as StarterGenerateError).code).toBe('invalid-template');
      expect((err as StarterGenerateError).summary).not.toContain(rel);
      expect((err as StarterGenerateError).details[0]).toContain(`zeta: ${rel}`);
    }
  });

  it('픽스처를 경로순으로 읽는다', () => {
    const set = loadTemplates(FIXTURE_DIR);
    expect(set.base.map((f) => f.path)).toEqual([
      '.env.example', 'README.md', 'package.json', 'src/app.html', 'src/lib/info.ts', 'static/logo.png',
    ]);
    expect(Object.keys(set.features)).toEqual(['alpha', 'beta', 'gamma']);
  });
});

describe('isBinaryPath', () => {
  it('확장자로 판단', () => {
    expect(isBinaryPath('a/b.png')).toBe(true);
    expect(isBinaryPath('favicon.ico')).toBe(true);
    expect(isBinaryPath('a.svg')).toBe(false);
    expect(isBinaryPath('.png')).toBe(false);
    expect(isBinaryPath('dir.png/file')).toBe(false);
  });
});

describe('템플릿 묶음', () => {
  it('serialize → parse 왕복 (바이너리 포함)', () => {
    const set = loadTemplates(FIXTURE_DIR);
    const back = parseTemplateBundle(serializeTemplates(set));
    expect(back).toEqual(set);
    expect(parseTemplateBundle(JSON.parse(serializeTemplates(set)))).toEqual(set);
  });

  it('형식이 아니면 오류', () => {
    expect(() => parseTemplateBundle({ format: 2 })).toThrow(StarterGenerateError);
  });

  it('zod 검증: null features, 잘못된 파일 항목, 잘못된 base64는 StarterGenerateError (L5)', () => {
    for (const bad of [
      { format: 1, base: [], features: null },
      { format: 1, base: null, features: {} },
      { format: 1, base: [{ path: 'a' }], features: {} },
      { format: 1, base: [{ path: 'a', text: 1 }], features: {} },
      { format: 1, base: [{ path: 'a', base64: '!!' }], features: {} },
      { format: 1, base: [], features: { x: { manifest: {}, files: null } } },
      null,
      'not json',
    ]) {
      expect(() => parseTemplateBundle(bad), JSON.stringify(bad)).toThrow(StarterGenerateError);
    }
  });

  it('읽는 시점에 경로 검사 (L5)', () => {
    for (const path of ['../x', '/abs', 'C:/x', 'a\\b', 'CON', 'a:b']) {
      expect(() => parseTemplateBundle({ format: 1, base: [{ path, text: '' }], features: {} }), path).toThrow(
        expect.objectContaining({ code: 'invalid-template' }),
      );
      expect(() =>
        parseTemplateBundle({ format: 1, base: [], features: { x: { manifest: {}, files: [{ path, text: '' }] } } }),
      ).toThrow(StarterGenerateError);
    }
  });

  it('읽는 시점에 조각의 base 덮어쓰기 검사 (켜지지 않은 조각도)', () => {
    const bundle = (path: string) => ({
      format: 1,
      base: [{ path: 'package.json', text: '{}' }, { path: '.gitlab-ci.yml', text: 'x' }],
      features: { db: { manifest: {}, files: [{ path, text: 'y' }] } },
    });
    expect(parseTemplateBundle(bundle('.gitlab/ci/db.yml')).features.db?.files.map((f) => f.path)).toEqual(['.gitlab/ci/db.yml']);
    for (const path of ['.gitlab-ci.yml', '.GITLAB-CI.YML', 'README.md', '.wiax/starter.json']) {
      expect(() => parseTemplateBundle(bundle(path)), path).toThrow(
        expect.objectContaining({ code: 'invalid-template', details: [expect.stringContaining(`db: ${path}`)] }),
      );
    }
  });

  it('읽는 시점에 조각 경로 규칙 검사: ASCII·~숫자·파일↔폴더 충돌 (3단계 보안 L2)', () => {
    const bundle = (path: string) => ({
      format: 1,
      base: [{ path: 'package.json', text: '{}' }, { path: 'src/lib/extensions.ts', text: 'x' }],
      features: { db: { manifest: {}, files: [{ path, text: 'y' }] } },
    });
    expect(() => parseTemplateBundle(bundle('src/lib/server/db/index.ts'))).not.toThrow();
    for (const path of ['src/lib/extensions.ts/evil.ts', 'src', 'src/lib', 'src/APP~1.HTM', 'src/한글.ts', 'src/a b.ts']) {
      expect(() => parseTemplateBundle(bundle(path)), path).toThrow(
        expect.objectContaining({ code: 'invalid-template', details: [expect.stringContaining(`db: ${JSON.stringify(path)}`)] }),
      );
    }
    // base 경로 자체는 지금 규칙(pathProblem)만: 한글 base 파일은 묶음 검사에서 막지 않는다.
    expect(() => parseTemplateBundle({ format: 1, base: [{ path: 'docs/안내.md', text: '' }], features: {} })).not.toThrow();
  });

  it('loadTemplates도 조각 경로 규칙을 본다', () => {
    const root = tree({
      'base/package.json': '{}',
      'base/src/lib/extensions.ts': 'x',
      'features/zeta/feature.json': '{}',
      'features/zeta/files/src/lib/extensions.ts/evil.ts': 'y',
    });
    expect(() => loadTemplates(root)).toThrow(expect.objectContaining({ code: 'invalid-template' }));
  });

  it('feature.json scripts의 npm 수명 주기 키·pre*·post* 거부 (3단계 보안 L3)', () => {
    const withScripts = (scripts: Record<string, string>) => ({ format: 1, base: [], features: { ok: { manifest: { scripts }, files: [] } } });
    for (const key of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'dependencies', 'pretest', 'postdev']) {
      expect(() => parseTemplateBundle(withScripts({ [key]: 'echo' })), key).toThrow(
        expect.objectContaining({ code: 'invalid-template' }),
      );
    }
    expect(() => parseTemplateBundle(withScripts({ 'db:migrate': 'wiax-db-migrate', 'batch:run': 'node build' }))).not.toThrow();
  });

  it('기능 id 형식과 feature.json 내용 검사 (L5)', () => {
    const withFeature = (id: string, manifest: unknown) => ({ format: 1, base: [], features: { [id]: { manifest, files: [] } } });
    expect(() => parseTemplateBundle(withFeature('../evil', {}))).toThrow(StarterGenerateError);
    expect(() => parseTemplateBundle(withFeature('Bad', {}))).toThrow(StarterGenerateError);
    for (const range of ['file:../x.tgz', 'git+https://example.com/x.git', 'https://example.com/x.tgz', 'workspace:*', 'npm:other@1', 'user/repo', 'latest', 'next']) {
      expect(() => parseTemplateBundle(withFeature('ok', { dependencies: { x: range } })), range).toThrow(StarterGenerateError);
    }
    const ok = { x: '^1.2.3', y: '~0.2.0', z: '1.0.0', w: '2.0.0-beta.1', v: '^0.2.0' };
    expect(parseTemplateBundle(withFeature('ok', { dependencies: ok })).features.ok?.manifest).toEqual({ dependencies: ok });
  });

  it('버전 범위는 ^x.y.z, ~x.y.z, 정확한 버전만 (N2 재현)', () => {
    const withFeature = (manifest: unknown) => ({ format: 1, base: [], features: { ok: { manifest, files: [] } } });
    for (const range of ['1 || *', '>=0', 'x.1', '>=1.0.0 <2.0.0', '1.x', '^1', '~1.2', '*', '1.2.3 || 2.0.0', '01.2.3', '^1.2.3 ', ' ^1.2.3', '=1.2.3', 'v1.2.3', '^1.2.3+build']) {
      expect(() => parseTemplateBundle(withFeature({ devDependencies: { x: range } })), range).toThrow(StarterGenerateError);
    }
  });

  it('features의 __proto__·constructor·prototype 키 거부 (참고 항목)', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const json = `{"format":1,"base":[],"features":{"${key}":{"manifest":{},"files":[]}}}`;
      expect(() => parseTemplateBundle(json), key).toThrow(StarterGenerateError);
    }
    expect(() => loadTemplates(tree({ 'base/a': '', 'features/constructor/feature.json': '{}' }))).toThrow(StarterGenerateError);
  });
});
