import type { z } from 'zod';
import { StarterValidationError, type StarterIssue } from './errors.ts';
import { starterMetadataSchema, starterRequestSchema } from './schema.ts';
import type { StarterMetadata, StarterRequest } from './types.ts';

function toIssues(error: z.ZodError): StarterIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((p) => (typeof p === 'number' ? p : String(p))),
    message: issue.message,
  }));
}

/** 메타데이터를 검사한다. 잘못되면 `StarterValidationError`. */
export function validateMetadata(meta: unknown): StarterMetadata {
  const result = starterMetadataSchema.safeParse(meta);
  if (!result.success) {
    throw new StarterValidationError('메타데이터가 올바르지 않습니다.', toIssues(result.error));
  }
  return result.data;
}

export type RequestCheck =
  | { ok: true; request: StarterRequest }
  | { ok: false; issues: StarterIssue[] };

/**
 * 요청을 검사한다(던지지 않음). 모양 검사 뒤 기능 id를 메타데이터와 맞춰 본다.
 * 알 수 없는 기능, 준비 중(`available: false`) 기능은 거부한다.
 */
export function checkRequest(req: unknown, meta: StarterMetadata): RequestCheck {
  const result = starterRequestSchema.safeParse(req);
  const issues: StarterIssue[] = result.success ? [] : toIssues(result.error);

  // 다른 필드에 오류가 있어도 기능 id 검사 결과를 함께 돌려준다(화면이 모든 필드 옆에 한 번에 보여 주도록).
  // 문자열이 아닌 항목은 모양 검사가 이미 잡았으므로 건너뛴다.
  const rawFeatures =
    req !== null && typeof req === 'object' && Array.isArray((req as { features?: unknown }).features)
      ? ((req as { features: unknown[] }).features)
      : [];
  const byId = new Map(meta.features.map((f) => [f.id, f]));
  rawFeatures.forEach((id, i) => {
    if (typeof id !== 'string') return;
    const def = byId.get(id);
    if (!def) {
      issues.push({ path: ['features', i], message: `알 수 없는 기능입니다: ${id}` });
    } else if (!def.available) {
      issues.push({ path: ['features', i], message: `준비 중인 기능입니다: ${id} (${def.name})` });
    }
  });
  if (!result.success || issues.length > 0) return { ok: false, issues };
  return { ok: true, request: result.data };
}

/** 요청을 검사하고 통과한 값을 돌려준다. 실패하면 `StarterValidationError`. */
export function validateRequest(req: unknown, meta: StarterMetadata): StarterRequest {
  const result = checkRequest(req, meta);
  if (!result.ok) throw new StarterValidationError('요청이 올바르지 않습니다.', result.issues);
  return result.request;
}
