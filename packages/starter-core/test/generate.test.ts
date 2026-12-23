import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { StarterGenerateError, StarterValidationError } from '../src/errors.ts';
import { comparePaths, generateFiles } from '../src/generate.ts';
import { generate } from '../src/index.ts';
import type { GeneratedFile, TemplateSet } from '../src/types.ts';
import { FIXED_NOW, FIXTURE_DIR, fixtureTemplates, req, testMeta, text } from './helpers.ts';

const gen = (features: string[] = [], templates: TemplateSet = fixtureTemplates(), now = FIXED_NOW) =>
  generateFiles(req({ features }), testMeta, templates, now);

/** 스냅샷용: 바이너리는 크기만 */
function view(files: GeneratedFile[]) {
  return Object.fromEntries(
    files.map((f) => [f.path, typeof f.content === 'string' ? f.content : `<binary ${f.content.length} bytes>`]),
  );
}

function errorOf(fn: () => unknown): StarterGenerateError {
  try {
    fn();
  } catch (e) {
    if (e instanceof StarterGenerateError) return e;
    throw e;
  }
  throw new Error('오류가 나지 않았습니다');
}

describe('generateFiles: base만', () => {
  const files = gen();

  it('스냅샷 (파일 목록과 내용)', () => {
    expect(files.map((f) => f.path)).toMatchSnapshot();
    expect(view(files)).toMatchSnapshot();
  });

  it('텍스트 파일의 토큰을 모두 바꾼다', () => {
    for (const f of files) {
      if (typeof f.content === 'string') expect(f.content, f.path).not.toMatch(/__(DASH_NAME|DASH_SLUG|ORG_DB|STARTER_VERSION)__/);
    }
    expect(text(files, 'README.md')).toBe('# 사료영업본부\n\n슬러그 `feed`, 조직 DB `feed`, 스타터 9.9.9.\n');
    expect(text(files, 'src/app.html')).toContain('<base href="/feed/">');
  });

  it('바이너리 파일은 바꾸지 않고 그대로 통과한다', () => {
    const png = files.find((f) => f.path === 'static/logo.png');
    expect(png?.content).toBeInstanceOf(Uint8Array);
    const original = new Uint8Array(readFileSync(`${FIXTURE_DIR}base/static/logo.png`));
    expect(png?.content).toEqual(original);
    expect(Buffer.from(png?.content as Uint8Array).toString('latin1')).toContain('__DASH_SLUG__');
  });

  it('@wiax/* 범위를 meta.packages 값으로 덮어쓴다', () => {
    const pkg = JSON.parse(text(files, 'package.json'));
    expect(pkg.name).toBe('feed-dashboard');
    expect(pkg.dependencies).toEqual({ '@wiax/dashboard-core': '^0.2.0', '@wiax/dashboard-ui': '^0.2.0' });
  });

  it('켜진 기능이 없으면 README에 기능 절을 만들지 않고 .env.example도 그대로', () => {
    expect(text(files, 'README.md')).not.toContain('## 켜진 기능');
    expect(text(files, '.env.example')).toBe('# 데이터 원천 (fixture | snapshot)\nDASHBOARD_SOURCE=\n');
  });

  it('.wiax/starter.json 형식', () => {
    expect(text(files, '.wiax/starter.json')).toBe(
      `${JSON.stringify(
        {
          starterVersion: '9.9.9',
          request: { name: '사료영업본부', slug: 'feed', orgDb: 'feed', features: [] },
          features: [],
          generatedAt: '2026-01-02T03:04:05.000Z',
        },
        null,
        2,
      )}\n`,
    );
  });

  it('경로순으로 정렬한다', () => {
    const paths = files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort(comparePaths));
  });
});

