import { createMetadataSource } from './metadata.ts';
import { createRegistryLookup } from './registry.ts';
import { createService } from './service.ts';
import { bundledTemplates } from './templates.ts';

/** 서버 실행용 인스턴스. 환경 변수는 서버에서만 읽는다(클라이언트 번들에 들어가지 않음). */
export const registry = createRegistryLookup({
  url: process.env.STARTER_REGISTRY_URL,
  token: process.env.STARTER_REGISTRY_TOKEN,
});

export const getMetadata = createMetadataSource(registry);

export const service = createService({ metadata: getMetadata, templates: bundledTemplates });
