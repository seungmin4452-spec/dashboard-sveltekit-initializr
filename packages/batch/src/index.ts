/**
 * @wiax/dashboard-batch (서버 전용: 배치 컨테이너·CLI 에서만 쓴다. 화면 코드에서 가져오지 않는다)
 *
 *   import { defineJob, runJobs, chatNotifier, envSecrets, parseBatchArgs } from '@wiax/dashboard-batch';
 *   import { bigquerySource } from '@wiax/dashboard-batch/bigquery';
 *   import { sheetsSource } from '@wiax/dashboard-batch/sheets';
 *
 * 흐름: advisory lock → 추출 → 계약(Zod) 검증 → staging COPY → mart 교체(한 트랜잭션) → 감사 기록(audit.events)·알림.
 * DB 연결·감사 기록·알림·로그는 주입받는다.
 */
export { BatchArgsError, parseBatchArgs, selectJobs } from './cli.ts';
export type { BatchArgs } from './cli.ts';
export { csvField, csvLine, CsvValueError } from './csv.ts';
export { BatchDefinitionError, columnPairs, defineJob, qualifiedTable, quotedColumn } from './job.ts';
export type { BatchJob, BatchSource, Contract, InvalidPolicy, SourceRow, SourceRows } from './job.ts';
export { LOCK_NAMESPACE, lockKeys } from './lock.ts';
export { chatNotifier, chatSafe, consoleLogger } from './notify.ts';
export type { BatchLevel, BatchLogger, BatchNotice, BatchNotifier, ChatNotifierOptions } from './notify.ts';
export { BATCH_EXIT, runJob, runJobs } from './pipeline.ts';
export type {
  BatchAuditEntry,
  BatchClient,
  BatchExitCode,
  BatchResult,
  BatchStage,
  RunJobsResult,
  RunOptions,
} from './pipeline.ts';
export { envSecrets, maskQuotedValues, redactSecrets, safeError, SECRET_ENV_KEYS } from './redact.ts';
export type { SafeError } from './redact.ts';
export { checkRow, DEFAULT_MAX_INVALID_RATIO, INVALID_SAMPLE_LIMIT, invalidLimitExceeded } from './validate.ts';
export type { InvalidRow } from './validate.ts';
