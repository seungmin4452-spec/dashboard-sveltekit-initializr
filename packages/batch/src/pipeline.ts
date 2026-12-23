/**
 * 배치 파이프라인: 잠금 → 추출 → 계약 검증 → staging COPY → mart 교체 → 감사 기록·알림.
 *
 * 한 작업의 흐름 (한 연결에서)
 *   1. pg_try_advisory_lock — 같은 잠금 이름의 작업이 돌고 있으면 건너뛴다(종료 코드 2, 로그·알림)
 *   2. BEGIN → TRUNCATE staging → COPY staging FROM STDIN (원천 행을 계약으로 검사하며 흘려 넣는다)
 *   3. 위반 정책·빈 결과 확인 → DELETE mart → INSERT INTO mart SELECT … FROM staging
 *   4. 감사 기록 batch.run (같은 트랜잭션) → COMMIT
 *   실패하면 ROLLBACK(staging·mart 모두 이전 그대로) → 감사 기록 batch.fail → 로그·알림.
 *
 * DB 연결·감사 기록·알림·로그는 모두 주입받는다(@wiax/dashboard-db 에 의존하지 않는다).
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import pgCopy from 'pg-copy-streams';
import { columnPairs, qualifiedTable, quotedColumn, type BatchJob, type BatchSource, type SourceRows } from './job.ts';
import { csvLine, CsvValueError } from './csv.ts';
import { lockKeys } from './lock.ts';
import { consoleLogger, type BatchLogger, type BatchNotice, type BatchNotifier } from './notify.ts';
import { safeError, type SafeError } from './redact.ts';
import { checkRow, INVALID_SAMPLE_LIMIT, invalidLimitExceeded, type InvalidRow } from './validate.ts';

/** 종료 코드: 0 성공, 1 실패, 2 이미 돌고 있어 건너뜀 */
export const BATCH_EXIT = { ok: 0, failed: 1, skipped: 2 } as const;
export type BatchExitCode = (typeof BATCH_EXIT)[keyof typeof BATCH_EXIT];

/** pg PoolClient 와 같은 모양 (pg 타입에 의존하지 않으려고 최소한만 적는다) */
export interface BatchClient {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: (...args: any[]) => any;
  release(destroy?: Error | boolean): void;
}

/** 감사 기록 한 줄 (@wiax/dashboard-db recordAudit 의 AuditEntry 와 같은 모양) */
export interface BatchAuditEntry {
  actorId: string;
  /** batch.run(성공) · batch.fail(실패) · batch.skip(잠금으로 건너뜀) */
  action: 'batch.run' | 'batch.fail' | 'batch.skip';
  /** mart 테이블 (예: mart.sample) */
  entity: string;
  /** 작업 이름 */
  entityId: string;
  after: Record<string, unknown>;
}

export interface RunOptions<C extends BatchClient> {
  /** 연결 하나를 빌린다 (예: `() => database.pool.connect()`). 작업마다 하나 쓰고 돌려준다 */
  connect: () => Promise<C>;
  /**
   * 감사 기록 (예: `(entry, client) => recordAudit(drizzle({ client }), entry)`).
   * 성공 기록은 mart 교체와 같은 트랜잭션에서 불린다. 없으면 감사 기록을 남기지 않는다.
   */
  audit?: (entry: BatchAuditEntry, client: C) => Promise<void>;
  /** 알림 (실패·건너뜀). 예: chatNotifier({ url: process.env.CHAT_WEBHOOK_URL }) */
  notify?: BatchNotifier;
  /** 성공도 알릴지 (기본 false) */
  notifyOnSuccess?: boolean;
  /** 로그 (기본 consoleLogger: JSON 한 줄) */
  log?: BatchLogger;
  /** 오류 문구에서 가릴 값 (envSecrets()·database.secrets() 등) */
  secrets?: readonly string[];
  /** 감사 기록의 actor_id (기본 'batch') */
  actorId?: string;
  /** 시험용 시계 (ms) */
  now?: () => number;
}

export type BatchStage = 'config' | 'connect' | 'lock' | 'source' | 'extract' | 'validate' | 'load' | 'replace' | 'audit' | 'commit';

