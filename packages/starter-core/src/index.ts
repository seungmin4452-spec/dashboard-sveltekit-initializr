import { generateFiles } from './generate.ts';
import { loadBundledTemplates } from './loader.ts';
import type { GeneratedFile, GenerateOptions, StarterMetadata, StarterRequest } from './types.ts';

export * from './pure.ts';
export {
  BINARY_EXTENSIONS,
  BUNDLED_TEMPLATES_URL,
  EXCLUDED_DIRS,
  EXCLUDED_FILES,
  isBinaryPath,
  isExcludedFile,
  loadBundledTemplates,
  loadTemplates,
} from './loader.ts';

/**
 * 부서 대시보드 프로젝트 파일 목록을 만든다(지시서 1-2 시그니처).
 *
 * - `options.templates`를 주지 않으면 패키지에 묶인 템플릿(`dist/templates.json`)을 쓴다.
 * - `options.now`는 `.wiax/starter.json`의 generatedAt(시험용).
 * - 요청이 잘못되면 `StarterValidationError`, 템플릿 병합·금지 검사 실패는 `StarterGenerateError`.
 *
 * 생성 자체(`generateFiles`)는 순수 함수다. 이 함수는 기본 템플릿을 읽어 오는 얇은 껍데기다.
 */
export function generate(
  req: StarterRequest,
  meta: StarterMetadata,
  options: GenerateOptions = {},
): GeneratedFile[] {
  const templates = options.templates ?? loadBundledTemplates();
  return generateFiles(req, meta, templates, options.now ?? new Date());
}
