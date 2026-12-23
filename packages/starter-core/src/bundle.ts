import { z } from 'zod';
import { StarterGenerateError } from './errors.ts';
import { assertFeaturesAddOnly } from './generate.ts';
import { pathProblem } from './safety.ts';
import { featureIdSchema, featureManifestSchema, isFeatureId } from './schema.ts';
import type { FeatureManifest, GeneratedFile, TemplateSet } from './types.ts';

/**
 * 템플릿 묶음(JSON 한 파일). 빌드 때 저장소 `templates/`를 이 형식으로 `dist/templates.json`에 쓴다.
 *
 * 폴더를 그대로 패키지에 넣지 않는 이유: npm·pnpm pack은 `.npmrc`·`.gitignore`를 빼고,
 * 하위 폴더의 `.gitignore` 규칙을 적용해 템플릿 파일이 사라진다.
 */
export const TEMPLATE_BUNDLE_FORMAT = 1;

const bundledFileSchema = z.union([
  z.strictObject({ path: z.string(), text: z.string() }),
  z.strictObject({ path: z.string(), base64: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/) }),
]);
type BundledFile = z.infer<typeof bundledFileSchema>;

const templateBundleSchema = z.strictObject({
  format: z.literal(TEMPLATE_BUNDLE_FORMAT),
  base: z.array(bundledFileSchema),
  features: z.record(
    featureIdSchema,
    z.strictObject({ manifest: featureManifestSchema, files: z.array(bundledFileSchema) }),
  ),
});

export type TemplateBundle = z.infer<typeof templateBundleSchema>;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function pack(file: GeneratedFile): BundledFile {
  return typeof file.content === 'string'
    ? { path: file.path, text: file.content }
    : { path: file.path, base64: toBase64(file.content) };
}

function unpack(file: BundledFile, where: string): GeneratedFile {
  const problem = pathProblem(file.path);
  if (problem) {
    throw new StarterGenerateError('invalid-template', `템플릿 묶음에 허용되지 않는 경로가 있습니다 (${where}).`, [
      `${JSON.stringify(file.path)}: ${problem}`,
    ]);
  }
  return 'text' in file ? { path: file.path, content: file.text } : { path: file.path, content: fromBase64(file.base64) };
}

export function serializeTemplates(set: TemplateSet): string {
  const bundle = {
    format: TEMPLATE_BUNDLE_FORMAT,
    base: set.base.map(pack),
    features: Object.fromEntries(
      Object.entries(set.features).map(([id, f]) => [id, { manifest: f.manifest, files: f.files.map(pack) }]),
    ),
  };
  return `${JSON.stringify(bundle)}\n`;
}

/**
 * `serializeTemplates` 결과(문자열 또는 JSON.parse한 객체)를 템플릿 묶음으로 되돌린다. 웹에서 주입할 때 쓴다.
 * 형식(zod), 파일 경로(`pathProblem`), 기능 id, feature.json 내용, 조각의 base 덮어쓰기(`assertFeaturesAddOnly`)를
 * 읽는 시점에 검사한다.
 */
export function parseTemplateBundle(input: string | unknown): TemplateSet {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      throw new StarterGenerateError('invalid-template', '템플릿 묶음이 JSON이 아닙니다.');
    }
  }
  // zod record는 `__proto__` 키를 건너뛸 수 있으므로 키를 먼저 직접 본다.
  const rawFeatures = (raw as { features?: unknown } | null)?.features;
  if (rawFeatures !== null && typeof rawFeatures === 'object') {
    const badIds = Object.keys(rawFeatures).filter((id) => !isFeatureId(id));
    if (badIds.length > 0) {
      throw new StarterGenerateError('invalid-template', '템플릿 묶음의 기능 id가 잘못되었습니다.', badIds.map((id) => JSON.stringify(id)));
    }
  }
  const parsed = templateBundleSchema.safeParse(raw);
  if (!parsed.success) {
    throw new StarterGenerateError(
      'invalid-template',
      '템플릿 묶음 형식이 아닙니다.',
      parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  const bundle = parsed.data;
  const set: TemplateSet = {
    base: bundle.base.map((f) => unpack(f, 'base')),
    features: Object.fromEntries(
      Object.entries(bundle.features).map(([id, f]) => [
        id,
        { manifest: f.manifest as FeatureManifest, files: f.files.map((x) => unpack(x, `features/${id}`)) },
      ]),
    ),
  };
  assertFeaturesAddOnly(set);
  return set;
}