describe('generateFiles: 기능 조각', () => {
  it('스냅샷 (alpha + beta)', () => {
    const files = gen(['beta', 'alpha']);
    expect(files.map((f) => f.path)).toMatchSnapshot();
    expect(view(files)).toMatchSnapshot();
  });

  it('조각은 새 파일을 더하고 base 파일은 그대로 둔다 (토큰 치환 포함)', () => {
    const files = gen(['alpha', 'beta']);
    expect(text(files, 'src/lib/info.ts')).toBe("export const slug = 'feed';\nexport const orgDb = 'feed';\n");
    expect(text(files, 'src/lib/alpha.ts')).toBe("export const alphaDb = 'feed';\n");
    expect(text(files, 'src/routes/beta/+page.svelte')).toBe('<h1>사료영업본부 베타</h1>\n');
  });

  it('package.json 의존성 병합 (정렬, @wiax/*는 메타데이터 값)', () => {
    const pkg = JSON.parse(text(gen(['alpha', 'beta']), 'package.json'));
    expect(pkg.dependencies).toEqual({
      '@wiax/dashboard-core': '^0.2.0',
      '@wiax/dashboard-ui': '^0.2.0',
      'left-pad': '^1.3.0',
    });
    expect(Object.keys(pkg.dependencies)).toEqual(['@wiax/dashboard-core', '@wiax/dashboard-ui', 'left-pad']);
    expect(pkg.devDependencies).toEqual({ typescript: '^6.0.0', 'zeta-tool': '^2.0.0' });
  });

  it('.env.example: 기능별 "# 설명" + "KEY=" 를 끝에 덧붙이고 이미 있는 키는 건너뛴다', () => {
    expect(text(gen(['alpha', 'beta']), '.env.example')).toBe(
      '# 데이터 원천 (fixture | snapshot)\nDASHBOARD_SOURCE=\n' +
        '\n# 알파 키\nALPHA_KEY=\n' +
        '\n# 베타 토큰 (CI 변수로 주입)\nBETA_TOKEN=\n',
    );
  });

  it('README: "## 켜진 기능" 절, 기능별 "### 이름" + 문단 (readme 없으면 설명)', () => {
    expect(text(gen(['alpha', 'beta']), 'README.md')).toBe(
      '# 사료영업본부\n\n슬러그 `feed`, 조직 DB `feed`, 스타터 9.9.9.\n' +
        '\n## 켜진 기능\n' +
        '\n### 알파\n\n알파 기능 안내 문단. 슬러그는 그대로 둔다.\n' +
        '\n### 베타\n\n베타 설명.\n',
    );
  });

  it('requires로 켜진 기능도 조각이 들어가고, starter.json에 요청값과 해석 결과가 따로 남는다', () => {
    const files = gen(['gamma']);
    expect(files.some((f) => f.path === 'src/lib/alpha.ts')).toBe(true);
    const record = JSON.parse(text(files, '.wiax/starter.json'));
    expect(record.request.features).toEqual(['gamma']);
    expect(record.features).toEqual(['alpha', 'gamma']);
  });

  it('conflicts로 빠진 기능의 조각은 들어가지 않는다', () => {
    const files = gen(['beta', 'delta']);
    expect(files.some((f) => f.path === 'src/lib/delta.ts')).toBe(false);
    expect(JSON.parse(text(files, '.wiax/starter.json')).features).toEqual(['beta']);
  });

});

