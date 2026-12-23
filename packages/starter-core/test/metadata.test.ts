import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { StarterValidationError } from '../src/errors.ts';
import { defaultFeatures, defaultMetadata } from '../src/metadata.ts';
import { resolveFeatures } from '../src/resolve.ts';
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

  it('@wiax/* 범위: core·ui ^0.2.0, log·auth·db·grid·batch ^0.1.0 (기능을 열 때 추가)', () => {
    expect(defaultMetadata.packages).toEqual({
      '@wiax/dashboard-core': '^0.2.0',
      '@wiax/dashboard-ui': '^0.2.0',
      '@wiax/dashboard-log': '^0.1.0',
      '@wiax/dashboard-auth': '^0.1.0',
      '@wiax/dashboard-db': '^0.1.0',
      '@wiax/dashboard-grid': '^0.1.0',
      '@wiax/dashboard-batch': '^0.1.0',
    });
  });

  it('기능 7개 모두 열림, crud는 auth·db, batch 두 기능은 db 필요', () => {
    expect(defaultMetadata.features.map((f) => f.id)).toEqual([
      'log', 'auth', 'db', 'crud', 'grid', 'batch-bigquery', 'batch-sheets',
    ]);
    expect(defaultMetadata.features.filter((f) => f.available).map((f) => f.id)).toEqual([
      'log', 'auth', 'db', 'crud', 'grid', 'batch-bigquery', 'batch-sheets',
    ]);
    expect(defaultMetadata.features.find((f) => f.id === 'crud')?.requires).toEqual(['auth', 'db']);
    expect(defaultMetadata.features.find((f) => f.id === 'batch-bigquery')?.requires).toEqual(['db']);
    expect(defaultMetadata.features.find((f) => f.id === 'batch-sheets')?.requires).toEqual(['db']);
    expect(resolveFeatures({ features: ['batch-sheets'] }, defaultMetadata).features).toEqual(['db', 'batch-sheets']);
  });

  it('auth는 db 필요: 기능이 열리면 auth만 요청해도 db가 함께 켜진다 (3-0)', () => {
    expect(defaultMetadata.features.find((f) => f.id === 'auth')?.requires).toEqual(['db']);
    const open = { ...defaultMetadata, features: defaultMetadata.features.map((f) => ({ ...f, available: true })) };
    const r = resolveFeatures({ features: ['auth'] }, open);
    expect(r.features).toEqual(['auth', 'db']);
    expect(r.notices).toEqual(['DB을(를) 켰습니다: 로그인에 필요합니다.']);
    expect(resolveFeatures({ features: ['crud'] }, open).features).toEqual(['auth', 'db', 'crud']);
  });

  it('auth만 열고 db가 준비 중이면 auth 요청은 검증 오류', () => {
    const meta = { ...defaultMetadata, features: defaultMetadata.features.map((f) => ({ ...f, available: f.id === 'auth' })) };
    expect(() => resolveFeatures({ features: ['auth'] }, meta)).toThrow(StarterValidationError);
  });

  it('기본 선택은 비어 있고, 준비 중 기능은 요청할 수 없다', () => {
    expect(defaultFeatures(defaultMetadata)).toEqual([]);
    // 기본 메타데이터는 모든 기능이 열려 있으므로 하나를 준비 중으로 바꾼 사본으로 확인한다
    const closed = {
      ...defaultMetadata,
      features: defaultMetadata.features.map((f) => (f.id === 'batch-sheets' ? { ...f, available: false } : f)),
    };
    const r = checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['batch-sheets'] }, closed);
    expect(r.ok).toBe(false);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['batch-sheets'] }, defaultMetadata).ok).toBe(true);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['batch-bigquery'] }, defaultMetadata).ok).toBe(true);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['log'] }, defaultMetadata).ok).toBe(true);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['db'] }, defaultMetadata).ok).toBe(true);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['grid'] }, defaultMetadata).ok).toBe(true);
    expect(checkRequest({ name: '시험', slug: 'test', orgDb: 'test', features: ['auth'] }, defaultMetadata).ok).toBe(true);
  });

  it('기본 메타데이터: auth만 요청하면 db가 함께 켜진다', () => {
    const r = resolveFeatures({ features: ['auth'] }, defaultMetadata);
    expect(r.features).toEqual(['auth', 'db']);
    expect(r.notices).toEqual(['DB을(를) 켰습니다: 로그인에 필요합니다.']);
  });

  it('default: true여도 available: false면 기본 선택에서 빠진다', () => {
    const meta = {
      ...defaultMetadata,
      features: defaultMetadata.features.map((f) => ({ ...f, default: true, available: f.id === 'grid' })),
    };
    expect(defaultFeatures(meta)).toEqual(['grid']);
  });
});
