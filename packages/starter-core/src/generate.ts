import { StarterGenerateError } from './errors.ts';
import { resolveFeatures } from './resolve.ts';
import { assertSafeFiles, featurePathProblem, parentDirs, pathProblem } from './safety.ts';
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

/**
 * 생성기가 직접 병합하는 base 파일. 조각 `files/`에 두지 않고 feature.json으로 넣는다.
 * base에 없더라도 조각이 이 경로에 쓰면 오류다.
 */
export const MERGED_PATHS: readonly string[] = ['package.json', '.env.example', 'README.md'];

/**
 * "조각은 새 파일만 더한다"(지시서 3단계, 4단계 결정) 위반을 찾는다.
 *
 * 조각 파일 경로가 base 템플릿 경로, 병합 파일(`MERGED_PATHS`), `.wiax/starter.json`과 같으면 위반이다.
 * Windows·macOS를 생각해 대소문자만 다른 경로도 같은 경로로 본다(`assertSafeFiles`의 겹침 검사와 같은 기준).
 * 돌려주는 줄은 `<기능 id>: <조각 경로>` 형식이다(대소문자가 다르면 겹친 base 경로도 붙인다).
 */
export function featureOverwrites(
  base: readonly GeneratedFile[],
  features: readonly { id: string; files: readonly GeneratedFile[] }[],
): string[] {
  const reserved = new Map<string, string>();
  for (const p of [...MERGED_PATHS, STARTER_RECORD_PATH]) reserved.set(p.toLowerCase(), p);
  for (const f of base) reserved.set(f.path.toLowerCase(), f.path);
  const out: string[] = [];
  for (const { id, files } of features) {
    for (const f of files) {
      const hit = reserved.get(f.path.toLowerCase());
      if (hit === undefined) continue;
      out.push(hit === f.path ? `${id}: ${f.path}` : `${id}: ${f.path} (base의 ${hit}와(과) 대소문자만 다름)`);
    }
  }
  return out;
}

const OVERWRITE_SUMMARY = '기능 조각이 base 템플릿에 있는 파일에 씁니다. 조각은 새 파일만 더할 수 있습니다.';
const FEATURE_PATH_SUMMARY =
  '기능 조각 파일 경로가 규칙에 맞지 않습니다. (ASCII 허용 문자만, ~숫자 짧은 이름 금지, 파일과 폴더 이름 겹침 금지)';

/**
 * 기능 조각 파일 경로 규칙 위반을 찾는다(심층 방어, 3단계 보안 L2).
 *
 * - 경로 문자: `featurePathProblem`(ASCII 허용 목록, `~숫자` 8.3 짧은 이름 꼴 금지, `pathProblem`)
 * - 파일↔폴더 접두사 충돌(대소문자 무시): 조각 경로가 base·병합 파일·`.wiax/starter.json`·함께 넘긴 다른 조각의
 *   **파일을 폴더처럼** 쓰거나(`src/lib/extensions.ts/evil.ts`), 그쪽의 **폴더와 같은 이름의 파일**(`src`)이면 위반.
 *
 * 돌려주는 줄은 `<기능 id>: <JSON 경로> (<이유>)` 형식. base끼리의 충돌은 보지 않는다(`assertSafeFiles`가 본다).
 */
