/**
 * @wiax/dashboard-batch/sheets — Google Sheets 원천 어댑터.
 *
 *   import { sheetsSource } from '@wiax/dashboard-batch/sheets';
 *   source: () => sheetsSource({
 *     spreadsheetId: process.env.SHEETS_SAMPLE_SPREADSHEET_ID,
 *     range: process.env.SHEETS_SAMPLE_RANGE,               // 예: 실적!A1:C
 *     columns: { 기준월: 'month', 목표: 'target', 실적: 'actual' },
 *   })
 *
 * - 첫 행은 머리글. columns 로 머리글 → 계약 키를 정한다(없으면 머리글을 그대로 키로).
 * - 값은 서식 없는 값(UNFORMATTED_VALUE: 숫자는 숫자), 날짜는 시트에 보이는 문자열로 받는다.
 * - 완전히 빈 행은 건너뛴다. 값이 없는 칸은 null.
 *
 * 인증: Application Default Credentials(GOOGLE_APPLICATION_CREDENTIALS 서비스 계정 파일), 읽기 전용 범위.
 * 시트를 그 서비스 계정 이메일에 "뷰어"로 공유해야 한다.
 * 라이브러리: `@googleapis/sheets`(Google 공식 Sheets 전용 패키지, 앱 dependencies 에 넣는다 — 선택 peer).
 */
import type { BatchSource, SourceRow } from './job.ts';

export const SHEETS_READONLY_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';

/** Sheets 클라이언트 중 이 어댑터가 쓰는 부분 (시험에서 가짜로 바꿀 수 있게) */
export interface SheetsClientLike {
  spreadsheets: {
    values: {
      get(params: {
        spreadsheetId: string;
        range: string;
        valueRenderOption?: string;
        dateTimeRenderOption?: string;
        majorDimension?: string;
      }): Promise<{ data: { values?: unknown[][] | null } }>;
    };
  };
}

export interface SheetsSourceOptions {
  /** 스프레드시트 ID (주소의 /d/<ID>/ 부분) */
  spreadsheetId: string | undefined;
  /** A1 범위 (예: 실적!A1:C). 첫 행이 머리글이어야 한다 */
  range: string | undefined;
  /** 머리글 → 계약 키. 여기 없는 열은 버린다. 생략하면 머리글 그대로 */
  columns?: Readonly<Record<string, string>>;
  /** 시험용: 클라이언트를 직접 넘긴다 (없으면 @googleapis/sheets 로 만든다) */
  client?: SheetsClientLike;
}

/** 시트 설정 오류 (ID·범위 없음, 머리글 문제). 메시지에 ID 값을 넣지 않는다 */
export class SheetsSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetsSourceError';
  }
}

function blank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

/**
 * values.get 결과(2차원 배열) → 행 객체. 첫 행은 머리글.
 * 머리글이 비었거나 겹치면 SheetsSourceError. columns 에 적은 머리글이 시트에 없어도 SheetsSourceError.
 */
export function rowsFromValues(values: readonly (readonly unknown[])[], columns?: Readonly<Record<string, string>>): SourceRow[] {
  if (values.length === 0) return [];
  const header = (values[0] ?? []).map((h) => (typeof h === 'string' ? h.trim() : String(h ?? '').trim()));
  const seen = new Set<string>();
  header.forEach((h, i) => {
    if (!h && !columns) throw new SheetsSourceError(`머리글 ${i + 1}번째 칸이 비었습니다.`);
    if (h && seen.has(h)) throw new SheetsSourceError(`머리글이 겹칩니다: ${JSON.stringify(h.slice(0, 40))}`);
    if (h) seen.add(h);
  });
  const mapping: [index: number, key: string][] = columns
    ? Object.entries(columns).map(([title, key]) => {
        const index = header.indexOf(title);
        if (index === -1) throw new SheetsSourceError(`시트에 머리글이 없습니다: ${JSON.stringify(title.slice(0, 40))}`);
        return [index, key];
      })
    : header.map((h, i) => [i, h]);
  const rows: SourceRow[] = [];
  for (const raw of values.slice(1)) {
    if (!raw || raw.every(blank)) continue;
    const row: SourceRow = {};
    for (const [index, key] of mapping) {
      const v = raw[index];
      row[key] = blank(v) ? null : typeof v === 'string' ? v.trim() : v;
    }
    rows.push(row);
  }
  return rows;
}

async function defaultClient(): Promise<SheetsClientLike> {
  let mod: typeof import('@googleapis/sheets');
  try {
    mod = await import('@googleapis/sheets');
  } catch {
    throw new Error('@googleapis/sheets 를 불러오지 못했습니다. 앱 dependencies 에 넣었는지 확인하세요.');
  }
  const auth = new mod.auth.GoogleAuth({ scopes: [SHEETS_READONLY_SCOPE] });
  return mod.sheets({ version: 'v4', auth }) as unknown as SheetsClientLike;
}

/** Google Sheets 범위를 원천으로 */
export function sheetsSource(options: SheetsSourceOptions): BatchSource {
  const spreadsheetId = options.spreadsheetId?.trim();
  const range = options.range?.trim();
  return {
    kind: 'sheets',
    async extract() {
      if (!spreadsheetId) throw new SheetsSourceError('스프레드시트 ID가 설정되지 않았습니다.');
      if (!range) throw new SheetsSourceError('시트 범위가 설정되지 않았습니다.');
      const client = options.client ?? (await defaultClient());
      const response = await client.spreadsheets.values.get({
        spreadsheetId,
        range,
        majorDimension: 'ROWS',
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING',
      });
      return rowsFromValues(response.data.values ?? [], options.columns);
    },
  };
}
