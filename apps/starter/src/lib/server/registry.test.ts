import { defaultMetadata } from '@wiax/starter-core/pure';
import { describe, expect, it, vi } from 'vitest';
import { createMetadataSource } from './metadata.ts';
import { createRegistryLookup, packageUrl } from './registry.ts';

const TOKEN = 'glpat-SECRET-registry-token-123';
const URL_BASE = 'https://registry.example.test/api/v4/packages/npm/';
const FIXED = { '@wiax/dashboard-core': '^0.2.0', '@wiax/dashboard-ui': '^0.2.0' };

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function setup(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, extra: { clock?: () => number } = {}) {
  const warnings: string[] = [];
  const fetchMock = vi.fn(fetchImpl);
  const lookup = createRegistryLookup({
    url: URL_BASE,
    token: TOKEN,
    fetch: fetchMock as unknown as typeof fetch,
    timeoutMs: 50,
    warn: (l) => warnings.push(l),
    ...extra,
  });
  return { lookup, fetchMock, warnings };
}

describe('registry lookup', () => {
  it('URL이 없으면 조회하지 않고 고정 버전', async () => {
    const fetchMock = vi.fn();
    const lookup = createRegistryLookup({ fetch: fetchMock as unknown as typeof fetch, token: TOKEN });
    expect(lookup.enabled).toBe(false);
    expect(await lookup.resolvePackages(FIXED)).toEqual(FIXED);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('성공하면 ^x.y.z, 토큰은 헤더로만', async () => {
    const { lookup, fetchMock, warnings } = setup(async (u) =>
      jsonRes({ name: 'x', 'dist-tags': { latest: u.includes('core') ? '0.3.1' : '0.2.7' } }),
    );
    expect(await lookup.resolvePackages(FIXED)).toEqual({ '@wiax/dashboard-core': '^0.3.1', '@wiax/dashboard-ui': '^0.2.7' });
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe(`${URL_BASE}@wiax%2fdashboard-core`);
    expect(calledUrl).not.toContain(TOKEN);
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    expect(warnings).toEqual([]);
  });

  it('결과를 캐시한다(시간이 지나면 다시 조회)', async () => {
    let now = 1_000_000;
    const { lookup, fetchMock } = setup(async () => jsonRes({ 'dist-tags': { latest: '0.3.0' } }), { clock: () => now });
    await lookup.resolvePackages(FIXED);
    await lookup.resolvePackages(FIXED);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += 11 * 60 * 1000;
    await lookup.resolvePackages(FIXED);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  const failures: [string, (u: string, init?: RequestInit) => Promise<Response>, string][] = [
    ['HTTP 오류', async () => new Response(`{"message":"401 Unauthorized ${TOKEN}"}`, { status: 401 }), 'http'],
    ['네트워크 오류', async () => Promise.reject(new TypeError(`fetch failed for ${TOKEN}`)), 'network'],
    [
      '시간 초과',
      (_u, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
      'timeout',
    ],
    ['JSON 아님', async () => new Response(`<html>${TOKEN}</html>`, { status: 200 }), 'invalid-json'],
    ['latest 없음', async () => jsonRes({ 'dist-tags': {} }), 'invalid-version'],
    ['프리릴리스', async () => jsonRes({ 'dist-tags': { latest: '0.3.0-beta.1' } }), 'invalid-version'],
    ['범위 문자열', async () => jsonRes({ 'dist-tags': { latest: '>=0.3.0' } }), 'invalid-version'],
    ['latest 태그', async () => jsonRes({ 'dist-tags': { latest: 'latest' } }), 'invalid-version'],
  ];

  for (const [label, impl, reason] of failures) {
    it(`${label} → 고정 버전 + 경고 한 줄(토큰·본문 없음)`, async () => {
      const { lookup, warnings } = setup(impl);
      expect(await lookup.resolvePackages(FIXED)).toEqual(FIXED);
      expect(warnings).toHaveLength(2);
      for (const w of warnings) {
        expect(w).not.toContain('\n');
        expect(w).not.toContain(TOKEN);
        expect(w).not.toContain('SECRET');
        expect(w).not.toContain('Unauthorized');
        expect(w).not.toContain('<html>');
        expect(JSON.parse(w)).toMatchObject({ event: 'starter.registry', level: 'warn', reason, fallback: 'metadata' });
      }
    });
  }

  it('한 패키지만 실패하면 그 패키지만 고정 버전', async () => {
    const { lookup } = setup(async (u) =>
      u.includes('core') ? jsonRes({ 'dist-tags': { latest: '0.4.0' } }) : new Response('', { status: 500 }),
    );
    expect(await lookup.resolvePackages(FIXED)).toEqual({ '@wiax/dashboard-core': '^0.4.0', '@wiax/dashboard-ui': '^0.2.0' });
  });

  it('리디렉트는 따라가지 않는다(redirect: error)', async () => {
    const { lookup, fetchMock } = setup(async () => jsonRes({ 'dist-tags': { latest: '0.3.0' } }));
    await lookup.resolvePackages(FIXED);
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].redirect).toBe('error');
  });

  it('토큰이 있는데 https가 아니면 조회를 끄고 경고 한 줄(토큰·주소 없음)', async () => {
    const warnings: string[] = [];
    const fetchMock = vi.fn();
    const lookup = createRegistryLookup({
      url: 'http://registry.example.test/npm/',
      token: TOKEN,
      fetch: fetchMock as unknown as typeof fetch,
      warn: (l) => warnings.push(l),
    });
    expect(lookup.enabled).toBe(false);
    expect(await lookup.resolvePackages(FIXED)).toEqual(FIXED);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain(TOKEN);
    expect(warnings[0]).not.toContain('registry.example.test');
    expect(JSON.parse(warnings[0] as string)).toMatchObject({ event: 'starter.registry', reason: 'insecure-url', lookup: 'disabled' });
  });

  it('토큰이 없으면 http도 허용, 잘못된 주소·인증 정보가 든 주소는 끈다', async () => {
    const fetchMock = vi.fn(async () => jsonRes({ 'dist-tags': { latest: '0.3.0' } }));
    const plain = createRegistryLookup({ url: 'http://localhost:4873/', fetch: fetchMock as unknown as typeof fetch, warn: () => {} });
    expect(plain.enabled).toBe(true);
    expect(await plain.resolvePackages(FIXED)).toEqual({ '@wiax/dashboard-core': '^0.3.0', '@wiax/dashboard-ui': '^0.3.0' });

    for (const bad of ['not a url', 'file:///etc/npm', `https://user:${TOKEN}@registry.example.test/`]) {
      const warnings: string[] = [];
      const lookup = createRegistryLookup({ url: bad, fetch: fetchMock as unknown as typeof fetch, warn: (l) => warnings.push(l) });
      expect(lookup.enabled, bad).toBe(false);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).not.toContain(TOKEN);
      expect(JSON.parse(warnings[0] as string).reason).toBe('invalid-url');
    }
  });

  it('packageUrl: 끝 / 보정, 범위 이름 인코딩', () => {
    expect(packageUrl('https://r.test/npm', '@wiax/dashboard-ui')).toBe('https://r.test/npm/@wiax%2fdashboard-ui');
  });
});

describe('metadata source', () => {
  it('조회 결과를 packages에 반영하고 나머지는 그대로', async () => {
    const lookup = createRegistryLookup({
      url: URL_BASE,
      fetch: (async () => jsonRes({ 'dist-tags': { latest: '0.5.0' } })) as unknown as typeof fetch,
      warn: () => {},
    });
    const meta = await createMetadataSource(lookup)();
    expect(meta.features).toEqual(defaultMetadata.features);
    expect(meta.starterVersion).toBe(defaultMetadata.starterVersion);
    expect(Object.keys(meta.packages)).toEqual(Object.keys(defaultMetadata.packages));
    expect(Object.values(meta.packages).every((v) => v === '^0.5.0')).toBe(true);
  });
});