export function featurePathProblems(
  base: readonly GeneratedFile[],
  features: readonly { id: string; files: readonly GeneratedFile[] }[],
): string[] {
  type Owned = { owner: string; path: string };
  const fileOwners = new Map<string, Owned>();
  const dirOwners = new Map<string, Owned>();
  const add = (owner: string, path: string) => {
    const lower = path.toLowerCase();
    if (!fileOwners.has(lower)) fileOwners.set(lower, { owner, path });
    for (const d of parentDirs(path)) {
      const dl = d.toLowerCase();
      if (!dirOwners.has(dl)) dirOwners.set(dl, { owner, path });
    }
  };
  for (const p of [...MERGED_PATHS, STARTER_RECORD_PATH]) add('base', p);
  for (const f of base) add('base', f.path);
  for (const { id, files } of features) for (const f of files) add(id, f.path);

  const out = new Set<string>();
  for (const { id, files } of features) {
    for (const f of files) {
      // 경로 탈출·절대 경로 등 `pathProblem` 위반은 기존대로 `assertSafeFiles`(invalid-path)·묶음 파싱이 맡는다.
      if (pathProblem(f.path)) continue;
      const where = `${id}: ${JSON.stringify(f.path)}`;
      const bad = featurePathProblem(f.path);
      if (bad) {
        out.add(`${where} (${bad})`);
        continue;
      }
      const asDir = dirOwners.get(f.path.toLowerCase());
      if (asDir !== undefined) out.add(`${where} (${asDir.owner}의 ${asDir.path}가 이 이름을 폴더로 씀)`);
      for (const d of parentDirs(f.path)) {
        const asFile = fileOwners.get(d.toLowerCase());
        if (asFile !== undefined) out.add(`${where} (${asFile.owner}의 파일 ${asFile.path}을(를) 폴더로 씀)`);
      }
    }
  }
  return [...out];
}

/**
 * 템플릿 묶음 전체(켜지지 않은 조각 포함)에 "새 파일만" 규칙과 조각 경로 규칙을 확인한다.
 * 템플릿을 읽거나 묶는 시점(`loadTemplates`, `parseTemplateBundle`, 빌드)에 일찍 실패시키려고 쓴다.
 * 파일↔폴더 충돌은 조각마다 base와만 본다(조각끼리는 함께 켜질 때 `generateFiles`가 본다).
 */
export function assertFeaturesAddOnly(set: TemplateSet): void {
  const entries = Object.entries(set.features).map(([id, f]) => ({ id, files: f.files }));
  const problems = featureOverwrites(set.base, entries);
  if (problems.length > 0) throw new StarterGenerateError('invalid-template', OVERWRITE_SUMMARY, problems);
  const pathProblems = entries.flatMap((e) => featurePathProblems(set.base, [e]));
  if (pathProblems.length > 0) throw new StarterGenerateError('invalid-template', FEATURE_PATH_SUMMARY, pathProblems);
}

const DEP_SECTIONS = ['dependencies', 'devDependencies'] as const;
const VERSIONED_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

type PackageJson = Record<string, unknown> & Partial<Record<(typeof VERSIONED_SECTIONS)[number], Record<string, string>>>;

function sortKeys(obj: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => comparePaths(a, b)));
}

/**
 * feature.json `scripts`를 package.json `scripts`에 합친다.
 *
 * - base나 앞 조각에 같은 키가 **다른 값**이면 `dependency-conflict`(모두 모아 한 번에), 같은 값이면 그대로.
 * - 순서: base 키는 원래 순서 그대로, 조각이 더한 키는 그 뒤에 키 이름순(코드 단위)으로.
 *   (npm 관례상 scripts는 사람이 정한 순서가 의미 있으므로 base 순서를 건드리지 않는다.)
 * - 조각 값은 토큰을 치환하지 않는다(의존성·env와 같음). 더한 키가 없으면 섹션을 바꾸지 않는다.
 */
function mergeScripts(pkg: PackageJson, enabled: { def: FeatureDef; manifest: FeatureManifest }[]): void {
  const raw = pkg.scripts;
  if (raw !== undefined && (raw === null || typeof raw !== 'object' || Array.isArray(raw))) {
    throw new StarterGenerateError('invalid-template', 'package.json의 scripts가 객체가 아닙니다.');
  }
  const base = (raw ?? {}) as Record<string, unknown>;
  const current = new Map<string, { value: unknown; origin: string }>(
    Object.entries(base).map(([k, v]) => [k, { value: v, origin: 'base' }]),
  );
  const added = new Map<string, string>();
  const conflicts: string[] = [];
  for (const { def, manifest } of enabled) {
    for (const [key, value] of Object.entries(manifest.scripts ?? {})) {
      const prev = current.get(key);
      if (prev === undefined) {
        current.set(key, { value, origin: def.id });
        added.set(key, value);
      } else if (prev.value !== value) {
        conflicts.push(`scripts.${key}: ${prev.origin}는 ${JSON.stringify(prev.value)}, ${def.id}는 ${JSON.stringify(value)}`);
      }
    }
  }
  if (conflicts.length > 0) {
    throw new StarterGenerateError('dependency-conflict', '기능 조각의 npm 스크립트(scripts)가 충돌합니다.', conflicts);
  }
  if (added.size === 0) return;
  const extra = [...added.entries()].sort(([a], [b]) => comparePaths(a, b));
  pkg.scripts = Object.fromEntries([...Object.entries(base), ...extra]);
}

