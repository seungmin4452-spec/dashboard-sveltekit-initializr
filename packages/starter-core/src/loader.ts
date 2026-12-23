import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTemplateBundle } from './bundle.ts';
import { StarterGenerateError } from './errors.ts';
import { assertFeaturesAddOnly, comparePaths } from './generate.ts';
import { isFeatureId } from './schema.ts';
import type { FeatureManifest, GeneratedFile, TemplateSet } from './types.ts';

/** 어느 깊이에 있든 건너뛰는 폴더 (소문자로 비교) */
export const EXCLUDED_DIRS: readonly string[] = [
  'node_modules', '.svelte-kit', 'build', 'dist', '.git', 'coverage', '.pnpm-store', 'data', 'logs',
];
/** 어느 깊이에 있든 건너뛰는 파일 (소문자로 비교). `.env`·`.env.*`·`*.log`는 `isExcludedFile`에서. */
export const EXCLUDED_FILES: readonly string[] = ['pnpm-lock.yaml', '.ds_store'];

/** 이 확장자는 `Uint8Array`로 그대로 읽고 토큰을 바꾸지 않는다. 나머지는 UTF-8 문자열. 압축 파일은 금지 대상이라 없다. */
export const BINARY_EXTENSIONS: readonly string[] = [
  'png', 'jpg', 'jpeg', 'gif', 'ico', 'webp', 'avif', 'bmp',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'pdf', 'wasm',
];

export function isExcludedDir(name: string): boolean {
  return EXCLUDED_DIRS.includes(name.toLowerCase());
}

export function isExcludedFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (EXCLUDED_FILES.includes(lower)) return true;
  if (lower.endsWith('.log')) return true;
  return (lower === '.env' || lower.startsWith('.env.')) && name !== '.env.example';
}

export function isBinaryPath(path: string): boolean {
  const i = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  if (i <= slash + 1) return false;
  return BINARY_EXTENSIONS.includes(path.slice(i + 1).toLowerCase());
}

function walk(root: string, rel = ''): GeneratedFile[] {
  const out: GeneratedFile[] = [];
  const abs = rel ? join(root, rel) : root;
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    // 심볼릭 링크는 템플릿 밖을 가리킬 수 있으므로 따라가지 않는다.
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (isExcludedDir(entry.name)) continue;
      out.push(...walk(root, relPath));
    } else if (entry.isFile()) {
      if (isExcludedFile(entry.name)) continue;
      const buf = readFileSync(join(root, relPath));
      out.push({
        path: relPath,
        content: isBinaryPath(relPath) ? new Uint8Array(buf) : buf.toString('utf8'),
      });
    }
  }
  return out.sort((a, b) => comparePaths(a.path, b.path));
}

function isDir(path: string): boolean {
  return existsSync(path) && lstatSync(path).isDirectory();
}

/**
 * 파일 시스템에서 템플릿을 읽는다.
 *
 * ```
 * <dir>/base/**                      → base
 * <dir>/features/<id>/feature.json   → manifest
 * <dir>/features/<id>/files/**       → 조각 파일 (프로젝트 루트 기준 경로)
 * ```
 *
 * 제외(대소문자 무시): node_modules/, .svelte-kit/, build/, dist/, .git/, coverage/, .pnpm-store/, data/, logs/,
 * pnpm-lock.yaml, .DS_Store, *.log, .env·.env.*(.env.example 제외), 심볼릭 링크.
 *
 * 기능 조각이 base 경로(대소문자 무시)·병합 파일·`.wiax/starter.json`에 쓰면 읽는 시점에 `invalid-template`
 * (`assertFeaturesAddOnly`). 빌드(`scripts/bundle-templates.mjs`)가 이 함수를 쓰므로 템플릿을 묶을 때 실패한다.
 */
export function loadTemplates(dir: string | URL): TemplateSet {
  const root = typeof dir === 'string' ? dir : fileURLToPath(dir);
  const baseDir = join(root, 'base');
  if (!isDir(baseDir)) {
    throw new StarterGenerateError('missing-template', 'base 템플릿 폴더가 없습니다.', [baseDir]);
  }
  const base = walk(baseDir);

  const features: TemplateSet['features'] = {};
  const featuresDir = join(root, 'features');
  if (isDir(featuresDir)) {
    const ids = readdirSync(featuresDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(comparePaths);
    for (const id of ids) {
      if (!isFeatureId(id)) {
        throw new StarterGenerateError('invalid-template', `기능 조각 폴더 이름이 잘못되었습니다: ${id}`);
      }
      const featureDir = join(featuresDir, id);
      const unknown = readdirSync(featureDir).filter(
        (n) => n !== 'feature.json' && n !== 'files' && !isExcludedDir(n),
      );
      if (unknown.length > 0) {
        throw new StarterGenerateError(
          'invalid-template',
          `기능 조각에는 feature.json과 files/만 둡니다: ${id}`,
          unknown,
        );
      }
      const manifestPath = join(featureDir, 'feature.json');
      if (!existsSync(manifestPath)) {
        throw new StarterGenerateError('invalid-template', `feature.json이 없습니다: ${id}`);
      }
      let manifest: FeatureManifest;
      try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as FeatureManifest;
      } catch (e) {
        throw new StarterGenerateError('invalid-template', `feature.json을 읽을 수 없습니다: ${id}`, [String(e)]);
      }
      const filesDir = join(featureDir, 'files');
      features[id] = { manifest, files: isDir(filesDir) ? walk(filesDir) : [] };
    }
  }
  const set = { base, features };
  assertFeaturesAddOnly(set);
  return set;
}

/** 패키지에 묶인 템플릿 위치. src/·dist/ 어디서 불러도 `<패키지>/dist/templates.json`. */
export const BUNDLED_TEMPLATES_URL = new URL('../dist/templates.json', import.meta.url);

let bundled: TemplateSet | undefined;

/** 빌드 때 묶인 템플릿을 읽는다(한 번 읽고 캐시). 없으면 빌드하라는 오류. */
export function loadBundledTemplates(): TemplateSet {
  if (bundled) return bundled;
  const path = fileURLToPath(BUNDLED_TEMPLATES_URL);
  if (!existsSync(path)) {
    throw new StarterGenerateError(
      'missing-template',
      '@wiax/starter-core에 묶인 템플릿이 없습니다. ' +
        '저장소 templates/base가 있는 상태에서 `pnpm --filter @wiax/starter-core build`로 다시 빌드하세요.',
      [path],
    );
  }
  bundled = parseTemplateBundle(readFileSync(path, 'utf8'));
  return bundled;
}
