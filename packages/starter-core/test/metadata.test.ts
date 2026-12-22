import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultFeatures, defaultMetadata } from '../src/metadata.ts';
import { checkRequest, validateMetadata } from '../src/validate.ts';
import { STARTER_VERSION } from '../src/version.ts';

describe('defaultMetadata', () => {
  it('스키마를 통과한다', () => {
    expect(validateMetadata(defaultMetadata)).toEqual(defaultMetadata);
  });

  it('starterVersion은 package.json 버전과 같다', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(STARTER_VERSION).toBe(pkg.version);
    expect(defaultMetadata.starterVersion).toBe(pkg.version);
  });

  it('@wiax/* 범위는 ^0.2.0', () => {
    expect(defaultMetadata.packages).toEqual({
      '@wiax/dashboard-core': '^0.2.0',
      '@wiax/dashboard-ui': '^0.2.0',
    });
  });

  it('기능 7개, 모두 준비 중, crud는 auth·db 필요', () => {
    expect(defaultMetadata.features.map((f) => f.id)).toEqual([
      'log', 'auth', 'db', 'crud', 'grid', 'batch-bigquery', 'batch-sheets',
    ]);
    expect(defaultMetadata.features.every((f) => !f.available)).toBe(true);
    expect(defaultMetadata.features.find((f) => f.id === 'crud')?.requires).toEqual(['auth', 'db']);
  });

  it('기본 선택은 비어 있고, 준비 중 기능은 요청할 수 없다', () => {
    expect(defaultFeatures(defaultMetadata)).toEqual([]);
    const r = checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['log'] }, defaultMetadata);
    expect(r.ok).toBe(false);
  });

  it('default: true여도 available: false면 기본 선택에서 빠진다', () => {
    const meta = {
      ...defaultMetadata,
      features: defaultMetadata.features.map((f) => ({ ...f, default: true, available: f.id === 'grid' })),
    };
    expect(defaultFeatures(meta)).toEqual(['grid']);
  });
});
