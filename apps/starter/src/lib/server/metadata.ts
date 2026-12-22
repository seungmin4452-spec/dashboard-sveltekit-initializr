import { defaultMetadata, type StarterMetadata } from '@wiax/starter-core/pure';
import type { RegistryLookup } from './registry.ts';

/** starter-core 기본 메타데이터에 레지스트리 조회 결과(`@wiax/*` 범위)를 덮어쓴다. */
export function createMetadataSource(registry: RegistryLookup, base: StarterMetadata = defaultMetadata) {
  return async function metadata(): Promise<StarterMetadata> {
    if (!registry.enabled) return base;
    return { ...base, packages: await registry.resolvePackages(base.packages) };
  };
}
