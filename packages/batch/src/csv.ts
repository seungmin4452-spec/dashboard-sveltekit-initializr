/**
 * COPY … FROM STDIN (FORMAT csv) 한 줄 만들기.
 * - null·undefined → 따옴표 없는 빈 칸(= NULL)
 * - 문자열은 언제나 큰따옴표로 감싸고 안의 큰따옴표는 두 번 쓴다(빈 문자열 "" 은 NULL 과 구별된다)
 * - 숫자·bigint·불리언은 그대로, Date 는 ISO 8601, 객체·배열은 JSON 문자열
 */

/** COPY 로 넣을 수 없는 값 (NaN·Infinity, 잘못된 Date, NUL 문자) */
export class CsvValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvValueError';
  }
}

function quote(text: string): string {
  if (text.includes('\u0000')) throw new CsvValueError('문자열에 NUL 문자가 있어 Postgres 에 넣을 수 없습니다.');
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  switch (typeof value) {
    case 'string':
      return quote(value);
    case 'number':
      if (!Number.isFinite(value)) throw new CsvValueError('NaN·Infinity 는 넣을 수 없습니다.');
      return String(value);
    case 'bigint':
      return value.toString();
    case 'boolean':
      return value ? 'true' : 'false';
    default:
      break;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new CsvValueError('잘못된 날짜입니다.');
    return value.toISOString();
  }
  return quote(JSON.stringify(value));
}

/** 값 배열 → CSV 한 줄 (끝 줄바꿈 포함) */
export function csvLine(values: readonly unknown[]): string {
  return `${values.map(csvField).join(',')}\n`;
}
