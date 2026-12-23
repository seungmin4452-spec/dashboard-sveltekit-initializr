import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // dev·build 때 .env 값을 process.env 로 넣는다(서버 코드가 process.env 를 읽는다). 실행 환경의 값이 우선한다.
  // 시험(mode test)은 .env 에 영향받지 않게 읽지 않는다. `node build`(운영)는 .env 를 읽지 않고 실행 환경 값만 쓴다.
  if (mode !== 'test') process.env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  /**
   * 스타터가 열리는 경로. 운영은 https://<대시보드 도메인>/starter/ 이다.
   * BASE_PATH 로 바꿀 수 있고, 빈 값(BASE_PATH=)이면 루트(/)에서 열린다. 빌드할 때 값이 정해진다.
   */
  const base = (process.env.BASE_PATH ?? '/starter').replace(/\/+$/, '') as '' | `/${string}`;

  return {
    plugins: [
      sveltekit({
        adapter: adapter(),
        paths: { base },
        inlineStyleThreshold: 64 * 1024,
        // SvelteKit이 넣는 인라인 스크립트·스타일에는 nonce/hash를 붙인다(mode auto). 외부 출처는 허용하지 않는다.
        csp: {
          mode: 'auto',
          directives: {
            'default-src': ['self'],
            'script-src': ['self'],
            'style-src': ['self'],
            'img-src': ['self', 'data:'],
            'object-src': ['none'],
            'base-uri': ['self'],
            'form-action': ['self'],
            'frame-ancestors': ['none'],
          },
        },
      }),
    ],
    // 템플릿 묶음(templates.json?raw)을 서버 번들에 넣어 실행 시 파일 경로에 기대지 않는다.
    // 로그인 패키지와 그 의존성(jose)도 번들에 넣어 실행 시 외부 패키지는 fflate 뿐이게 한다.
    ssr: { noExternal: ['@wiax/starter-core', '@wiax/dashboard-ui', '@wiax/dashboard-auth', 'jose'] },
    test: { include: ['src/**/*.test.ts'] },
  };
});
