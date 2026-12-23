import type { Handle } from '@sveltejs/kit/hooks';
import { starterAuth } from '#lib/server/instance.ts';
import { composeHandle } from '#lib/server/security.ts';

/**
 * 보안 헤더(가장 바깥) → 로그인 훅(STARTER_AUTH=google 일 때만, 기본 꺼짐) → 라우트.
 * `/health`는 언제나 로그인 없이 열린다.
 */
export const handle: Handle = composeHandle(starterAuth.handle);
