import { resolve } from '$app/paths';
import { createStarterAuth } from './auth.ts';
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

/** 로그인 (STARTER_AUTH=google 일 때만). base 경로는 resolve 가 상대 경로를 줄 수 있어 요청 주소 기준으로 푼다 */
export const starterAuth = createStarterAuth(process.env, {
  basePath: (event) => new URL(resolve('/'), event.url).pathname,
});
