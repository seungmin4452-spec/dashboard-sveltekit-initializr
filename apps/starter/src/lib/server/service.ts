import {
  StarterGenerateError,
  StarterValidationError,
  defaultFeatures,
  generateFiles,
  resolveFeatures,
  type GeneratedFile,
  type StarterIssue,
  type StarterMetadata,
  type TemplateSet,
} from '@wiax/starter-core/pure';
import { readQuery, toRequest, type StarterRequestValues } from '../query.ts';
import { buildZip, topFolder } from './zip.ts';

/**
 * 스타터 API 본체. 라우트는 이 함수들을 부르기만 한다(시험하기 쉽게 의존성을 주입).
 * 생성 규칙(검증·해석·병합·금지 검사)은 모두 starter-core가 한다.
 */

export interface ServiceDeps {
  metadata: () => Promise<StarterMetadata>;
  templates: () => TemplateSet;
  now?: () => Date;
  /** 생성 기록 한 줄(stdout). 기본 console.log */
  log?: (line: string) => void;
  /** 서버 오류 기록. 기본 console.error */
  logError?: (message: string, detail?: unknown) => void;
}

export interface ErrorBody {
  error: string;
  issues?: StarterIssue[];
}

export interface PreviewBody {
  files: { path: string; size: number }[];
  features: string[];
  notices: string[];
}

export interface FileBody {
  path: string;
  size: number;
  binary: boolean;
  content: string | null;
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; status: number; body: ErrorBody };

const encoder = new TextEncoder();

export function byteSize(content: string | Uint8Array): number {
  return typeof content === 'string' ? encoder.encode(content).length : content.length;
}

/** 생성 기록 한 줄. 이름·IP·사용자 정보·User-Agent는 넣지 않는다. */
export function generateLogLine(now: Date, slug: string, features: readonly string[]): string {
  return JSON.stringify({ ts: now.toISOString(), event: 'starter.generate', slug, features: [...features] });
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function errorResponse(outcome: { status: number; body: ErrorBody }): Response {
  return jsonResponse(outcome.body, outcome.status);
}

export function createService(deps: ServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((line: string) => console.log(line));
  const logError = deps.logError ?? ((message: string, detail?: unknown) => console.error(message, detail ?? ''));

  /** 생성 실패를 응답 본문으로. StarterGenerateError는 summary만(경로·details는 서버 로그에만). */
  function failure(e: unknown): { ok: false; status: number; body: ErrorBody } {
    if (e instanceof StarterValidationError) {
      return { ok: false, status: 400, body: { error: '요청이 올바르지 않습니다.', issues: e.issues } };
    }
    if (e instanceof StarterGenerateError) {
      logError(`[starter] 생성 실패 (${e.code}): ${e.summary}`, e.details);
      return { ok: false, status: 500, body: { error: e.summary } };
    }
    logError('[starter] 알 수 없는 오류', e);
    return { ok: false, status: 500, body: { error: '프로젝트를 만들지 못했습니다.' } };
  }

  /** 쿼리 → 요청. 값이 너무 길면 검증 전에 400. */
  async function requestFrom(
    params: URLSearchParams,
    extraKeys: readonly string[] = [],
  ): Promise<{ ok: true; meta: StarterMetadata; request: StarterRequestValues } | { ok: false; status: number; body: ErrorBody }> {
    const read = readQuery(params, extraKeys);
    if (!read.ok) return { ok: false, status: 400, body: { error: '요청 값이 너무 깁니다.', issues: read.issues } };
    const meta = await deps.metadata();
    return { ok: true, meta, request: toRequest(read.query, defaultFeatures(meta)) };
  }

  function generateFor(
    request: StarterRequestValues,
    meta: StarterMetadata,
  ): Outcome<{ files: GeneratedFile[]; features: string[]; notices: string[] }> {
    try {
      const files = generateFiles(request, meta, deps.templates(), now());
      // generateFiles가 검증을 통과한 요청이므로 resolveFeatures는 같은 결과를 낸다(알림 문구용).
      const { features, notices } = resolveFeatures(request, meta);
      return { ok: true, value: { files, features, notices } };
    } catch (e) {
      return failure(e);
    }
  }

  /** 화면 첫 렌더링용: 이미 만든 요청으로 미리보기 본문. */
  async function previewOf(request: StarterRequestValues, meta?: StarterMetadata): Promise<Outcome<PreviewBody>> {
    const m = meta ?? (await deps.metadata());
    const out = generateFor(request, m);
    if (!out.ok) return out;
    return {
      ok: true,
      value: {
        files: out.value.files.map((f) => ({ path: f.path, size: byteSize(f.content) })),
        features: out.value.features,
        notices: out.value.notices,
      },
    };
  }

  return {
    async metadata(): Promise<Response> {
      try {
        return jsonResponse(await deps.metadata());
      } catch (e) {
        return errorResponse(failure(e));
      }
    },

    previewOf,

    /** GET /api/preview — 파일 목록, 또는 `file=`이면 그 파일 내용 */
    async preview(url: URL): Promise<Response> {
      try {
        const req = await requestFrom(url.searchParams, ['file']);
        if (!req.ok) return errorResponse(req);
        const filePath = url.searchParams.get('file');
        if (filePath === null) {
          const out = await previewOf(req.request, req.meta);
          return out.ok ? jsonResponse(out.value) : errorResponse(out);
        }
        const out = generateFor(req.request, req.meta);
        if (!out.ok) return errorResponse(out);
        const file = out.value.files.find((f) => f.path === filePath);
        if (!file) return jsonResponse({ error: '생성 결과에 없는 파일입니다.' } satisfies ErrorBody, 404);
        const binary = typeof file.content !== 'string';
        const body: FileBody = {
          path: file.path,
          size: byteSize(file.content),
          binary,
          content: typeof file.content === 'string' ? file.content : null,
        };
        return jsonResponse(body);
      } catch (e) {
        return errorResponse(failure(e));
      }
    },

    /** GET /api/starter.zip */
    async zip(url: URL): Promise<Response> {
      try {
        const req = await requestFrom(url.searchParams);
        if (!req.ok) return errorResponse(req);
        const out = generateFor(req.request, req.meta);
        if (!out.ok) return errorResponse(out);
        const bytes = buildZip(out.value.files, req.request.slug);
        log(generateLogLine(now(), req.request.slug, out.value.features));
        return new Response(bytes as Uint8Array<ArrayBuffer>, {
          status: 200,
          headers: {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="${topFolder(req.request.slug)}.zip"`,
            'content-length': String(bytes.length),
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch (e) {
        return errorResponse(failure(e));
      }
    },
  };
}

export type StarterService = ReturnType<typeof createService>;
