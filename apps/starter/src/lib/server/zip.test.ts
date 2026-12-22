import { comparePaths, defaultMetadata, generateFiles, type GeneratedFile } from '@wiax/starter-core/pure';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledTemplates } from './templates.ts';
import { buildZip } from './zip.ts';

const NOW = new Date('2026-12-22T00:00:00.000Z');
const req = { name: '사료영업본부', slug: 'feed', orgDb: 'feed', features: [] };
const files = () => generateFiles(req, defaultMetadata, bundledTemplates(), NOW);

/** 중앙 디렉터리 항목을 읽는다(시각·권한·OS 확인용). */
function centralEntries(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = zip.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out: { name: string; time: number; date: number; os: number; attrs: number; localOffset: number }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const os = zip[p + 5] as number;
    const time = view.getUint16(p + 12, true);
    const date = view.getUint16(p + 14, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const attrs = view.getUint32(p + 38, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, time, date, os, attrs, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { out, view };
}

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('buildZip', () => {
  it('같은 파일 목록이면 같은 바이트 (시간대가 달라도)', () => {
    process.env.TZ = 'UTC';
    const a = buildZip(files(), 'feed');
    process.env.TZ = 'Asia/Seoul';
    const b = buildZip(files(), 'feed');
    process.env.TZ = 'America/Los_Angeles';
    const c = buildZip(files(), 'feed');
    expect(Buffer.from(b).equals(Buffer.from(a))).toBe(true);
    expect(Buffer.from(c).equals(Buffer.from(a))).toBe(true);
  });

  it('입력 순서와 상관없이 comparePaths 순서로 쓴다', () => {
    const list = files();
    const shuffled = [...list].reverse();
    expect(Buffer.from(buildZip(shuffled, 'feed')).equals(Buffer.from(buildZip(list, 'feed')))).toBe(true);
  });

  it('최상위 폴더 하나, 고정 시각(1980-01-01 00:00:00), 고정 권한, 내용 그대로', () => {
    const list = files();
    const zip = buildZip(list, 'feed');
    const { out, view } = centralEntries(zip);

    expect(out.map((e) => e.name)).toEqual(
      [...list].sort((x, y) => comparePaths(x.path, y.path)).map((f) => `feed-dashboard/${f.path}`),
    );
    for (const e of out) {
      expect(e.name.startsWith('feed-dashboard/')).toBe(true);
      expect(e.time).toBe(0);
      expect(e.date).toBe((0 << 9) | (1 << 5) | 1);
      expect(e.os).toBe(3);
      expect(e.attrs >>> 16).toBe(0o100644);
      // 로컬 헤더의 시각도 같다
      expect(view.getUint16(e.localOffset + 10, true)).toBe(0);
      expect(view.getUint16(e.localOffset + 12, true)).toBe(0x21);
    }

    const unzipped = unzipSync(zip);
    const decoder = new TextDecoder();
    for (const f of list as GeneratedFile[]) {
      const got = unzipped[`feed-dashboard/${f.path}`];
      expect(got).toBeDefined();
      if (typeof f.content === 'string') expect(decoder.decode(got)).toBe(f.content);
      else expect(Buffer.from(got as Uint8Array).equals(Buffer.from(f.content))).toBe(true);
    }
  });
});
