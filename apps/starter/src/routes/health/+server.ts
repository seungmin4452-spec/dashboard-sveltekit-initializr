/** 상태 확인. 로그인 훅이 켜져도 항상 열린다. */
export function GET() {
  return new Response('ok', {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
