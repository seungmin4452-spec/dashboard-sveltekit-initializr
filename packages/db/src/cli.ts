#!/usr/bin/env node
/**
 * wiax-db-migrate — `pnpm db:migrate` 가 부르는 마이그레이션 실행기.
 *
 *   wiax-db-migrate [--dir drizzle]
 *
 * DATABASE_URL 은 실행 환경(CI 변수)에서 읽는다. 로컬에서는 실행 폴더의 .env 도 읽는다(이미 있는 환경 변수가 우선).
 * 종료 코드: 0 성공, 1 실패. 출력에는 연결 정보가 나오지 않는다.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { MigrationError, runMigrations } from './migrate.ts';

function loadDotEnv(file = '.env'): void {
  if (!existsSync(file)) return;
  try {
    const values = parseEnv(readFileSync(file, 'utf8'));
    for (const [key, value] of Object.entries(values)) {
      if (process.env[key] === undefined && typeof value === 'string') process.env[key] = value;
    }
  } catch {
    console.error('[db:migrate] .env 를 읽지 못해 건너뜁니다.');
  }
}

function parseArgs(argv: string[]): { dir?: string } {
  const out: { dir?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir') out.dir = argv[++i];
    else if (arg.startsWith('--dir=')) out.dir = arg.slice('--dir='.length);
    else if (arg === '--help' || arg === '-h') {
      console.log('사용법: wiax-db-migrate [--dir drizzle]   (DATABASE_URL 필요)');
      process.exit(0);
    } else {
      console.error(`[db:migrate] 알 수 없는 인자: ${JSON.stringify(arg)}`);
      process.exit(1);
    }
  }
  if (out.dir !== undefined && !out.dir) {
    console.error('[db:migrate] --dir 값이 비었습니다.');
    process.exit(1);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
loadDotEnv();
try {
  await runMigrations({ migrationsFolder: args.dir, log: (line) => console.log(`[db:migrate] ${line}`) });
} catch (error) {
  const message = error instanceof MigrationError ? error.message : '마이그레이션에 실패했습니다.';
  console.error(`[db:migrate] ${message}`);
  process.exit(1);
}
