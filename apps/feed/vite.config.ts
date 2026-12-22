import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // CSS(gzip 약 12KB)를 문서에 넣어 렌더링을 막는 별도 요청을 없앤다
  plugins: [sveltekit({ adapter: adapter(), inlineStyleThreshold: 64 * 1024 })],
  test: { include: ['src/**/*.test.ts'] },
});
