/**
 * 배치 실행기 (서버 전용). hooks/90-batch.ts 가 `node build --batch [작업…]` 일 때만 부른다.
 *
 * 작업은 ./jobs/*.ts 의 default export(defineJob)다. 작업 하나의 흐름:
 *   잠금(같은 mart 테이블 작업은 동시에 하나) → 원천 추출 → 화면과 같은 Zod 계약으로 검증
 *   → staging COPY → mart 교체(한 트랜잭션) → audit.events 기록(batch.run · batch.fail · batch.skip) → 실패·건너뜀 알림
 *
 * 로그는 stdout/stderr 에 JSON 한 줄씩(cron·컨테이너 로그로 모은다). 서비스 계정 파일 경로·웹훅 주소·DB 연결 정보는
 * 로그·알림·감사 기록에 나오지 않게 가린다. 계약 위반 행은 값 없이 행 번호·필드·오류 코드만 남긴다.
 */
import {
  BATCH_EXIT,
  chatNotifier,
  consoleLogger,
  envSecrets,
  parseBatchArgs,
  runJobs,
  safeError,
  selectJobs,
  type BatchJob,
} from '@wiax/dashboard-batch';
import { recordAudit } from '@wiax/dashboard-db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { database } from '#lib/server/db/index.ts';

const modules = import.meta.glob<{ default: BatchJob }>(['./jobs/*.ts', '!./jobs/*.test.ts']);

export async function runBatch(argv: readonly string[]): Promise<number> {
  const log = consoleLogger();
  const secrets = () => [...envSecrets(), ...database.secrets()];
  try {
    const args = parseBatchArgs(argv) ?? { jobs: [] };
    const all = await Promise.all(
      Object.keys(modules)
        .sort()
        .map(async (path) => (await modules[path]!()).default),
    );
    const jobs = selectJobs(all, args.jobs);
    if (!database.configured) {
      log('error', 'batch.config', { message: 'DATABASE_URL 이 설정되지 않았습니다.' });
      return BATCH_EXIT.failed;
    }
    const { exitCode } = await runJobs(jobs, {
      connect: () => database.pool.connect(),
      // 성공 기록은 mart 교체와 같은 트랜잭션(client)에서 남는다
      audit: (entry, client) => recordAudit(drizzle({ client }), entry),
      notify: chatNotifier({
        url: process.env.CHAT_WEBHOOK_URL,
        service: process.env.APP_SERVICE || '__DASH_SLUG__-dashboard',
        log,
      }),
      log,
      secrets: secrets(),
    });
    return exitCode;
  } catch (error) {
    log('error', 'batch.config', { error: safeError(error, secrets()) });
    return BATCH_EXIT.failed;
  } finally {
    await database.close();
  }
}
