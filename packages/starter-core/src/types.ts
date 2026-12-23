/**
 * 공유 계약 타입. 지시서 1-2 그대로다. 바꾸려면 메인 결정이 필요하다.
 */

export interface StarterMetadata {
  starterVersion: string;
  /** '@wiax/dashboard-core' → '^0.2.0' */
  packages: Record<string, string>;
  features: FeatureDef[];
}

export interface FeatureDef {
  /** 'auth' | 'crud' | 'grid' | 'log' | 'batch-bigquery' ... */
  id: string;
  /** 화면 표시 이름 */
  name: string;
  /** 무엇을 넣는지 한두 문장 */
  description: string;
  default: boolean;
  /** 함께 켜져야 하는 기능 (예: crud → auth) */
  requires?: string[];
  /** 함께 켤 수 없는 기능 */
  conflicts?: string[];
  /** 패키지가 준비되기 전에는 false (화면에 '준비 중') */
  available: boolean;
}

export interface StarterRequest {
  /** 1~40자 */
  name: string;
  /** /^[a-z][a-z0-9-]{1,30}$/, 예약어(admin, api, health, starter) 금지 */
  slug: string;
  /** /^[a-z][a-z0-9_]{1,30}$/ */
  orgDb: string;
  features: string[];
}

export interface GeneratedFile {
  /** 상대 경로, '/' 구분, '..' 금지 */
  path: string;
  content: string | Uint8Array;
}

// ---------------------------------------------------------------------------
// 생성기 내부 계약 (템플릿 묶음). 공유 계약 타입은 아니지만 웹·CLI가 주입할 때 쓴다.
// ---------------------------------------------------------------------------

/** `templates/features/<id>/feature.json` */
export interface FeatureManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  /** package.json `scripts`에 병합. 같은 키가 다른 값이면 생성 오류(dependency-conflict). */
  scripts?: Record<string, string>;
  env?: { key: string; description: string }[];
  readme?: string;
}

export interface FeatureTemplate {
  manifest: FeatureManifest;
  /** `files/**` 아래 파일. 경로는 프로젝트 루트 기준. */
  files: GeneratedFile[];
}

/** 템플릿 전체. `loadTemplates(dir)`가 만들고 `generate`가 읽는다. */
export interface TemplateSet {
  base: GeneratedFile[];
  features: Record<string, FeatureTemplate>;
}

export interface GenerateOptions {
  /** 주지 않으면 패키지에 묶인 템플릿을 쓴다. */
  templates?: TemplateSet;
  /** `.wiax/starter.json`의 generatedAt. 시험용. */
  now?: Date;
}

export interface ResolvedFeatures {
  features: string[];
  notices: string[];
}
