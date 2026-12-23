// sveltekit-superforms 의 message() 로 주고받는 상태 문구의 모양 (입력 폼 기능)
declare global {
  namespace App {
    namespace Superforms {
      type Message = { type: 'success' | 'error'; text: string };
    }
  }
}

export {};
