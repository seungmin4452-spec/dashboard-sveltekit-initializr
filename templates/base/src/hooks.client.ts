import type { HandleClientError } from '@sveltejs/kit/hooks';
import { firstResult, ordered } from '#lib/extensions.ts';

/** 기능 hooks: src/lib/client/hooks/*.ts (시험 파일 제외)의 handleError 를 파일 이름 순으로 합친다 */
const modules = ordered(
  import.meta.glob<{ handleError?: HandleClientError }>(['./lib/client/hooks/*.ts', '!./lib/client/hooks/*.test.ts'], {
    eager: true,
  }),
);

export const handleError = firstResult(modules.map((m) => m.handleError));
