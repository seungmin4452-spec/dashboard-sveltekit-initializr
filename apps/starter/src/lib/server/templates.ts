import { parseTemplateBundle, type TemplateSet } from '@wiax/starter-core/pure';
// 빌드할 때 서버 번들에 문자열로 들어간다(실행 시 파일 시스템 상대 경로에 기대지 않음).
import bundleText from '@wiax/starter-core/templates.json?raw';

let cached: TemplateSet | undefined;

/** starter-core에 묶인 템플릿. 처음 한 번만 파싱한다. */
export function bundledTemplates(): TemplateSet {
  cached ??= parseTemplateBundle(bundleText);
  return cached;
}
