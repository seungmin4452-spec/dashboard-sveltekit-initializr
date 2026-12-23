import { sequence, type Handle, type HandleServerError, type ServerInit } from '@sveltejs/kit/hooks';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { firstResult, inOrder, ordered } from '#lib/extensions.ts';

/**
 * HTML·JSON 응답 압축. adapter-node 는 정적 파일만 미리 압축하고 SSR 응답은 압축하지 않는다.
 * (앞단에 nginx 등 압축하는 프록시가 있으면 이 훅은 없어도 된다)
 */
const COMPRESSIBLE = /^(text\/html|application\/json)/;

/**
 * 모든 응답에 붙이는 보안 헤더. 이미 같은 헤더가 있으면(기능 hooks·라우트가 정한 값) 덮지 않는다.
 * 부서 앱들은 같은 도메인에 경로로만 나뉘므로 다른 앱 화면에 끼워 넣기(클릭재킹)·형식 추측을 막는다.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
};

function secure(response: Response): Response {
  const missing = Object.entries(SECURITY_HEADERS).filter(([name]) => !response.headers.has(name));
  if (!missing.length) return response;
  try {
    for (const [name, value] of missing) response.headers.set(name, value);
    return response;
  } catch {
    // fetch 로 받은 응답처럼 헤더를 바꿀 수 없는 경우 새 응답으로 감싼다
    const headers = new Headers(response.headers);
    for (const [name, value] of missing) headers.set(name, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}

const compress: Handle = async ({ event, resolve }) => {
  const response = secure(await resolve(event));
  const type = response.headers.get('content-type') ?? '';
  const accept = event.request.headers.get('accept-encoding') ?? '';
  const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (!encoding || !response.body || !COMPRESSIBLE.test(type) || response.headers.has('content-encoding')) return response;

  const raw = Buffer.from(await response.arrayBuffer());
  const headers = new Headers(response.headers);
  headers.append('vary', 'accept-encoding');
  if (raw.length < 1024) return new Response(raw, { status: response.status, statusText: response.statusText, headers });

  const body = encoding === 'br' ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : gzipSync(raw);
  headers.set('content-encoding', encoding);
  headers.delete('content-length');
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
};

/**
 * 기능 hooks: src/lib/server/hooks/*.ts (시험 파일 제외)를 파일 이름 순으로 합친다.
 * handle 은 압축 안쪽에서 차례로, handleError 는 모두 호출해 처음 돌려준 값을, init 은 차례로 await.
 */
interface ServerHooks {
  handle?: Handle;
  handleError?: HandleServerError;
  init?: ServerInit;
}
const modules = ordered(
  import.meta.glob<ServerHooks>(['./lib/server/hooks/*.ts', '!./lib/server/hooks/*.test.ts'], { eager: true }),
);
const handles = modules.flatMap((m) => (m.handle ? [m.handle] : []));

export const handle: Handle = handles.length ? sequence(compress, ...handles) : compress;
export const handleError = firstResult(modules.map((m) => m.handleError));
export const init: ServerInit | undefined = inOrder(modules.map((m) => m.init));
