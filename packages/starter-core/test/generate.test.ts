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

  it('조각이 같은 경로를 덮어쓰고 새 파일을 더한다 (토큰 치환 포함)', () => {
    const files = gen(['alpha', 'beta']);
    expect(text(files, 'src/lib/info.ts')).toBe("export const slug = 'feed';\nexport const alpha = true;\n");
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

  it('조각 순서는 메타데이터 순서 (뒤 조각이 이김)', () => {
    const t = fixtureTemplates();
    (t.features.beta as TemplateSet['features'][string]).files.push({ path: 'src/lib/alpha.ts', content: 'beta wins\n' });
    expect(text(gen(['beta', 'alpha'], t), 'src/lib/alpha.ts')).toBe('beta wins\n');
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

  it('조각이 .wiax/starter.json을 덮어쓰면 오류', () => {
    const t = fixtureTemplates();
    (t.features.alpha as TemplateSet['features'][string]).files.push({ path: '.wiax/starter.json', content: '{}' });
    expect(errorOf(() => gen(['alpha'], t)).code).toBe('invalid-template');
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
