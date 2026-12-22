import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  /**
   * 앱이 열리는 경로. 운영은 https://<대시보드 도메인>/__DASH_SLUG__/ 이다.
   * BASE_PATH(실행 환경 또는 .env)로 바꿀 수 있고, 빈 값(BASE_PATH=)이면 루트(/)에서 열린다.
   * 경로는 빌드할 때 정해지므로 `pnpm dev` · `pnpm build` 할 때의 값이 쓰인다.
   */
  // .env 값을 process.env 로 넣는다 (개발 서버의 서버 코드도 같은 값을 읽는다). 실행 환경의 값이 우선한다.
  process.env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const base = (process.env.BASE_PATH ?? '/__DASH_SLUG__').replace(/\/+$/, '') as '' | `/${string}`;

  return {
    plugins: [
      sveltekit({
        adapter: adapter(),
        paths: { base },
        // CSS 를 문서에 넣어 렌더링을 막는 별도 요청을 없앤다
        inlineStyleThreshold: 64 * 1024,
      }),
    ],
    test: { include: ['src/**/*.test.ts'] },
  };
});
