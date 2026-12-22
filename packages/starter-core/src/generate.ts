import { StarterGenerateError } from './errors.ts';
import { resolveFeatures } from './resolve.ts';
import { assertSafeFiles } from './safety.ts';
import { featureManifestSchema } from './schema.ts';
import type {
  FeatureDef,
  FeatureManifest,
  GeneratedFile,
  StarterMetadata,
  StarterRequest,
  TemplateSet,
} from './types.ts';
import { validateMetadata, validateRequest } from './validate.ts';

export const STARTER_RECORD_PATH = '.wiax/starter.json';

/** 자리표시자 토큰. 이 네 개뿐이다(공유 계약). */
export const TOKENS = {
  name: '__DASH_NAME__',
  slug: '__DASH_SLUG__',
  orgDb: '__ORG_DB__',
  starterVersion: '__STARTER_VERSION__',
} as const;

export interface TokenValues {
  name: string;
  slug: string;
  orgDb: string;
  starterVersion: string;
}

export function replaceTokens(text: string, values: TokenValues): string {
  return text
    .replaceAll(TOKENS.name, values.name)
    .replaceAll(TOKENS.slug, values.slug)
    .replaceAll(TOKENS.orgDb, values.orgDb)
    .replaceAll(TOKENS.starterVersion, values.starterVersion);
}

function applyTokens(file: GeneratedFile, values: TokenValues): GeneratedFile {
  return typeof file.content === 'string'
    ? { path: file.path, content: replaceTokens(file.content, values) }
    : { path: file.path, content: file.content };
}

/** 경로 비교는 코드 단위 순서(로캘 무관). */
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const DEP_SECTIONS = ['dependencies', 'devDependencies'] as const;
const VERSIONED_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

type PackageJson = Record<string, unknown> & Partial<Record<(typeof VERSIONED_SECTIONS)[number], Record<string, string>>>;

function sortKeys(obj: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => comparePaths(a, b)));
}

function mergePackageJson(
  text: string,
  enabled: { def: FeatureDef; manifest: FeatureManifest }[],
  packages: Record<string, string>,
): string {
  let pkg: PackageJson;
  try {
    pkg = JSON.parse(text) as PackageJson;
  } catch (e) {
    throw new StarterGenerateError('invalid-template', 'package.json을 읽을 수 없습니다.', [String(e)]);
  }
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
    throw new StarterGenerateError('invalid-template', 'package.json이 객체가 아닙니다.');
  }

  /** 이름 → 그 버전을 정한 곳(base 또는 기능 id) */
  const origin = new Map<string, string>();
  for (const section of DEP_SECTIONS) {
    for (const name of Object.keys(pkg[section] ?? {})) origin.set(name, 'base');
  }

  const conflicts: string[] = [];
  const touched = new Set<(typeof DEP_SECTIONS)[number]>();
  for (const { def, manifest } of enabled) {
    for (const section of DEP_SECTIONS) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        // @wiax/* 등 메타데이터가 정하는 패키지는 아래에서 메타데이터 값으로 덮어쓴다.
        if (name in packages) {
          if (pkg.dependencies?.[name] === undefined && pkg.devDependencies?.[name] === undefined) {
            pkg[section] = { ...(pkg[section] ?? {}), [name]: range };
            touched.add(section);
          }
          continue;
        }
        const existing = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
        if (existing === undefined) {
          pkg[section] = { ...(pkg[section] ?? {}), [name]: range };
          origin.set(name, def.id);
          touched.add(section);
        } else if (existing !== range) {
          conflicts.push(`${name}: ${origin.get(name) ?? 'base'}는 ${existing}, ${def.id}는 ${range}`);
        }
      }
    }
  }
  if (conflicts.length > 0) {
    throw new StarterGenerateError('dependency-conflict', '기능 조각의 의존성 버전이 충돌합니다.', conflicts);
  }

  for (const section of VERSIONED_SECTIONS) {
    const deps = pkg[section];
    if (!deps) continue;
    for (const name of Object.keys(deps)) {
      const range = packages[name];
      if (range !== undefined) deps[name] = range;
    }
  }
  for (const section of touched) {
    const deps = pkg[section];
    if (deps) pkg[section] = sortKeys(deps);
  }
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

function withTrailingNewline(text: string): string {
  return text.length === 0 || text.endsWith('\n') ? text : `${text}\n`;
}

function mergeEnvExample(text: string | undefined, enabled: { manifest: FeatureManifest }[]): string | undefined {
  const existing = new Set<string>();
  for (const line of (text ?? '').split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=/.exec(line);
    if (m) existing.add(m[1] as string);
  }
  let out = withTrailingNewline(text ?? '');
  let changed = false;
  for (const { manifest } of enabled) {
    const entries = (manifest.env ?? []).filter((e) => !existing.has(e.key));
    if (entries.length === 0) continue;
    if (out.length > 0) out += '\n';
    for (const e of entries) {
      out += `# ${e.description}\n${e.key}=\n`;
      existing.add(e.key);
    }
    changed = true;
  }
  return changed ? out : text;
}

