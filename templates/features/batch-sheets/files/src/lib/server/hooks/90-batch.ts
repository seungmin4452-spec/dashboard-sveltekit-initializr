/**
 * 배치 실행 진입점. 웹과 같은 빌드(build/)를 `node build --batch [작업…]`(= pnpm batch:run)으로 띄우면
 * 웹 서버가 포트를 열기 전(init)에 배치를 돌리고 종료 코드와 함께 끝난다.
 *   종료 코드: 0 성공, 1 실패, 2 같은 작업이 이미 돌고 있어 건너뜀
 * --batch 가 없으면(평소의 node build · pnpm dev) 아무것도 하지 않고, 배치 코드도 불러오지 않는다.
 */
function flush(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => stream.write('', () => resolve()));
}

export async function init() {
  const argv = process.argv.slice(2);
  if (!argv.some((arg) => arg === '--batch' || arg.startsWith('--batch='))) return;
  const { runBatch } = await import('#lib/server/batch/run.ts');
  const code = await runBatch(argv);
  await flush(process.stdout);
  await flush(process.stderr);
  process.exit(code);
}