export interface BatchResult {
  job: string;
  status: 'success' | 'skipped' | 'failed';
  exitCode: BatchExitCode;
  /** 원천에서 읽은 행 수 */
  total: number;
  /** staging 에 넣은 행 수 */
  loaded: number;
  /** 계약 위반 행 수 */
  invalid: number;
  /** 위반 예시 (최대 10건, 값 없이 행 번호·경로·코드만) */
  invalidSamples: InvalidRow[];
  /** mart 에 들어간 행 수 */
  replaced: number;
  durationMs: number;
  /** 실패한 단계 */
  stage?: BatchStage;
  /** 가린 오류 요약 */
  error?: SafeError;
}

const STAGE_LABEL: Record<BatchStage, string> = {
  config: '작업 정의',
  connect: 'DB 연결',
  lock: '잠금',
  source: '원천 준비',
  extract: '추출',
  validate: '계약 검증',
  load: 'staging 적재',
  replace: 'mart 교체',
  audit: '감사 기록',
  commit: '커밋',
};

/** 단계 정보를 붙인 오류 */
class StageError extends Error {
  readonly stage: BatchStage;
  constructor(stage: BatchStage, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'StageError';
    this.stage = stage;
  }
}

/** 단계 오류 → 원래 오류 */
function rootCause(error: unknown): unknown {
  return error instanceof StageError ? error.cause : error;
}

/** 원천 행을 검사하며 COPY 로 흘려 넣을 CSV 조각을 만든다 */
interface LoadState {
  total: number;
  loaded: number;
  invalid: number;
  samples: InvalidRow[];
}

const CHUNK_BYTES = 64 * 1024;

async function* csvChunks(job: BatchJob, source: BatchSource, state: LoadState): AsyncGenerator<string> {
  const pairs = columnPairs(job.staging.columns);
  const maxRows = job.maxRows ?? 1_000_000;
  const failFast = (job.invalid?.policy ?? 'fail') === 'fail';
  let rows: SourceRows;
  try {
    rows = await source.extract();
  } catch (error) {
    throw new StageError('extract', error);
  }
  const iterator: Iterator<unknown> | AsyncIterator<unknown> =
    Symbol.asyncIterator in Object(rows)
      ? (rows as AsyncIterable<unknown>)[Symbol.asyncIterator]()
      : (rows as Iterable<unknown>)[Symbol.iterator]();
  let buffer = '';
  try {
    for (;;) {
      let next: IteratorResult<unknown>;
      try {
        next = await iterator.next();
      } catch (error) {
        throw new StageError('extract', error);
      }
      if (next.done) break;
      state.total++;
      if (state.total > maxRows) throw new StageError('extract', new Error(`원천 행이 최대 ${maxRows}행을 넘었습니다.`));
      const raw = next.value;
      const checked =
        typeof raw === 'object' && raw !== null && !Array.isArray(raw)
          ? checkRow(job.contract, raw as Record<string, unknown>, state.total)
          : { ok: false as const, invalid: { row: state.total, issues: [{ path: '(행)', code: 'not_object' }] } };
      let line: string | undefined;
      let invalid: InvalidRow | undefined;
      if (checked.ok) {
        try {
          const value = checked.value as Record<string, unknown>;
          line = csvLine(pairs.map(([, key]) => value[key]));
        } catch (error) {
          if (!(error instanceof CsvValueError)) throw error;
          invalid = { row: state.total, issues: [{ path: '(행)', code: 'unsupported_value' }] };
        }
      } else invalid = checked.invalid;
      if (invalid) {
        state.invalid++;
        if (state.samples.length < INVALID_SAMPLE_LIMIT) state.samples.push(invalid);
        // skip 정책의 개수 상한은 바로 멈춘다(비율은 끝까지 읽어야 안다)
        const policy = job.invalid;
        if (policy?.policy === 'skip' && policy.maxCount !== undefined && state.invalid > policy.maxCount) {
          throw new StageError('validate', new Error(invalidLimitExceeded(policy, state.invalid, state.total)));
        }
        continue;
      }
      // fail 정책: 위반이 하나라도 나오면 더 넣지 않고 끝까지 세기만 한다(보고용)
      if (failFast && state.invalid > 0) continue;
      state.loaded++;
      buffer += line;
      if (buffer.length >= CHUNK_BYTES) {
        yield buffer;
        buffer = '';
      }
    }
  } finally {
    // 중간에 멈추면 원천 스트림도 닫는다
    if (typeof iterator.return === 'function') await Promise.resolve(iterator.return()).catch(() => {});
  }
  if (buffer) yield buffer;
}

