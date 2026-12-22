/**
 * 파일 시스템에 닿지 않는 부분만 내보낸다(브라우저·번들러용).
 * `generateFiles`에는 템플릿 묶음을 직접 넘긴다(`parseTemplateBundle`로 `templates.json`을 읽어서).
 */
export type {
  FeatureDef,
  FeatureManifest,
  FeatureTemplate,
  GeneratedFile,
  GenerateOptions,
  ResolvedFeatures,
  StarterMetadata,
  StarterRequest,
  TemplateSet,
} from './types.ts';
export { StarterGenerateError, StarterValidationError } from './errors.ts';
export type { StarterGenerateErrorCode, StarterIssue } from './errors.ts';
export {
  FEATURE_ID_PATTERN,
  RESERVED_OBJECT_KEYS,
  VERSION_RANGE_PATTERN,
  featureIdSchema,
  isFeatureId,
  versionRangeSchema,
  NAME_ALLOWED_DESCRIPTION,
  NAME_ALLOWED_PATTERN,
  NAME_MAX_LENGTH,
  ORG_DB_PATTERN,
  RESERVED_SLUGS,
  SLUG_PATTERN,
  featureDefSchema,
  featureManifestSchema,
  nameLength,
  nameSchema,
  orgDbSchema,
  slugSchema,
  starterMetadataSchema,
  starterRequestSchema,
} from './schema.ts';
export { STARTER_VERSION } from './version.ts';
export { defaultFeatures, defaultMetadata } from './metadata.ts';
export { checkRequest, validateMetadata, validateRequest } from './validate.ts';
export type { RequestCheck } from './validate.ts';
export { resolveFeatures } from './resolve.ts';
export { parseFeatureList } from './feature-list.ts';
export { assertSafeFiles, forbiddenReason, pathProblem } from './safety.ts';
export { STARTER_RECORD_PATH, TOKENS, comparePaths, generateFiles, replaceTokens } from './generate.ts';
export type { TokenValues } from './generate.ts';
export { TEMPLATE_BUNDLE_FORMAT, parseTemplateBundle, serializeTemplates } from './bundle.ts';
export type { TemplateBundle } from './bundle.ts';
