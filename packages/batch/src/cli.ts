/**
 * 배치 실행 인자. 앱은 `node build --batch [작업 이름…]`(= `pnpm batch:run [작업 이름…]`)으로 배치를 돌린다.
 *
 *   --batch                 모든 작업
 *   --batch a b · --batch=a,b   이름을 고른 작업만 (적은 순서대로)
 */
import { BatchDefinitionError, type BatchJob } from './job.ts';

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface BatchArgs {
  /** 고른 작업 이름 (비면 모든 작업) */
  jobs: string[];
}

/** 배치 인자 오류 (알 수 없는 인자·이름 형식) */
export class BatchArgsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchArgsError';
  }
}

/**
 * argv(process.argv.slice(2))에서 `--batch` 를 찾는다. 없으면 null(평소처럼 웹 서버로 뜬다).
 * `--batch` 뒤의 낱말은 작업 이름으로 본다.
 */
export function parseBatchArgs(argv: readonly string[]): BatchArgs | null {
  const index = argv.findIndex((a) => a === '--batch' || a.startsWith('--batch='));
  if (index === -1) return null;
  const first = argv[index]!;
  const names = first.startsWith('--batch=') ? first.slice('--batch='.length).split(',') : [];
  for (const arg of argv.slice(index + 1)) {
    if (arg.startsWith('-')) throw new BatchArgsError(`알 수 없는 인자: ${JSON.stringify(arg.slice(0, 40))}`);
    names.push(...arg.split(','));
  }
  const jobs: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    if (!NAME.test(name)) throw new BatchArgsError(`작업 이름 형식이 잘못되었습니다: ${JSON.stringify(name.slice(0, 40))}`);
    if (!jobs.includes(name)) jobs.push(name);
  }
  return { jobs };
}

/** 이름으로 작업을 고른다. 비면 전부(이름순). 없는 이름이면 BatchArgsError(있는 이름 목록 포함) */
export function selectJobs<J extends Pick<BatchJob, 'name'>>(all: readonly J[], names: readonly string[]): J[] {
  const byName = new Map<string, J>();
  for (const job of all) {
    if (byName.has(job.name)) throw new BatchDefinitionError(`작업 이름이 겹칩니다: ${job.name}`);
    byName.set(job.name, job);
  }
  const sorted = [...byName.keys()].sort();
  if (names.length === 0) return sorted.map((n) => byName.get(n)!);
  const unknown = names.filter((n) => !byName.has(n));
  if (unknown.length) {
    throw new BatchArgsError(`없는 작업: ${unknown.join(', ')} (있는 작업: ${sorted.join(', ') || '없음'})`);
  }
  return names.map((n) => byName.get(n)!);
}
