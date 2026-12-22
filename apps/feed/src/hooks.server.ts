import type { Handle } from '@sveltejs/kit/hooks';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/**
 * HTML·JSON 응답 압축. adapter-node 는 정적 파일만 미리 압축하고 SSR 응답은 압축하지 않는다.
 * (앞단에 nginx 등 압축하는 프록시가 있으면 이 훅은 없어도 된다)
 */
const COMPRESSIBLE = /^(text\/html|application\/json)/;

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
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
