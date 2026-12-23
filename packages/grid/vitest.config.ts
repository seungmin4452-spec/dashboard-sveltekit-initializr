import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// 서버 렌더(node)와 브라우저 동작(happy-dom) 두 묶음으로 돌린다.
// @tanstack/svelte-table 은 .svelte.js(runes)라 외부 모듈로 두지 않고 함께 컴파일한다.
const inline = { server: { deps: { inline: [/@tanstack\//] } } };

export default defineConfig({
  plugins: [svelte()],
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'node', include: ['test/**/*.test.ts'], exclude: ['test/**/*.dom.svelte.test.ts'], environment: 'node', ...inline },
      },
      {
        extends: true,
        resolve: { conditions: ['browser'] },
        test: { name: 'dom', include: ['test/**/*.dom.svelte.test.ts'], environment: 'happy-dom', ...inline },
      },
    ],
  },
});
