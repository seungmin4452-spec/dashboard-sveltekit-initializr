import { fileURLToPath } from 'node:url';
import { loadTemplates } from '../src/loader.ts';
import type { GeneratedFile, StarterMetadata, StarterRequest, TemplateSet } from '../src/types.ts';

export const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/templates/', import.meta.url));

export function fixtureTemplates(): TemplateSet {
  const set = loadTemplates(FIXTURE_DIR);
  // 파일 시스템 조각이 없는 기능(delta)은 메모리에서 붙인다.
  set.features.delta = { manifest: {}, files: [{ path: 'src/lib/delta.ts', content: 'export const delta = 1;\n' }] };
  return set;
}

/** 조각 병합 시험용 메타데이터. 기본 메타데이터는 모두 준비 중이라 쓸 수 없다. */
export const testMeta: StarterMetadata = {
  starterVersion: '9.9.9',
  packages: { '@wiax/dashboard-core': '^0.2.0', '@wiax/dashboard-ui': '^0.2.0' },
  features: [
    { id: 'alpha', name: '알파', description: '알파 설명.', default: true, available: true },
    { id: 'beta', name: '베타', description: '베타 설명.', default: false, available: true, conflicts: ['delta'] },
    { id: 'gamma', name: '감마', description: '감마 설명.', default: false, available: true, requires: ['alpha'] },
    { id: 'delta', name: '델타', description: '델타 설명.', default: false, available: true },
    { id: 'wip', name: '준비중', description: '아직.', default: true, available: false },
    { id: 'needs-wip', name: '준비중필요', description: '준비 중 기능에 기댄다.', default: false, available: true, requires: ['wip'] },
  ],
};

export function req(overrides: Partial<StarterRequest> = {}): StarterRequest {
  return { name: '사료영업본부', slug: 'feed', orgDb: 'feed', features: [], ...overrides };
}

export const FIXED_NOW = new Date('2026-01-02T03:04:05.000Z');

export function text(files: GeneratedFile[], path: string): string {
  const f = files.find((x) => x.path === path);
  if (!f) throw new Error(`no file ${path}`);
  if (typeof f.content !== 'string') throw new Error(`binary ${path}`);
  return f.content;
}
