/**
 * 시험 도구: 모의 Google(로컬 HTTP 서버: 토큰 엔드포인트 + JWKS, 로컬 RSA 키쌍으로 ID 토큰 서명)과 가짜 SvelteKit 이벤트.
 * 실제 Google 은 부르지 않는다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const CLIENT_SECRET = `test-secret-${randomBytes(8).toString('hex')}`;

interface Grant {
  claims: JWTPayload;
  challenge: string;
  redirectUri: string;
  /** 서명 키를 바꿔 위조 토큰을 만든다 */
  forge?: 'other-key' | 'none-alg';
}

export interface MockGoogle {
  url: string;
  endpoints: { authorization: string; token: string; jwks: string; issuers: string[] };
  /** 사용자가 Google 에서 동의한 것처럼 코드를 발급한다 */
  issueCode(grant: Grant): string;
  /** 토큰 요청 기록(본문 검사용) */
  tokenRequests: URLSearchParams[];
  jwksRequests: number;
  close(): Promise<void>;
}

export async function mockGoogle(): Promise<MockGoogle> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, Grant>();
  const tokenRequests: URLSearchParams[] = [];
  let jwksRequests = 0;
  let base = '';

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/jwks') {
        jwksRequests++;
        return json(200, { keys: [jwk] });
      }
      if (req.url === '/token' && req.method === 'POST') {
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        tokenRequests.push(form);
        if (form.get('client_id') !== CLIENT_ID || form.get('client_secret') !== CLIENT_SECRET) return json(401, { error: 'invalid_client' });
        if (form.get('grant_type') !== 'authorization_code') return json(400, { error: 'unsupported_grant_type' });
        const grant = codes.get(form.get('code') ?? '');
        if (!grant) return json(400, { error: 'invalid_grant' });
        codes.delete(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        if (createHash('sha256').update(verifier).digest('base64url') !== grant.challenge) return json(400, { error: 'invalid_grant' });
        if (form.get('redirect_uri') !== grant.redirectUri) return json(400, { error: 'redirect_uri_mismatch' });
        const now = Math.floor(Date.now() / 1000);
        const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, iat: now, exp: now + 3600, ...grant.claims };
        let idToken: string;
        if (grant.forge === 'none-alg') {
          const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
          idToken = `${enc({ alg: 'none', typ: 'JWT' })}.${enc(claims)}.`;
        } else {
          idToken = await new SignJWT(claims)
            .setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: 'JWT' })
            .sign(grant.forge === 'other-key' ? other.privateKey : privateKey);
        }
        return json(200, { access_token: 'ya29.fake', id_token: idToken, token_type: 'Bearer', expires_in: 3599 });
      }
      json(404, { error: 'not_found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url: base,
    endpoints: { authorization: `${base}/auth`, token: `${base}/token`, jwks: `${base}/jwks`, issuers: ['https://accounts.google.com', 'accounts.google.com'] },
    issueCode(grant) {
      const code = `4/${randomBytes(16).toString('base64url')}`;
      codes.set(code, grant);
      return code;
    },
    tokenRequests,
    get jwksRequests() {
      return jwksRequests;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export interface SetCookie {
  name: string;
  value: string;
  opts: Record<string, unknown>;
}

/** 브라우저처럼 쿠키를 들고 다니는 병. 이벤트마다 cookies 객체를 만든다 */
export class Browser {
  jar = new Map<string, string>();
  sets: SetCookie[] = [];

  event(url: string, init: RequestInit & { locals?: Record<string, unknown>; isRemoteRequest?: boolean } = {}): RequestEvent {
    const u = new URL(url);
    const store = new Map(this.jar);
    const cookies = {
      get: (name: string) => store.get(name),
      getAll: () => [...store].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string, opts: Record<string, unknown> = {}) => {
        this.sets.push({ name, value, opts });
        store.set(name, value);
        this.apply(name, value, opts);
      },
      delete: (name: string, opts: Record<string, unknown> = {}) => {
        this.sets.push({ name, value: '', opts: { ...opts, maxAge: 0 } });
        store.delete(name);
        this.jar.delete(name);
      },
      serialize: (name: string, value: string, opts: Record<string, unknown> = {}) =>
        `${name}=${value}; Path=${String(opts.path ?? '/')}; Max-Age=${String(opts.maxAge ?? '')}${opts.httpOnly ? '; HttpOnly' : ''}`,
      parse: () => {
        throw new Error('not used');
      },
    };
    return {
      url: u,
      request: new Request(u, init),
      cookies,
      locals: init.locals ?? {},
      isRemoteRequest: init.isRemoteRequest ?? false,
    } as unknown as RequestEvent;
  }

  private apply(name: string, value: string, opts: Record<string, unknown>) {
    if (opts.maxAge === 0 || value === '') this.jar.delete(name);
    else this.jar.set(name, value);
  }

  lastSet(name: string): SetCookie | undefined {
    return [...this.sets].reverse().find((s) => s.name === name);
  }
}

/** handle 의 resolve 자리: 200 'ok' */
export const okResolve = async () => new Response('ok', { status: 200 });
