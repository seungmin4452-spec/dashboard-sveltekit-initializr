// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface Locals {
      /** 라우트가 응답으로 바꾼 DatasetError. 로그 기능(@wiax/log)이 켜져 있으면 응답 뒤 원인과 함께 기록한다 */
      datasetError?: unknown;
    }
  }
}
export {};