async function resolveSource(job: BatchJob): Promise<BatchSource> {
  try {
    const source = typeof job.source === 'function' ? await job.source() : job.source;
    if (!source || typeof source.extract !== 'function') throw new TypeError('source 에 extract() 가 없습니다.');
    return source;
  } catch (error) {
    throw new StageError('source', error);
  }
}

async function step<T>(stage: BatchStage, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw error instanceof StageError ? error : new StageError(stage, error);
  }
}

/** 작업 하나를 실행한다. 던지지 않고 결과(성공·건너뜀·실패)를 돌려준다 */
export async function runJob<T extends Record<string, unknown>, C extends BatchClient>(
  job: BatchJob<T>,
  options: RunOptions<C>,
): Promise<BatchResult> {
  const log = options.log ?? consoleLogger();
  const now = options.now ?? Date.now;
  const started = now();
  const actorId = options.actorId ?? 'batch';
  const secrets = options.secrets ?? [];
  const lockName = job.lockName ?? job.mart.table;
  const state: LoadState = { total: 0, loaded: 0, invalid: 0, samples: [] };
  let replaced = 0;

  const notify = async (notice: BatchNotice) => {
    if (!options.notify) return;
    try {
      await options.notify(notice);
    } catch {
      log('warn', 'batch.notify', { job: job.name, result: 'error' });
    }
  };
  const audit = async (client: C, action: BatchAuditEntry['action'], after: Record<string, unknown>) => {
    if (options.audit) await options.audit({ actorId, action, entity: job.mart.table, entityId: job.name, after }, client);
  };
  const result = (status: BatchResult['status'], extra: Partial<BatchResult> = {}): BatchResult => ({
    job: job.name,
    status,
    exitCode: status === 'success' ? BATCH_EXIT.ok : status === 'skipped' ? BATCH_EXIT.skipped : BATCH_EXIT.failed,
    total: state.total,
    loaded: state.loaded,
    invalid: state.invalid,
    invalidSamples: state.samples,
    replaced,
    durationMs: Math.max(0, now() - started),
    ...extra,
  });

  let client: C | undefined;
  let locked = false;
  let inTransaction = false;
  let broken = false;
  const typed = (job as unknown as BatchJob);

  try {
    let staging: string, mart: string, stagingCols: string, martCols: string, select: string;
    try {
      staging = qualifiedTable(job.staging.table);
      mart = qualifiedTable(job.mart.table);
      const pairs = columnPairs(job.staging.columns);
      stagingCols = pairs.map(([c]) => quotedColumn(c)).join(', ');
      martCols = (job.mart.columns ?? pairs.map(([c]) => c)).map(quotedColumn).join(', ');
      select = job.mart.select ?? `SELECT ${stagingCols} FROM ${staging}`;
    } catch (error) {
      throw new StageError('config', error);
    }
    const timeout = Math.max(1, Math.floor(job.statementTimeoutMillis ?? 600_000));

    client = await step('connect', () => options.connect());
    const c = client;
    // 연결이 끊겨도 프로세스가 죽지 않게 (오류는 다음 쿼리에서 드러난다)
    (c as unknown as { on?: (e: string, f: () => void) => void }).on?.('error', () => {});

    const [k1, k2] = lockKeys(lockName);
    const got = await step('lock', async () => {
      const r = await c.query('select pg_try_advisory_lock($1::int4, $2::int4) as locked', [k1, k2]);
      return r.rows?.[0]?.locked === true;
    });
    if (!got) {
      const skipped = result('skipped');
      log('warn', 'batch.skip', { job: job.name, reason: 'locked', lock: lockName });
      try {
        await audit(c, 'batch.skip', { reason: 'locked' });
      } catch (error) {
        log('warn', 'batch.audit', { job: job.name, error: safeError(error, secrets) });
      }
      await notify({
        level: 'warn',
        job: job.name,
        status: 'skipped',
        text: `배치 ${job.name} 건너뜀: 이전 실행이 아직 끝나지 않았습니다.`,
      });
      return skipped;
    }
    locked = true;

    const source = await resolveSource(typed);
    log('info', 'batch.start', { job: job.name, source: source.kind });

    await step('load', async () => {
      await c.query('BEGIN');
      inTransaction = true;
      await c.query(`SET LOCAL statement_timeout = ${timeout}`);
      await c.query(`TRUNCATE ${staging}`);
    });
    await step('load', async () => {
      const copy = c.query(pgCopy.from(`COPY ${staging} (${stagingCols}) FROM STDIN WITH (FORMAT csv)`));
      await pipeline(Readable.from(csvChunks(typed, source, state), { objectMode: false }), copy);
    });

    const exceeded = invalidLimitExceeded(job.invalid ?? { policy: 'fail' }, state.invalid, state.total);
    if (exceeded) throw new StageError('validate', new Error(exceeded));
    if (state.loaded === 0 && !job.allowEmpty) {
      throw new StageError('validate', new Error('적재할 행이 0개입니다 (원천이 비었거나 모두 위반). mart 를 비우지 않습니다.'));
    }

    await step('replace', async () => {
      await c.query(`DELETE FROM ${mart}`);
      const r = await c.query(`INSERT INTO ${mart} (${martCols}) ${select}`);
      replaced = typeof r.rowCount === 'number' ? r.rowCount : 0;
    });

    const summary = { total: state.total, loaded: state.loaded, invalid: state.invalid, replaced, source: source.kind };
    await step('audit', () => audit(c, 'batch.run', { ...summary, durationMs: Math.max(0, now() - started) }));
    await step('commit', async () => {
      await c.query('COMMIT');
      inTransaction = false;
    });

    const ok = result('success');
    log('info', 'batch.success', {
      job: job.name,
      ...summary,
      durationMs: ok.durationMs,
      ...(state.samples.length ? { invalidSamples: state.samples } : {}),
    });
    if (options.notifyOnSuccess) {
      await notify({
        level: 'info',
        job: job.name,
        status: 'success',
        text: `배치 ${job.name} 완료: ${replaced}행 교체${state.invalid ? ` (위반 ${state.invalid}행 제외)` : ''}`,
      });
    }
    return ok;
  } catch (thrown) {
    const stage: BatchStage = thrown instanceof StageError ? thrown.stage : 'load';
    const error = safeError(rootCause(thrown), secrets);
    if (client && inTransaction) {
      try {
        await client.query('ROLLBACK');
        inTransaction = false;
      } catch {
        broken = true;
      }
    }
    const failed = result('failed', { stage, error });
    log('error', 'batch.fail', {
      job: job.name,
      stage,
      error,
      total: state.total,
      loaded: state.loaded,
      invalid: state.invalid,
      ...(state.samples.length ? { invalidSamples: state.samples } : {}),
      durationMs: failed.durationMs,
    });
    if (client && !broken) {
      try {
        await audit(client, 'batch.fail', {
          stage,
          error: { name: error.name, ...(error.code ? { code: error.code } : {}), message: error.message },
          total: state.total,
          invalid: state.invalid,
          invalidSamples: state.samples,
        });
      } catch (auditError) {
        log('warn', 'batch.audit', { job: job.name, error: safeError(auditError, secrets) });
      }
    }
    await notify({
      level: 'error',
      job: job.name,
      status: 'failed',
      text: `배치 ${job.name} 실패 (${STAGE_LABEL[stage]}): ${error.message}`,
    });
    return failed;
  } finally {
    if (client) {
      if (locked && !broken) {
        const [k1, k2] = lockKeys(lockName);
        try {
          await client.query('select pg_advisory_unlock($1::int4, $2::int4)', [k1, k2]);
        } catch {
          broken = true;
        }
      }
      // 연결이 망가졌으면 풀에 돌려주지 않고 닫는다(세션 잠금도 함께 풀린다)
      client.release(broken ? true : undefined);
    }
  }
}

export interface RunJobsResult {
  results: BatchResult[];
  /** 하나라도 실패면 1, 아니고 하나라도 건너뜀이면 2, 모두 성공이면 0 */
  exitCode: BatchExitCode;
}

/** 여러 작업을 차례로 실행한다(앞 작업이 실패해도 다음 작업은 돈다) */
export async function runJobs<C extends BatchClient>(
  jobs: readonly BatchJob<Record<string, unknown>>[],
  options: RunOptions<C>,
): Promise<RunJobsResult> {
  const results: BatchResult[] = [];
  for (const job of jobs) results.push(await runJob(job, options));
  const exitCode = results.some((r) => r.status === 'failed')
    ? BATCH_EXIT.failed
    : results.some((r) => r.status === 'skipped')
      ? BATCH_EXIT.skipped
      : BATCH_EXIT.ok;
  return { results, exitCode };
}
