import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultMetadata, type StarterMetadata, type TemplateSet } from '@wiax/starter-core';
import { run, type Prompter, type RunIO } from '../src/cli.ts';

const templates: TemplateSet = {
  base: [
    { path: 'package.json', content: '{\n  "name": "__DASH_SLUG__-dashboard",\n  "dependencies": {\n    "@wiax/dashboard-core": "^0.1.0"\n  }\n}\n' },
    { path: 'README.md', content: '# __DASH_NAME__\n\nDB: __ORG_DB__\n' },
    { path: '.env.example', content: 'DASHBOARD_SOURCE=\n' },
  ],
  features: {
    extra: { manifest: { env: [{ key: 'EXTRA_KEY', description: '추가 키' }] }, files: [{ path: 'src/extra.ts', content: 'export {};\n' }] },
  },
};

const metaWithExtra: StarterMetadata = {
  ...defaultMetadata,
  features: [
    ...defaultMetadata.features,
    { id: 'extra', name: '추가', description: '시험용 기능.', default: true, available: true },
  ],
};

let cwd: string;
let out: string[];
let err: string[];

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'create-dashboard-'));
  out = [];
  err = [];
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function io(extra: Partial<RunIO> = {}): RunIO {
  return {
    cwd,
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    templates,
    now: new Date('2026-01-01T00:00:00Z'),
    ...extra,
  };
}

const read = (...p: string[]) => readFileSync(join(cwd, ...p), 'utf8');

