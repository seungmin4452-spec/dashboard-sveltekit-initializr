import { defaultMetadata, type StarterMetadata, type TemplateSet } from '@wiax/starter-core/pure';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { toSearch } from '../query.ts';
import { createService, generateLogLine } from './service.ts';
import { bundledTemplates } from './templates.ts';

const NOW = new Date('2026-12-22T01:02:03.000Z');
const NAME = '사료영업본부 (Feed) & Co';

function setup(opts: { templates?: TemplateSet; meta?: StarterMetadata } = {}) {
  const logs: string[] = [];
  const errors: unknown[][] = [];
  const service = createService({
    metadata: async () => opts.meta ?? defaultMetadata,
    templates: () => opts.templates ?? bundledTemplates(),
    now: () => NOW,
    log: (line) => logs.push(line),
    logError: (...args) => errors.push(args),
  });
  return { service, logs, errors };
}

const url = (path: string, qs: string) => new URL(`http://localhost/starter${path}?${qs}`);
const good = toSearch({ name: NAME, slug: 'feed', orgDb: 'feed', features: [] });

describe('GET /api/metadata', () => {
  it('StarterMetadata를 그대로 돌려준다', async () => {
    const { service } = setup();
    const res = await service.metadata();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual(defaultMetadata);
  });
});

describe('GET /api/preview', () => {
  it('파일 목록(comparePaths 순서, UTF-8 바이트 수), 기능, 알림', async () => {
    const { service, logs } = setup();
    const res = await service.preview(url('/api/preview', good));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { files: { path: string; size: number }[]; features: string[]; notices: string[] };
    expect(body.features).toEqual([]);
    expect(body.notices).toEqual([]);
    const paths = body.files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    expect(paths).toContain('package.json');
    expect(paths).toContain('.wiax/starter.json');
    const readme = body.files.find((f) => f.path === 'README.md');
    const file = await (await service.preview(url('/api/preview', `${good}&file=README.md`))).json();
    expect(readme?.size).toBe(new TextEncoder().encode(file.content).length);
    expect(logs).toEqual([]); // 미리보기는 로그하지 않는다
  });

  it('file= 이면 그 파일 내용(JSON)', async () => {
    const { service } = setup();
    const res = await service.preview(url('/api/preview', `${good}&file=${encodeURIComponent('.wiax/starter.json')}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body).toMatchObject({ path: '.wiax/starter.json', binary: false });
    expect(JSON.parse(body.content).request.name).toBe(NAME);
    expect(body.size).toBe(new TextEncoder().encode(body.content).length);
  });

  it('생성 결과에 없는 file= 은 404 { error }', async () => {
    const { service } = setup();
    for (const f of ['nope.txt', '../package.json', '/etc/passwd', '.env']) {
      const res = await service.preview(url('/api/preview', `${good}&file=${encodeURIComponent(f)}`));
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(Object.keys(body)).toEqual(['error']);
    }
  });

  it('검증 실패는 400 { error, issues }', async () => {
    const { service } = setup();
    const res = await service.preview(url('/api/preview', toSearch({ name: '', slug: 'Bad_Slug', orgDb: 'x', features: [] })));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(typeof body.error).toBe('string');
    const fields = body.issues.map((i: { path: string[] }) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['name', 'slug', 'orgDb']));
  });

  it('예약어 슬러그, 알 수 없는 기능, 준비 중 기능도 400', async () => {
    // 기본 메타데이터는 모든 기능이 열려 있으므로 하나를 준비 중으로 바꾼 사본을 주입한다
    const closed: StarterMetadata = {
      ...defaultMetadata,
      features: defaultMetadata.features.map((f) => (f.id === 'batch-sheets' ? { ...f, available: false } : f)),
    };
    const { service } = setup({ meta: closed });
    for (const qs of [
      toSearch({ name: 'a', slug: 'admin', orgDb: 'admin', features: [] }),
      toSearch({ name: 'a', slug: 'feed', orgDb: 'feed', features: ['nope'] }),
      toSearch({ name: 'a', slug: 'feed', orgDb: 'feed', features: ['batch-sheets'] }),
    ]) {
      const res = await service.preview(url('/api/preview', qs));
      expect(res.status).toBe(400);
      expect((await res.json()).issues.length).toBeGreaterThan(0);
    }
  });

  it('값이 너무 길면 검증 전에 400', async () => {
    const { service } = setup();
    const res = await service.preview(url('/api/preview', `${good}&file=${'a'.repeat(201)}`));
    expect(res.status).toBe(400);
    expect((await res.json()).issues[0].path).toEqual(['file']);
  });

  it('생성 실패(StarterGenerateError)는 500 { error: summary } — 경로·details 없음', async () => {
    const base = bundledTemplates();
    const broken: TemplateSet = {
      ...base,
      base: [...base.base, { path: 'data/secret-sales.csv', content: 'a,b\n1,2\n' }],
    };
    const { service, errors } = setup({ templates: broken });
    for (const res of [
      await service.preview(url('/api/preview', good)),
      await service.zip(url('/api/starter.zip', good)),
    ]) {
      expect(res.status).toBe(500);
      const text = await res.text();
      const body = JSON.parse(text);
      expect(Object.keys(body)).toEqual(['error']);
      expect(text).not.toContain('secret-sales');
      expect(text).not.toContain('data/');
    }
    // 상세는 서버 로그에만
    expect(JSON.stringify(errors)).toContain('secret-sales');
  });
});

describe('GET /api/starter.zip', () => {
  it('zip 응답 헤더와 최상위 폴더', async () => {
    const { service } = setup();
    const res = await service.zip(url('/api/starter.zip', good));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="feed-dashboard.zip"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(bytes.length));
    const names = Object.keys(unzipSync(bytes));
    expect(names.every((n) => n.startsWith('feed-dashboard/'))).toBe(true);
    expect(names).toContain('feed-dashboard/.wiax/starter.json');
  });

  it('같은 요청이면 같은 바이트(now 고정)', async () => {
    const { service } = setup();
    const a = new Uint8Array(await (await service.zip(url('/api/starter.zip', good))).arrayBuffer());
    const b = new Uint8Array(await (await service.zip(url('/api/starter.zip', good))).arrayBuffer());
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('검증 실패는 400 { error, issues }, 로그 없음', async () => {
    const { service, logs } = setup();
    const res = await service.zip(url('/api/starter.zip', 'name=a&slug=..%2Fx&orgDb=x'));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['error', 'issues']);
    expect(logs).toEqual([]);
  });

  it('내려받기마다 생성 로그 한 줄 — 이름은 넣지 않는다', async () => {
    const { service, logs } = setup();
    await service.zip(url('/api/starter.zip', good));
    expect(logs).toHaveLength(1);
    const line = logs[0] as string;
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ ts: NOW.toISOString(), event: 'starter.generate', slug: 'feed', features: [] });
    expect(line).not.toContain('사료영업본부');
    expect(line).not.toContain('Feed');
  });
});

describe('generateLogLine', () => {
  it('키는 ts, event, slug, features 뿐', () => {
    const line = generateLogLine(NOW, 'feed', ['auth', 'db']);
    expect(Object.keys(JSON.parse(line))).toEqual(['ts', 'event', 'slug', 'features']);
  });
});
