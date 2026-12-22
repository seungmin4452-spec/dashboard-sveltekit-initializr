/**
 * @wiax/dashboard-core (서버 전용: node:fs 를 쓴다. 화면 코드는 /contract · /client 만 가져온다)
 *
 * 부서 대시보드가 공통으로 쓰는 서버 쪽 뼈대.
 * - Source: 원천 어댑터 (가상 데이터, JSON 스냅샷 …). 모두 같은 모양으로 행을 돌려준다.
 * - defineDashboard: 데이터셋 ID → 원천 + 계약(Zod 스키마) 선언. 응답은 항상 계약으로 검증한다.
 * - DatasetResponse: 모든 부서가 같은 응답 형태 `{ meta, rows }` 를 쓴다 (나중에 통합 포털이 그대로 호출).
 */
import { readFile, stat } from 'node:fs/promises';
import { z } from 'zod';
import type { DatasetResponse } from './contract.ts';

export * from './contract.ts';

export type Tables = Record<string, unknown[]>;

export interface SourceResult {
  rows: unknown[];
  /** 원천 설명 (예: "fixture", "bigquery: project.dataset") */
  origin: string;
  /** 원천 데이터가 만들어진 시각 (ISO 8601) */
  updated: string;
}

export interface Source {
  kind: string;
  read(table: string): Promise<SourceResult>;
}

/**
 * 원천·계약 오류. status 는 데이터셋 API 의 HTTP 상태 코드로 쓴다.
 * message 는 API 응답에 그대로 나가므로 서버 경로·파일 내용·원천 값을 넣지 않는다.
 * 경로와 원래 오류처럼 서버 로그에만 남길 정보는 cause 에 담는다.
 */
export class DatasetError extends Error {
  constructor(
    public status: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'DatasetError';
  }
}

/** 가상 데이터 원천. 개발 기본값: 키나 권한 없이 누구나 화면을 띄울 수 있다. */
export function fixture(generate: () => Tables, origin = 'fixture'): Source {
  let tables: Tables | undefined;
  let updated = '';
  return {
    kind: 'fixture',
    async read(table) {
      tables ??= generate();
      updated ||= new Date().toISOString();
      const rows = tables[table];
      if (!rows) throw new DatasetError(500, `${origin}: '${table}' 테이블이 없습니다.`);
      return { rows, origin, updated };
    },
  };
}

/**
 * JSON 스냅샷 원천. 배치가 남긴 `{ <테이블>: rows[], source?, updated? }` 파일을 읽는다.
 * (예: 기존 app/bq_sync.py 가 만드는 data/output/bigquery.json)
 * 파일이 바뀌면 다시 읽고, 그렇지 않으면 메모리에 둔다.
 */
export function jsonSnapshot(path: string): Source {
  let cached: { mtime: number; data: Record<string, unknown> } | undefined;
  return {
    kind: 'snapshot',
    async read(table) {
      // 응답 메시지에는 경로·파일 내용을 넣지 않는다. 경로와 원래 오류는 cause(서버 로그용)에만.
      let mtime: number;
      try {
        mtime = (await stat(path)).mtimeMs;
      } catch (error) {
        throw new DatasetError(503, '스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.', { cause: { path, error } });
      }
      if (cached?.mtime !== mtime) {
        let raw: string;
        try {
          raw = await readFile(path, 'utf8');
        } catch (error) {
          throw new DatasetError(503, '스냅샷 파일을 읽지 못했습니다.', { cause: { path, error } });
        }
        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch (error) {
          throw new DatasetError(502, '스냅샷 파일 형식이 올바르지 않습니다. 배치를 다시 실행하세요.', { cause: { path, error } });
        }
        if (typeof data !== 'object' || data === null || Array.isArray(data)) {
          throw new DatasetError(502, '스냅샷 파일 형식이 올바르지 않습니다. 배치를 다시 실행하세요.', { cause: { path } });
        }
        cached = { mtime, data: data as Record<string, unknown> };
      }
      const rows = cached.data[table];
      if (!Array.isArray(rows)) throw new DatasetError(502, `스냅샷에 '${table}' 테이블이 없습니다.`);
      return {
        rows,
        origin: typeof cached.data.source === 'string' ? cached.data.source : 'snapshot',
        updated: typeof cached.data.updated === 'string' ? cached.data.updated : new Date(mtime).toISOString(),
      };
    },
  };
}

export interface DatasetDef<S extends z.ZodType = z.ZodType> {
  source: Source;
  /** 원천의 테이블 이름. 생략하면 데이터셋 ID 와 같다. */
  table?: string;
  /** 데이터 계약: 한 행의 모양. 원천 값은 이 스키마로 검증·정규화된 뒤 나간다. */
  schema: S;
  description?: string;
  /** 서버 메모리 캐시 (초). 0 이면 캐시하지 않는다. */
  cacheSeconds?: number;
}

export interface DashboardConfig {
  /** 부서 대시보드 이름 */
  name: string;
  datasets: Record<string, DatasetDef>;
}

export interface Dashboard {
  config: DashboardConfig;
  ids: string[];
  /** 데이터셋 하나를 계약대로 검증해 돌려준다. 실패하면 DatasetError. */
  dataset(id: string): Promise<DatasetResponse>;
  /** 데이터셋 목록 (API 안내용) */
  catalog(): { id: string; description: string; source: string }[];
  /**
   * 서버 메모리 캐시를 비운다. id 를 주면 그 데이터셋만, 생략하면 전체.
   * 다음 dataset() 호출은 원천을 다시 읽는다. 알 수 없는 id 는 아무 일도 하지 않는다.
   * (예: 배치가 스냅샷을 새로 쓴 직후, 관리자 "새로고침" 버튼)
   */
  invalidate(id?: string): void;
}

export function defineDashboard(config: DashboardConfig): Dashboard {
  const cache = new Map<string, { expires: number; value: DatasetResponse }>();
  return {
    config,
    ids: Object.keys(config.datasets),
    catalog: () =>
      Object.entries(config.datasets).map(([id, def]) => ({
        id,
        description: def.description ?? '',
        source: def.source.kind,
      })),
    invalidate(id) {
      if (id === undefined) cache.clear();
      else cache.delete(id);
    },
    async dataset(id) {
      const def = Object.hasOwn(config.datasets, id) ? config.datasets[id] : undefined;
      if (!def) throw new DatasetError(404, `알 수 없는 데이터셋입니다: ${id}`);
      const hit = cache.get(id);
      if (hit && hit.expires > Date.now()) return hit.value;

      const { rows, origin, updated } = await def.source.read(def.table ?? id);
      const parsed = z.array(def.schema).safeParse(rows);
      if (!parsed.success) {
        const where = parsed.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join(' / ');
        // issue.message 에 원천 값을 넣지 않는다(num 참고). 전체 오류는 cause 에.
        throw new DatasetError(502, `${id}: 데이터 계약 위반 — ${where}`, { cause: parsed.error });
      }
      const value: DatasetResponse = {
        meta: { id, dashboard: config.name, origin, updated, count: parsed.data.length },
        rows: parsed.data,
      };
      if (def.cacheSeconds) cache.set(id, { expires: Date.now() + def.cacheSeconds * 1000, value });
      return value;
    },
  };
}