function mergeReadme(text: string | undefined, enabled: { def: FeatureDef; manifest: FeatureManifest }[]): string | undefined {
  if (enabled.length === 0) return text;
  let out = withTrailingNewline(text ?? '');
  if (out.length > 0) out += '\n';
  out += '## 켜진 기능\n';
  for (const { def, manifest } of enabled) {
    const body = (manifest.readme ?? def.description).trim();
    out += `\n### ${def.name}\n\n${body}\n`;
  }
  return out;
}

/**
 * 순수 생성기. 템플릿 묶음을 받아 파일 목록을 만든다. 파일 시스템에 접근하지 않는다.
 *
 * 1. base 파일의 토큰을 바꾼다.
 * 2. 켜진 기능 조각을 메타데이터 순서로 덮어쓴다(같은 경로면 조각이 이김).
 * 3. feature.json으로 package.json 의존성 병합(충돌 시 오류), .env.example 키 추가, README 문단 추가.
 *    `meta.packages`에 있는 패키지(@wiax/*)의 범위는 메타데이터 값으로 덮어쓴다.
 * 4. `.wiax/starter.json` 기록.
 * 5. 경로순 정렬, 경로·금지 파일 검사.
 */
export function generateFiles(
  req: StarterRequest,
  meta: StarterMetadata,
  templates: TemplateSet,
  now: Date = new Date(),
): GeneratedFile[] {
  const metadata = validateMetadata(meta);
  const request = validateRequest(req, metadata);
  const { features } = resolveFeatures(request, metadata);

  const values: TokenValues = {
    name: request.name,
    slug: request.slug,
    orgDb: request.orgDb,
    starterVersion: metadata.starterVersion,
  };

  const byId = new Map(metadata.features.map((f) => [f.id, f]));
  const enabled = features.map((id) => {
    const tpl = Object.hasOwn(templates.features, id) ? templates.features[id] : undefined;
    if (!tpl) {
      throw new StarterGenerateError('missing-template', `기능 조각이 없습니다: templates/features/${id}`);
    }
    const parsed = featureManifestSchema.safeParse(tpl.manifest);
    if (!parsed.success) {
      throw new StarterGenerateError(
        'invalid-template',
        `feature.json이 올바르지 않습니다: ${id}`,
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      );
    }
    return { def: byId.get(id) as FeatureDef, manifest: parsed.data as FeatureManifest, files: tpl.files };
  });

  if (templates.base.length === 0) {
    throw new StarterGenerateError('missing-template', 'base 템플릿이 비어 있습니다.');
  }

  const files = new Map<string, string | Uint8Array>();
  for (const f of templates.base) files.set(f.path, applyTokens(f, values).content);
  for (const { def, files: featureFiles } of enabled) {
    for (const f of featureFiles) {
      if (f.path === STARTER_RECORD_PATH) {
        throw new StarterGenerateError('invalid-template', `기능 조각이 ${STARTER_RECORD_PATH}를 덮어쓸 수 없습니다: ${def.id}`);
      }
      files.set(f.path, applyTokens(f, values).content);
    }
  }

  const pkgText = files.get('package.json');
  if (typeof pkgText !== 'string') {
    throw new StarterGenerateError('missing-template', 'base 템플릿에 package.json이 없습니다.');
  }
  files.set('package.json', mergePackageJson(pkgText, enabled, metadata.packages));

  const envText = files.get('.env.example');
  if (envText instanceof Uint8Array) throw new StarterGenerateError('invalid-template', '.env.example이 텍스트가 아닙니다.');
  const env = mergeEnvExample(envText, enabled);
  if (env !== undefined) files.set('.env.example', env);

  const readmeText = files.get('README.md');
  if (readmeText instanceof Uint8Array) throw new StarterGenerateError('invalid-template', 'README.md가 텍스트가 아닙니다.');
  const readme = mergeReadme(readmeText, enabled);
  if (readme !== undefined) files.set('README.md', readme);

  const record = {
    starterVersion: metadata.starterVersion,
    request: {
      name: request.name,
      slug: request.slug,
      orgDb: request.orgDb,
      features: request.features,
    },
    features,
    generatedAt: now.toISOString(),
  };
  files.set(STARTER_RECORD_PATH, `${JSON.stringify(record, null, 2)}\n`);

  const out: GeneratedFile[] = [...files.entries()]
    .map(([path, content]) => ({ path, content }))
    .sort((a, b) => comparePaths(a.path, b.path));
  assertSafeFiles(out);
  return out;
}