describe('generateFiles: 조각은 새 파일만 더한다 (4단계 결정)', () => {
  const featureOf = (t: TemplateSet, id: string) => t.features[id] as TemplateSet['features'][string];
  const SUMMARY = '기능 조각이 base 템플릿에 있는 파일에 씁니다. 조각은 새 파일만 더할 수 있습니다.';
  /** 실제 base 경로를 흉내 낸 base 파일을 더한다. */
  const withBase = (t: TemplateSet, ...paths: string[]) => {
    for (const path of paths) t.base.push({ path, content: `# base ${path}\n` });
    return t;
  };

  it('base에 있는 경로(.gitlab-ci.yml, src/hooks.server.ts)에 쓰면 invalid-template (summary에 경로 없음)', () => {
    for (const path of ['.gitlab-ci.yml', 'src/hooks.server.ts', 'src/lib/info.ts', 'static/logo.png']) {
      const t = withBase(fixtureTemplates(), '.gitlab-ci.yml', 'src/hooks.server.ts');
      featureOf(t, 'beta').files.push({ path, content: 'overwrite\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.summary).toBe(SUMMARY);
      expect(e.summary).not.toContain(path);
      expect(e.details).toEqual([`beta: ${path}`]);
      expect(e.message).toContain(`beta: ${path}`);
    }
  });

  it('base와 내용이 같아도 오류 (덮어쓰기 자체를 막는다)', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push({ path: 'src/lib/info.ts', content: "export const slug = '__DASH_SLUG__';\nexport const orgDb = '__ORG_DB__';\n" });
    expect(errorOf(() => gen(['beta'], t)).code).toBe('invalid-template');
  });

  it('대소문자만 다른 경로도 오류 (details에 base 경로도)', () => {
    for (const path of ['.GitLab-CI.yml', 'SRC/hooks.server.ts', 'src/Hooks.Server.ts', 'Src/Lib/Info.TS']) {
      const t = withBase(fixtureTemplates(), '.gitlab-ci.yml', 'src/hooks.server.ts');
      featureOf(t, 'beta').files.push({ path, content: 'x\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.summary).toBe(SUMMARY);
      expect(e.details).toHaveLength(1);
      expect(e.details[0]).toMatch(new RegExp(`^beta: ${path.replace(/[.]/g, '\\.')} \\(base의 .+와\\(과\\) 대소문자만 다름\\)$`));
    }
  });

  it('병합 파일(package.json, .env.example, README.md)은 base에 없어도 조각 files에 두면 오류', () => {
    for (const path of ['package.json', '.env.example', 'README.md', 'readme.md', 'Package.json']) {
      const t = fixtureTemplates();
      t.base = t.base.filter((f) => f.path !== '.env.example' && f.path !== 'README.md');
      featureOf(t, 'beta').files.push({ path, content: '{}\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.details[0]).toContain(`beta: ${path}`);
    }
  });

  it('여러 조각·여러 경로의 위반을 한 번에 모은다', () => {
    const t = withBase(fixtureTemplates(), '.gitlab-ci.yml');
    featureOf(t, 'alpha').files.push({ path: '.gitlab-ci.yml', content: 'a\n' });
    featureOf(t, 'beta').files.push({ path: 'README.md', content: 'b\n' }, { path: 'src/app.html', content: 'c\n' });
    expect(errorOf(() => gen(['alpha', 'beta'], t)).details).toEqual([
      'alpha: .gitlab-ci.yml',
      'beta: README.md',
      'beta: src/app.html',
    ]);
  });

  it('새 경로는 통과 (.gitlab/ci/<id>.yml, hooks 폴더)', () => {
    const t = withBase(fixtureTemplates(), '.gitlab-ci.yml', '.gitlab/ci/00-common.yml', 'src/hooks.server.ts');
    featureOf(t, 'beta').files.push(
      { path: '.gitlab/ci/beta.yml', content: 'migrate:\n  stage: migrate\n' },
      { path: 'src/lib/server/hooks/20-beta.ts', content: 'export const handle = undefined;\n' },
    );
    const files = gen(['beta'], t);
    expect(text(files, '.gitlab/ci/beta.yml')).toBe('migrate:\n  stage: migrate\n');
    expect(text(files, '.gitlab-ci.yml')).toBe('# base .gitlab-ci.yml\n');
    expect(text(files, '.gitlab/ci/00-common.yml')).toBe('# base .gitlab/ci/00-common.yml\n');
    expect(files.some((f) => f.path === 'src/lib/server/hooks/20-beta.ts')).toBe(true);
  });

  it('켜지지 않은 조각의 위반은 generateFiles에서 문제 삼지 않는다 (묶음 검사는 loadTemplates·parseTemplateBundle)', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push({ path: 'src/lib/info.ts', content: 'x\n' });
    expect(() => gen(['alpha'], t)).not.toThrow();
  });
});

describe('generateFiles: 조각 경로 규칙 (3단계 보안 L2)', () => {
  const featureOf = (t: TemplateSet, id: string) => t.features[id] as TemplateSet['features'][string];
  const SUMMARY =
    '기능 조각 파일 경로가 규칙에 맞지 않습니다. (ASCII 허용 문자만, ~숫자 짧은 이름 금지, 파일과 폴더 이름 겹침 금지)';

  it('ASCII 허용 목록 밖 문자·8.3 짧은 이름은 invalid-template (summary에 경로 없음)', () => {
    for (const path of [
      'src/routes/한글/+page.svelte', 'src/lib/a b.ts', 'src/lib/a~b.ts', 'src/lib/a$b.ts', "src/lib/a'b.ts",
      'src/lib/a,b.ts', 'src/lib/a#b.ts', 'src/lib/a%20b.ts', 'src/lib/a=b.ts', 'src/lib/é.ts', 'src/lib/ａ.ts',
      'src/APP~1.HTM', 'SRC~1/lib/x.ts', 'src/lib/progra~12/x.ts',
    ]) {
      const t = fixtureTemplates();
      featureOf(t, 'beta').files.push({ path, content: 'x\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.summary).toBe(SUMMARY);
      expect(e.summary).not.toContain(path);
      expect(e.details).toHaveLength(1);
      expect(e.details[0]).toContain(`beta: ${JSON.stringify(path)} (`);
    }
  });

  it('SvelteKit 경로 문자([id], (group), +page, @, .)는 통과', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push(
      { path: 'src/routes/(app)/items/[id]/+page.svelte', content: 'x\n' },
      { path: 'src/routes/[[lang]]/[...rest]/+page@.svelte', content: 'x\n' },
      { path: 'src/lib/a_b-c.d.ts', content: 'x\n' },
    );
    expect(() => gen(['beta'], t)).not.toThrow();
  });

  it('base 파일을 폴더처럼 쓰면 오류 (대소문자 무시)', () => {
    for (const path of ['src/lib/info.ts/evil.ts', 'SRC/LIB/INFO.TS/x/y.ts', 'package.json/x', '.wiax/starter.json/x', 'README.md/a']) {
      const t = fixtureTemplates();
      featureOf(t, 'beta').files.push({ path, content: 'x\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.summary).toBe(SUMMARY);
      expect(e.details[0]).toMatch(/^beta: ".+" \(base의 파일 .+을\(를\) 폴더로 씀\)$/);
    }
  });

  it('base 폴더 이름과 같은 파일이면 오류 (src, src/lib, .wiax)', () => {
    for (const path of ['src', 'src/lib', 'Src/Lib', '.wiax', 'static']) {
      const t = fixtureTemplates();
      featureOf(t, 'beta').files.push({ path, content: 'x\n' });
      const e = errorOf(() => gen(['beta'], t));
      expect(e.code, path).toBe('invalid-template');
      expect(e.details).toContainEqual(
        expect.stringMatching(new RegExp(`^beta: ${JSON.stringify(path)} \\((base|beta)의 .+가 이 이름을 폴더로 씀\\)$`)),
      );
    }
  });

  it('켜진 다른 조각의 파일을 폴더로 쓰거나 그 폴더 이름의 파일이면 오류', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push({ path: 'src/lib/alpha.ts/x.ts', content: 'x\n' });
    const e = errorOf(() => gen(['alpha', 'beta'], t));
    expect(e.code).toBe('invalid-template');
    expect(e.details).toContain('beta: "src/lib/alpha.ts/x.ts" (alpha의 파일 src/lib/alpha.ts을(를) 폴더로 씀)');
    // 한 조각만 켜면 문제없음
    expect(() => gen(['beta'], t)).not.toThrow();
  });

  it('assertFeaturesAddOnly(묶음 검사)도 같은 규칙: 켜지지 않은 조각의 경로까지 본다', async () => {
    const { assertFeaturesAddOnly } = await import('../src/generate.ts');
    for (const path of ['src/lib/info.ts/evil.ts', 'src', 'src/APP~1.HTM', 'src/한글.ts']) {
      const t = fixtureTemplates();
      featureOf(t, 'beta').files.push({ path, content: 'x\n' });
      expect(() => assertFeaturesAddOnly(t), path).toThrow(expect.objectContaining({ code: 'invalid-template', summary: SUMMARY }));
    }
    expect(() => assertFeaturesAddOnly(fixtureTemplates())).not.toThrow();
  });
});

describe('generateFiles: 조각끼리 같은 경로 (3-0)', () => {
  const featureOf = (t: TemplateSet, id: string) => t.features[id] as TemplateSet['features'][string];

  it('같은 경로에 다른 내용이면 dependency-conflict (summary에 경로 없음, details에 두 조각)', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push({ path: 'src/lib/alpha.ts', content: 'beta version\n' });
    const e = errorOf(() => gen(['beta', 'alpha'], t));
    expect(e.code).toBe('dependency-conflict');
    expect(e.summary).not.toContain('src/');
    expect(e.summary).not.toContain('alpha.ts');
    expect(e.details).toEqual(['src/lib/alpha.ts: alpha와(과) beta의 내용이 다릅니다']);
  });

  it('토큰 치환 뒤 같은 내용이면 허용 (한 번만 들어간다)', () => {
    const t = fixtureTemplates();
    featureOf(t, 'alpha').files.push({ path: 'src/lib/shared.ts', content: "export const slug = '__DASH_SLUG__';\n" });
    featureOf(t, 'beta').files.push({ path: 'src/lib/shared.ts', content: "export const slug = '__DASH_SLUG__';\n" });
    const files = gen(['alpha', 'beta'], t);
    expect(files.filter((f) => f.path === 'src/lib/shared.ts')).toHaveLength(1);
    expect(text(files, 'src/lib/shared.ts')).toBe("export const slug = 'feed';\n");
  });

  it('두 조각이 base 파일에 같은 내용을 써도 invalid-template (공용 파일 허용은 새 경로에만)', () => {
    const t = fixtureTemplates();
    const content = "export const slug = '__DASH_SLUG__';\nexport const shared = true;\n";
    featureOf(t, 'alpha').files.push({ path: 'src/lib/info.ts', content });
    featureOf(t, 'beta').files.push({ path: 'src/lib/info.ts', content });
    const e = errorOf(() => gen(['alpha', 'beta'], t));
    expect(e.code).toBe('invalid-template');
    expect(e.details).toEqual(['alpha: src/lib/info.ts', 'beta: src/lib/info.ts']);
  });

  it('대소문자만 다른 두 새 경로는 invalid-path (기존 겹침 검사)', () => {
    const t = fixtureTemplates();
    featureOf(t, 'alpha').files.push({ path: 'src/lib/Shared.ts', content: 'x\n' });
    featureOf(t, 'beta').files.push({ path: 'src/lib/shared.ts', content: 'x\n' });
    expect(errorOf(() => gen(['alpha', 'beta'], t)).code).toBe('invalid-path');
  });

  it('바이너리: 바이트가 같으면 허용, 한 바이트라도 다르면 오류', () => {
    const same = fixtureTemplates();
    featureOf(same, 'alpha').files.push({ path: 'static/x.png', content: new Uint8Array([1, 2, 3]) });
    featureOf(same, 'beta').files.push({ path: 'static/x.png', content: new Uint8Array([1, 2, 3]) });
    expect(gen(['alpha', 'beta'], same).find((f) => f.path === 'static/x.png')?.content).toEqual(new Uint8Array([1, 2, 3]));

    const diff = fixtureTemplates();
    featureOf(diff, 'alpha').files.push({ path: 'static/x.png', content: new Uint8Array([1, 2, 3]) });
    featureOf(diff, 'beta').files.push({ path: 'static/x.png', content: new Uint8Array([1, 2, 4]) });
    expect(errorOf(() => gen(['alpha', 'beta'], diff)).code).toBe('dependency-conflict');
  });

  it('충돌하는 기능이 켜지지 않으면 문제없다', () => {
    const t = fixtureTemplates();
    featureOf(t, 'beta').files.push({ path: 'src/lib/alpha.ts', content: 'beta version\n' });
    expect(text(gen(['beta'], t), 'src/lib/alpha.ts')).toBe('beta version\n');
  });
});

describe('generateFiles: package.json scripts (3-0)', () => {
  const withBaseScripts = (t: TemplateSet, scripts: Record<string, string>) => {
    const pkg = t.base.find((f) => f.path === 'package.json') as GeneratedFile;
    const parsed = JSON.parse(pkg.content as string);
    pkg.content = `${JSON.stringify({ ...parsed, scripts }, null, 2)}\n`;
    return t;
  };
  const BASE_SCRIPTS = { dev: 'vite dev', build: 'vite build', test: 'vitest run' };

  it('조각 scripts를 더한다: base 순서 유지, 더한 키는 뒤에 이름순', () => {
    const t = withBaseScripts(fixtureTemplates(), BASE_SCRIPTS);
    t.features.alpha = { ...t.features.alpha!, manifest: { ...t.features.alpha!.manifest, scripts: { 'db:migrate': 'drizzle-kit migrate', 'batch:run': 'node batch.js' } } };
    t.features.beta = { ...t.features.beta!, manifest: { ...t.features.beta!.manifest, scripts: { 'a:first': 'echo a' } } };
    const pkg = JSON.parse(text(gen(['alpha', 'beta'], t), 'package.json'));
    expect(Object.keys(pkg.scripts)).toEqual(['dev', 'build', 'test', 'a:first', 'batch:run', 'db:migrate']);
    expect(pkg.scripts['db:migrate']).toBe('drizzle-kit migrate');
  });

  it('base에 scripts가 없어도 만든다', () => {
    const t = fixtureTemplates();
    t.features.beta = { manifest: { scripts: { 'db:migrate': 'drizzle-kit migrate' } }, files: [] };
    expect(JSON.parse(text(gen(['beta'], t), 'package.json')).scripts).toEqual({ 'db:migrate': 'drizzle-kit migrate' });
  });

  it('더한 키가 없으면 package.json scripts를 바꾸지 않는다', () => {
    const t = withBaseScripts(fixtureTemplates(), { test: 'vitest run', build: 'vite build' });
    expect(Object.keys(JSON.parse(text(gen(['alpha'], t), 'package.json')).scripts)).toEqual(['test', 'build']);
  });

  it('base와 같은 키·다른 값이면 dependency-conflict (summary에 경로 없음)', () => {
    const t = withBaseScripts(fixtureTemplates(), BASE_SCRIPTS);
    t.features.beta = { manifest: { scripts: { test: 'vitest run --coverage' } }, files: [] };
    const e = errorOf(() => gen(['beta'], t));
    expect(e.code).toBe('dependency-conflict');
    expect(e.summary).toBe('기능 조각의 npm 스크립트(scripts)가 충돌합니다.');
    expect(e.details).toEqual(['scripts.test: base는 "vitest run", beta는 "vitest run --coverage"']);
  });

  it('조각끼리 같은 키·다른 값이면 dependency-conflict', () => {
    const t = fixtureTemplates();
    t.features.alpha = { ...t.features.alpha!, manifest: { scripts: { 'batch:run': 'node a.js' } } };
    t.features.beta = { manifest: { scripts: { 'batch:run': 'node b.js' } }, files: [] };
    const e = errorOf(() => gen(['alpha', 'beta'], t));
    expect(e.code).toBe('dependency-conflict');
    expect(e.details).toEqual(['scripts.batch:run: alpha는 "node a.js", beta는 "node b.js"']);
  });

  it('같은 키·같은 값이면 허용 (base와도, 조각끼리도)', () => {
    const t = withBaseScripts(fixtureTemplates(), BASE_SCRIPTS);
    t.features.alpha = { ...t.features.alpha!, manifest: { scripts: { test: 'vitest run', 'batch:run': 'node batch.js' } } };
    t.features.beta = { manifest: { scripts: { 'batch:run': 'node batch.js' } }, files: [] };
    const pkg = JSON.parse(text(gen(['alpha', 'beta'], t), 'package.json'));
    expect(pkg.scripts).toEqual({ ...BASE_SCRIPTS, 'batch:run': 'node batch.js' });
    expect(Object.keys(pkg.scripts)).toEqual(['dev', 'build', 'test', 'batch:run']);
  });

  it('scripts 값·키 검사: 빈 값·공백만·줄바꿈·제어 문자·이상한 키는 invalid-template', () => {
    const bad: Record<string, string>[] = [
      { x: '' },
      { x: '   ' },
      { x: 'a\nb' },
      { x: 'a\r\nb' },
      { x: 'a\u2028b' },
      { x: 'a\u0007b' },
      { '': 'echo' },
      { 'a b': 'echo' },
      { 'a;b': 'echo' },
      { ':x': 'echo' },
      { constructor: 'echo' },
      { [`a${'b'.repeat(64)}`]: 'echo' },
      // npm 수명 주기 키와 pre*·post* (3단계 보안 L3)
      ...['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare', 'prepack',
        'postpack', 'dependencies', 'pretest', 'postbuild', 'prebuild', 'postdb:migrate', 'Prepare', 'INSTALL',
        'PostInstall', 'pre', 'post'].map((k) => ({ [k]: 'echo' })),
    ];
    for (const scripts of bad) {
      const t = fixtureTemplates();
      t.features.beta = { manifest: { scripts }, files: [] };
      expect(errorOf(() => gen(['beta'], t)).code, JSON.stringify(scripts)).toBe('invalid-template');
    }
  });

  it('무난한 스크립트 이름·명령은 통과', () => {
    const t = fixtureTemplates();
    t.features.beta = {
      manifest: { scripts: { 'db:migrate': 'drizzle-kit migrate', 'test.unit': 'vitest run\t--dir src', 'build:pre': 'node x.js && echo ok', B2: 'x', installer: 'x', 'app:prepare': 'x' } },
      files: [],
    };
    expect(() => gen(['beta'], t)).not.toThrow();
  });

  it('base scripts가 객체가 아니면 invalid-template', () => {
    const t = fixtureTemplates();
    const pkg = t.base.find((f) => f.path === 'package.json') as GeneratedFile;
    pkg.content = `${JSON.stringify({ ...JSON.parse(pkg.content as string), scripts: ['x'] })}\n`;
    t.features.beta = { manifest: { scripts: { x: 'y' } }, files: [] };
    expect(errorOf(() => gen(['beta'], t)).code).toBe('invalid-template');
  });
});

describe('generateFiles: 오류', () => {
  it('보안 M1 재현: 주석을 닫는 이름은 생성 전에 거부', () => {
    for (const name of ['x */ process.exit(7) /*', 'a\u2028j:\u2028  script: id', 'a\u0085b', 'a\u202eb', 'a\u009b2Jb']) {
      expect(() => generateFiles(req({ name }), testMeta, fixtureTemplates()), JSON.stringify(name)).toThrow(
        StarterValidationError,
      );
    }
  });

  it('요청 검증 실패는 StarterValidationError', () => {
    expect(() => generateFiles(req({ slug: 'api' }), testMeta, fixtureTemplates())).toThrow(StarterValidationError);
    expect(() => generateFiles(req({ features: ['wip'] }), testMeta, fixtureTemplates())).toThrow(StarterValidationError);
  });

  it('의존성 버전 충돌 (base와 조각)', () => {
    const t = fixtureTemplates();
    t.features.beta = { manifest: { devDependencies: { typescript: '^5.0.0' } }, files: [] };
    const e = errorOf(() => gen(['beta'], t));
    expect(e.code).toBe('dependency-conflict');
    expect(e.details).toEqual(['typescript: base는 ^6.0.0, beta는 ^5.0.0']);
  });

  it('의존성 버전 충돌 (조각끼리, dependencies·devDependencies 사이 포함)', () => {
    const t = fixtureTemplates();
    t.features.beta = { manifest: { devDependencies: { 'left-pad': '^2.0.0' } }, files: [] };
    const e = errorOf(() => gen(['alpha', 'beta'], t));
    expect(e.code).toBe('dependency-conflict');
    expect(e.details[0]).toContain('left-pad: alpha는 ^1.3.0, beta는 ^2.0.0');
  });

  it('같은 버전이면 충돌이 아니다', () => {
    const t = fixtureTemplates();
    t.features.beta = { manifest: { dependencies: { 'left-pad': '^1.3.0', typescript: '^6.0.0' } }, files: [] };
    const pkg = JSON.parse(text(gen(['alpha', 'beta'], t), 'package.json'));
    expect(pkg.dependencies['left-pad']).toBe('^1.3.0');
    expect(pkg.dependencies.typescript).toBeUndefined();
    expect(pkg.devDependencies.typescript).toBe('^6.0.0');
  });

  it('금지 파일이 결과에 있으면 오류 (.env, .env.local, 서비스 계정 json, csv, xlsx, data/ json)', () => {
    const cases: GeneratedFile[] = [
      { path: '.env', content: '' },
      { path: '.env.local', content: '' },
      { path: 'gcp-service-account.json', content: '{}' },
      { path: 'config/key.json', content: '{"type": "service_account"}' },
      { path: 'data/sales.csv', content: 'a,b\n' },
      { path: 'docs/report.xlsx', content: new Uint8Array([1, 2]) },
      { path: 'data/snapshot/sample.json', content: '[]' },
    ];
    for (const bad of cases) {
      const t = fixtureTemplates();
      t.base.push(bad);
      expect(errorOf(() => gen([], t)).code, bad.path).toBe('forbidden-file');
    }
  });

  it('.env.example은 허용', () => {
    expect(gen().some((f) => f.path === '.env.example')).toBe(true);
  });

  it('조각 파일에 경로 탈출·절대 경로가 있으면 오류', () => {
    for (const path of ['../outside.ts', '/abs.ts', 'C:/win.ts', 'a/../../b.ts', 'a\\b.ts']) {
      const t = fixtureTemplates();
      (t.features.alpha as TemplateSet['features'][string]).files.push({ path, content: '' });
      expect(errorOf(() => gen(['alpha'], t)).code, path).toBe('invalid-path');
    }
  });

  it('조각이 없거나 feature.json이 잘못되면 오류', () => {
    const t = fixtureTemplates();
    delete t.features.beta;
    expect(errorOf(() => gen(['beta'], t)).code).toBe('missing-template');

    const t2 = fixtureTemplates();
    t2.features.beta = { manifest: { dependencies: { x: 'latest' } }, files: [] };
    expect(errorOf(() => gen(['beta'], t2)).code).toBe('invalid-template');

    const t3 = fixtureTemplates();
    t3.features.beta = { manifest: { env: [{ key: 'lower', description: 'x' }] }, files: [] };
    expect(errorOf(() => gen(['beta'], t3)).code).toBe('invalid-template');
  });

  it('조각이 .wiax/starter.json을 덮어쓰면 오류 (대소문자 변형 포함)', () => {
    const t = fixtureTemplates();
    (t.features.alpha as TemplateSet['features'][string]).files.push({ path: '.wiax/starter.json', content: '{}' });
    const e = errorOf(() => gen(['alpha'], t));
    expect(e.code).toBe('invalid-template');
    expect(e.summary).toBe('기능 조각이 .wiax/starter.json를 덮어쓸 수 없습니다: alpha');

    const t2 = fixtureTemplates();
    (t2.features.alpha as TemplateSet['features'][string]).files.push({ path: '.WIAX/Starter.json', content: '{}' });
    expect(errorOf(() => gen(['alpha'], t2)).code).toBe('invalid-template');
  });

  it('base에 package.json이 없으면 오류', () => {
    const t = fixtureTemplates();
    t.base = t.base.filter((f) => f.path !== 'package.json');
    expect(errorOf(() => gen([], t)).code).toBe('missing-template');
  });
});

describe('결정성', () => {
  it('같은 요청 두 번 → generatedAt 외 동일', () => {
    const a = gen(['gamma', 'beta'], fixtureTemplates(), new Date('2026-01-01T00:00:00Z'));
    const b = gen(['gamma', 'beta'], fixtureTemplates(), new Date('2027-06-30T12:34:56Z'));
    const strip = (files: GeneratedFile[]) =>
      files.map((f) =>
        f.path === '.wiax/starter.json'
          ? { path: f.path, content: { ...JSON.parse(f.content as string), generatedAt: null } }
          : f,
      );
    expect(strip(a)).toEqual(strip(b));
    expect(text(a, '.wiax/starter.json')).not.toBe(text(b, '.wiax/starter.json'));
  });

  it('같은 now면 완전히 같다', () => {
    expect(gen(['alpha'])).toEqual(gen(['alpha']));
  });

  it('템플릿 묶음을 바꾸지 않는다', () => {
    const t = fixtureTemplates();
    const before = JSON.stringify(t, (_k, v) => (v instanceof Uint8Array ? [...v] : v));
    gen(['alpha', 'beta'], t);
    expect(JSON.stringify(t, (_k, v) => (v instanceof Uint8Array ? [...v] : v))).toBe(before);
  });
});

describe('generate (index)', () => {
  it('options.templates·now를 받아 generateFiles와 같은 결과', () => {
    const t = fixtureTemplates();
    expect(generate(req({ features: ['alpha'] }), testMeta, { templates: t, now: FIXED_NOW })).toEqual(
      generateFiles(req({ features: ['alpha'] }), testMeta, t, FIXED_NOW),
    );
  });
});
