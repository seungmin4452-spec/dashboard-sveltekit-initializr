/**
 * 시험용 가짜 pg 연결: 쿼리 문자열을 기록하고, COPY 스트림이 받은 내용을 모은다.
 * 실제 Postgres 동작(COPY·교체·잠금·롤백)은 postgres.test.ts 가 Docker 로 확인한다.
 */
import { Writable } from 'node:stream';
import { key, num } from '@wiax/dashboard-core/contract';
import { z } from 'zod';
import type { BatchClient } from '../src/pipeline.ts';

/** 템플릿 예시와 같은 계약 (src/lib/contracts.ts 의 sample) */
export const sample = z.object({ month: key, target: num, actual: num });

/** 시험 데이터 (코드 안 배열) */
export const goodRows = [
  { month: '2026-01', target: 100, actual: 90 },
  { month: '2026-02', target: '120', actual: 130.5 },
  { month: '2026-03', target: 110, actual: 99 },
];

export interface FakeOptions {
  locked?: boolean;
  failOn?: RegExp;
  failError?: unknown;
}

export class FakeClient implements BatchClient {
  queries: string[] = [];
  copied = '';
  released: (boolean | Error | undefined)[] = [];
  constructor(private readonly options: FakeOptions = {}) {}

  query = (text: unknown, values?: unknown[]): unknown => {
    if (typeof text !== 'string') {
      // pg-copy-streams 의 CopyStreamQuery 대신 내용을 모으는 Writable
      const self = this;
      this.queries.push('COPY');
      return new Writable({
        write(chunk, _enc, cb) {
          self.copied += chunk.toString();
          cb();
        },
      });
    }
    this.queries.push(text);
    if (this.options.failOn?.test(text)) return Promise.reject(this.options.failError ?? new Error('fake failure'));
    if (text.includes('pg_try_advisory_lock')) return Promise.resolve({ rows: [{ locked: this.options.locked !== true }], values });
    if (text.startsWith('INSERT INTO')) return Promise.resolve({ rows: [], rowCount: this.copied.split('\n').filter(Boolean).length });
    return Promise.resolve({ rows: [], rowCount: 0 });
  };

  release(destroy?: boolean | Error) {
    this.released.push(destroy);
  }
}

export function collectLog() {
  const lines: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  return {
    lines,
    log: (level: string, event: string, fields: Record<string, unknown>) => lines.push({ level, event, fields }),
    text: () => JSON.stringify(lines),
  };
}
