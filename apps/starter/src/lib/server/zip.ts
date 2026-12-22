import { comparePaths, type GeneratedFile } from '@wiax/starter-core/pure';
import { zipSync, type ZipOptions, type Zippable } from 'fflate';

/** 모든 항목의 시각: 1980-01-01 00:00:00 (zip 형식의 가장 이른 시각). */
export const ZIP_TIME = { year: 1980, month: 1, day: 1, hours: 0, minutes: 0, seconds: 0 } as const;

/** 일반 파일 rw-r--r-- (Unix, 외부 속성 상위 16비트) */
const FILE_MODE = 0o100644;
const OS_UNIX = 3;
const LEVEL = 6;

/**
 * zip의 날짜 필드(DOS 시각)에는 시간대가 없다. fflate는 Date를 로컬 시각 필드로 옮기므로
 * 로컬 시각 1980-01-01 00:00:00으로 만들어 실행 환경 시간대와 상관없이 같은 바이트가 나오게 한다.
 */
function fixedMtime(): Date {
  return new Date(ZIP_TIME.year, ZIP_TIME.month - 1, ZIP_TIME.day, ZIP_TIME.hours, ZIP_TIME.minutes, ZIP_TIME.seconds);
}

export function topFolder(slug: string): string {
  return `${slug}-dashboard`;
}

/**
 * 결정적 zip. 최상위 폴더 `<slug>-dashboard/` 하나, 항목은 `comparePaths` 순서,
 * 시각·권한·압축 수준 고정. 같은 파일 목록이면 같은 바이트가 나온다.
 */
export function buildZip(files: readonly GeneratedFile[], slug: string): Uint8Array {
  const root = topFolder(slug);
  const encoder = new TextEncoder();
  const mtime = fixedMtime();
  const entryOpts: ZipOptions = { level: LEVEL, mtime, attrs: (FILE_MODE << 16) >>> 0, os: OS_UNIX };

  // fflate는 객체 키 순서대로 쓴다. 키가 모두 `<slug>-dashboard/`로 시작해 정수 키 정렬 규칙에 걸리지 않는다.
  const input: Zippable = Object.create(null);
  for (const file of [...files].sort((a, b) => comparePaths(a.path, b.path))) {
    const bytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    input[`${root}/${file.path}`] = [bytes, entryOpts];
  }
  return zipSync(input);
}