describe('인자형 (--yes)', () => {
  it('임시 폴더에 생성: 슬러그=폴더 이름, 조직 DB=슬러그의 - → _, 기능 없음', async () => {
    const code = await run(['sales-team', '--name', '시험', '--yes'], io());
    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(JSON.parse(read('sales-team', 'package.json'))).toEqual({
      name: 'sales-team-dashboard',
      dependencies: { '@wiax/dashboard-core': '^0.2.0' },
    });
    expect(read('sales-team', 'README.md')).toBe('# 시험\n\nDB: sales_team\n');
    const record = JSON.parse(read('sales-team', '.wiax', 'starter.json'));
    expect(record.request).toEqual({ name: '시험', slug: 'sales-team', orgDb: 'sales_team', features: [] });
    expect(record.generatedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('끝나면 다음 할 일을 출력한다', async () => {
    await run(['feed', '--name', '사료영업본부', '--yes'], io());
    const text = out.join('\n');
    for (const s of ['cd feed', 'pnpm install', 'pnpm dev', 'Chat 스페이스', '웹훅', 'dicconnex', 'CHAT_WEBHOOK_URL']) {
      expect(text).toContain(s);
    }
  });

  it('--slug·--org-db를 따로 줄 수 있고, 이름이 없으면 슬러그를 쓴다', async () => {
    const code = await run(['out-dir', '--slug', 'feed', '--org-db', 'feed_db', '--yes'], io());
    expect(code).toBe(0);
    expect(read('out-dir', 'README.md')).toBe('# feed\n\nDB: feed_db\n');
  });

  it('폴더 없이 --slug만 주면 슬러그 이름의 폴더에 만든다', async () => {
    expect(await run(['--slug', 'feed', '--name', '사료', '--yes'], io())).toBe(0);
    expect(existsSync(join(cwd, 'feed', 'package.json'))).toBe(true);
  });

  it('--features로 기능을 켠다', async () => {
    const code = await run(['feed', '--name', '사료', '--features', 'extra', '--yes'], io({ metadata: metaWithExtra }));
    expect(code).toBe(0);
    expect(read('feed', 'src', 'extra.ts')).toBe('export {};\n');
    expect(read('feed', '.env.example')).toContain('# 추가 키\nEXTRA_KEY=\n');
  });

  it('--features는 공백·빈 값·중복을 정리한다 (웹과 같은 parseFeatureList)', async () => {
    const code = await run(['feed', '--name', '사료', '--features', ' extra, ,extra,', '--yes'], io({ metadata: metaWithExtra }));
    expect(err).toEqual([]);
    expect(code).toBe(0);
    const record = JSON.parse(read('feed', '.wiax', 'starter.json'));
    expect(record.request.features).toEqual(['extra']);
    expect(record.features).toEqual(['extra']);
  });

  it('--features 없이 --yes면 기본 선택 기능(available·default)을 켠다', async () => {
    await run(['feed', '--name', '사료', '--yes'], io({ metadata: metaWithExtra }));
    expect(JSON.parse(read('feed', '.wiax', 'starter.json')).features).toEqual(['extra']);
  });

  it('준비 중·알 수 없는 기능은 거부하고 아무것도 쓰지 않는다', async () => {
    // 기본 메타데이터는 모든 기능이 열려 있으므로 하나를 준비 중으로 바꾼 사본으로 확인한다
    const closed: StarterMetadata = {
      ...defaultMetadata,
      features: defaultMetadata.features.map((f) => (f.id === 'batch-sheets' ? { ...f, available: false } : f)),
    };
    expect(await run(['feed', '--name', '사료', '--features', 'batch-sheets', '--yes'], io({ metadata: closed }))).toBe(1);
    expect(err.join('\n')).toContain('준비 중');
    expect(await run(['feed', '--name', '사료', '--features', 'nope', '--yes'], io())).toBe(1);
    expect(err.join('\n')).toContain('알 수 없는 기능');
    expect(existsSync(join(cwd, 'feed'))).toBe(false);
  });

  it('잘못된 슬러그(폴더 이름)·예약어는 거부', async () => {
    expect(await run(['MyTest', '--name', '시험', '--yes'], io())).toBe(1);
    expect(await run(['api', '--name', '시험', '--yes'], io())).toBe(1);
    expect(err.join('\n')).toContain('예약어');
    expect(existsSync(join(cwd, 'MyTest'))).toBe(false);
  });

  it('폴더도 슬러그도 없으면 오류', async () => {
    expect(await run(['--name', '시험', '--yes'], io())).toBe(1);
    expect(err.join('\n')).toContain('--slug');
  });

  it('모르는 옵션은 오류', async () => {
    expect(await run(['feed', '--nope', '--yes'], io())).toBe(1);
  });

  it('--help, --version', async () => {
    expect(await run(['--help'], io())).toBe(0);
    expect(out.join('\n')).toContain('--features');
    out = [];
    expect(await run(['--version'], io())).toBe(0);
    expect(out[0]).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('대상 폴더', () => {
  it('비어 있지 않은 폴더는 거부하고 기존 파일을 건드리지 않는다', async () => {
    mkdirSync(join(cwd, 'feed'));
    writeFileSync(join(cwd, 'feed', 'keep.txt'), 'mine');
    expect(await run(['feed', '--name', '사료', '--yes'], io())).toBe(1);
    expect(err.join('\n')).toContain('--force');
    expect(existsSync(join(cwd, 'feed', 'package.json'))).toBe(false);
    expect(read('feed', 'keep.txt')).toBe('mine');
  });

  it('빈 폴더는 그대로 쓴다', async () => {
    mkdirSync(join(cwd, 'feed'));
    expect(await run(['feed', '--name', '사료', '--yes'], io())).toBe(0);
  });

  it('--force면 비어 있지 않은 폴더에도 쓴다 (같은 경로는 덮어쓰고 나머지는 남김)', async () => {
    mkdirSync(join(cwd, 'feed'));
    writeFileSync(join(cwd, 'feed', 'keep.txt'), 'mine');
    writeFileSync(join(cwd, 'feed', 'README.md'), 'old');
    expect(await run(['feed', '--name', '사료', '--yes', '--force'], io())).toBe(0);
    expect(read('feed', 'keep.txt')).toBe('mine');
    expect(read('feed', 'README.md')).toBe('# 사료\n\nDB: feed\n');
  });

  it('같은 이름의 파일이 있으면 오류', async () => {
    writeFileSync(join(cwd, 'feed'), 'x');
    expect(await run(['feed', '--name', '사료', '--yes', '--force'], io())).toBe(1);
  });
});

describe('--force와 링크 (보안 L1)', () => {
  /** 링크를 만들 수 없는 환경(권한 없음)이면 false */
  function tryLink(fn: () => void): boolean {
    try {
      fn();
      return true;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'EPERM' || code === 'EACCES' || code === 'ENOTSUP') return false;
      throw e;
    }
  }

  it('대상 폴더 안의 폴더 정션·심볼릭 링크를 따라 폴더 밖에 쓰지 않는다', async (ctx) => {
    const outside = join(cwd, 'outside');
    mkdirSync(outside);
    mkdirSync(join(cwd, 'tgt'));
    // 생성 결과에 항상 있는 .wiax/starter.json 의 조상 폴더를 밖으로 연결한다.
    if (!tryLink(() => symlinkSync(outside, join(cwd, 'tgt', '.wiax'), 'junction'))) ctx.skip();
    expect(await run(['tgt', '--slug', 'feed', '--yes', '--force'], io())).toBe(1);
    expect(err.join('\n')).toContain('심볼릭 링크');
    expect(readdirSync(outside)).toEqual([]);
    // 아무것도 쓰지 않는다 (검사 후 한꺼번에 씀)
    expect(existsSync(join(cwd, 'tgt', 'package.json'))).toBe(false);
  });

  it('기존 파일이 심볼릭 링크면 덮어쓰지 않는다', async (ctx) => {
    const outsideFile = join(cwd, 'outside.md');
    writeFileSync(outsideFile, 'outside');
    mkdirSync(join(cwd, 'tgt'));
    if (!tryLink(() => symlinkSync(outsideFile, join(cwd, 'tgt', 'README.md'), 'file'))) ctx.skip();
    expect(await run(['tgt', '--slug', 'feed', '--yes', '--force'], io())).toBe(1);
    expect(readFileSync(outsideFile, 'utf8')).toBe('outside');
  });

  it('기존 파일이 하드 링크면 덮어쓰지 않는다', async (ctx) => {
    const outsideFile = join(cwd, 'outside.md');
    writeFileSync(outsideFile, 'outside');
    mkdirSync(join(cwd, 'tgt'));
    if (!tryLink(() => linkSync(outsideFile, join(cwd, 'tgt', 'README.md')))) ctx.skip();
    expect(await run(['tgt', '--slug', 'feed', '--yes', '--force'], io())).toBe(1);
    expect(err.join('\n')).toContain('하드 링크');
    expect(readFileSync(outsideFile, 'utf8')).toBe('outside');
  });
});

describe('질문형', () => {
  it('이름 → 슬러그 → 조직 DB → 기능 순서로 묻고 기본값을 채워 준다', async () => {
    const asked: string[] = [];
    const prompter: Prompter = {
      intro: () => {},
      text: async (o) => {
        asked.push(`${o.message}|${o.initialValue ?? ''}`);
        if (o.message.startsWith('대시보드 이름')) {
          expect(o.validate('')).toBeDefined();
          return '사료영업본부';
        }
        if (o.message.startsWith('슬러그')) {
          expect(o.validate('admin')).toBeDefined();
          return o.initialValue as string;
        }
        return o.initialValue as string;
      },
      multiselect: async (o) => {
        asked.push(`기능|${o.initialValues.join(',')}|${o.options.map((x) => x.value).join(',')}`);
        return o.initialValues;
      },
    };
    const code = await run(['feed-sales'], io({ prompter, metadata: metaWithExtra }));
    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(asked).toEqual([
      '대시보드 이름 (예: 사료영업본부)|',
      '슬러그 (경로·패키지 이름, 영문 소문자·숫자·-)|feed-sales',
      '조직 DB 이름 (영문 소문자·숫자·_)|feed_sales',
      '기능|extra|log,auth,db,crud,grid,batch-bigquery,batch-sheets,extra',
    ]);
    expect(JSON.parse(read('feed-sales', '.wiax', 'starter.json')).request).toEqual({
      name: '사료영업본부',
      slug: 'feed-sales',
      orgDb: 'feed_sales',
      features: ['extra'],
    });
  });

  it('선택 가능한 기능이 없으면 기능 질문을 건너뛴다', async () => {
    let multiselectCalled = false;
    const prompter: Prompter = {
      intro: () => {},
      text: async (o) => (o.message.startsWith('대시보드 이름') ? '시험' : (o.initialValue as string)),
      multiselect: async () => {
        multiselectCalled = true;
        return [];
      },
    };
    const noneAvailable = { ...defaultMetadata, features: defaultMetadata.features.map((f) => ({ ...f, available: false })) };
    expect(await run(['feed'], io({ prompter, metadata: noneAvailable }))).toBe(0);
    expect(multiselectCalled).toBe(false);
  });
});