const encoder = new TextEncoder();

function toBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? encoder.encode(content) : content;
}

/** 두 내용이 바이트 단위로 같은지(문자열은 UTF-8로 본다). */
function sameContent(a: string | Uint8Array, b: string | Uint8Array): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  const x = toBytes(a);
  const y = toBytes(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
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

  mergeScripts(pkg, enabled);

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
 * 2. 켜진 기능 조각의 파일을 메타데이터 순서로 더한다. 조각은 **새 파일만** 더한다:
 *    base에 있는 경로(대소문자 무시)·병합 파일(`MERGED_PATHS`)·`.wiax/starter.json`에 쓰면 invalid-template.
 *    조각 경로는 `featurePathProblems`(ASCII 허용 목록, `~숫자` 금지, 파일↔폴더 충돌)를 어기면 invalid-template.
 *    두 조각이 같은 새 경로를 쓰면 내용이 바이트 단위로 같을 때만 허용(다르면 dependency-conflict).
 * 3. feature.json으로 package.json 의존성·scripts 병합(충돌 시 오류), .env.example 키 추가, README 문단 추가.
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

  // 기능 조각은 새 파일만 더한다(base 덮어쓰기 금지). `create-dashboard add`가 같은 조각을 기존 앱에 쓰기 위해서다.
  for (const { def, files: featureFiles } of enabled) {
    if (featureFiles.some((f) => f.path === STARTER_RECORD_PATH)) {
      throw new StarterGenerateError('invalid-template', `기능 조각이 ${STARTER_RECORD_PATH}를 덮어쓸 수 없습니다: ${def.id}`);
    }
  }
  const overwrites = featureOverwrites(
    templates.base,
    enabled.map(({ def, files: featureFiles }) => ({ id: def.id, files: featureFiles })),
  );
  if (overwrites.length > 0) throw new StarterGenerateError('invalid-template', OVERWRITE_SUMMARY, overwrites);
  const badFeaturePaths = featurePathProblems(
    templates.base,
    enabled.map(({ def, files: featureFiles }) => ({ id: def.id, files: featureFiles })),
  );
  if (badFeaturePaths.length > 0) {
    throw new StarterGenerateError('invalid-template', FEATURE_PATH_SUMMARY, badFeaturePaths);
  }

  const files = new Map<string, string | Uint8Array>();
  for (const f of templates.base) files.set(f.path, applyTokens(f, values).content);
  /** 새 경로 → 그 경로를 처음 쓴 조각 id. 위에서 base 경로와 겹치지 않음을 확인했다. */
  const writtenBy = new Map<string, string>();
  const pathConflicts: string[] = [];
  for (const { def, files: featureFiles } of enabled) {
    for (const f of featureFiles) {
      const content = applyTokens(f, values).content;
      const owner = writtenBy.get(f.path);
      if (owner !== undefined) {
        // 켜진 두 조각이 같은 경로를 쓰면 내용이 바이트 단위로 같아야 한다(batch 공용 파일 등).
        if (!sameContent(files.get(f.path) as string | Uint8Array, content)) {
          pathConflicts.push(`${f.path}: ${owner}와(과) ${def.id}의 내용이 다릅니다`);
        }
        continue;
      }
      writtenBy.set(f.path, def.id);
      files.set(f.path, content);
    }
  }
  if (pathConflicts.length > 0) {
    throw new StarterGenerateError('dependency-conflict', '켜진 기능 조각끼리 같은 파일에 다른 내용을 씁니다.', pathConflicts);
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
