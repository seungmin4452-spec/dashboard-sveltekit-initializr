import { describe, expect, it } from 'vitest';
import { createClientLogger } from '../src/client.ts';

type Listener = (ev: Event) => void;

function fakeTarget() {
  const listeners = new Map<string, Listener>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
  } as unknown as Pick<Window, 'addEventListener'> & { listeners: Map<string, Listener> };
}

function setup(opts: { maxPerMinute?: number } = {}) {
  const sent: { endpoint: string; body: Record<string, unknown> }[] = [];
  let t = 0;
  const target = fakeTarget();
  const client = createClientLogger({
    endpoint: '/kpi/api/client-errors',
    send: (endpoint, body) => sent.push({ endpoint, body: JSON.parse(body) }),
    now: () => t,
    target,
    ...opts,
  });
  return { client, sent, target, advance: (ms: number) => (t += ms) };
}

const navEvent = { url: new URL('http://app.test/kpi/report?token=abc'), route: { id: '/report' }, params: {} };

describe('createClientLogger', () => {
  it('handleError: 처리되지 않은 예외를 수집 라우트로 보낸다(쿼리 제외)', async () => {
    const { client, sent } = setup();
    const r = await client.handleError({ kind: 'unknown', error: new TypeError('boom'), event: navEvent } as never);
    expect(r).toBeUndefined();
    expect(sent).toEqual([
      { endpoint: '/kpi/api/client-errors', body: { kind: 'error', message: 'TypeError: boom', page: '/kpi/report', route: '/report' } },
    ]);
  });

  it('앱 오류는 status 와 함께, framework(404 등)는 보내지 않는다', async () => {
    const { client, sent } = setup();
    await client.handleError({ kind: 'framework', error: { status: 404, message: 'Not Found' }, event: navEvent } as never);
    await client.handleError({ kind: 'app', error: { status: 503, message: '데이터 없음' }, event: navEvent } as never);
    expect(sent.map((s) => s.body)).toEqual([{ kind: 'app', message: '데이터 없음', status: 503, page: '/kpi/report', route: '/report' }]);
  });

  it('같은 오류는 60초에 한 번, 분당 최대 개수', () => {
    const { client, sent, advance } = setup({ maxPerMinute: 3 });
    client.report({ kind: 'error', message: 'same', page: '/' });
    client.report({ kind: 'error', message: 'same', page: '/' });
    expect(sent).toHaveLength(1);
    for (let i = 0; i < 5; i++) client.report({ kind: 'error', message: `m${i}`, page: '/' });
    expect(sent).toHaveLength(3);
    advance(60_000);
    client.report({ kind: 'error', message: 'same', page: '/' });
    expect(sent).toHaveLength(4);
  });

  it('window error · unhandledrejection 을 잡는다', () => {
    const { sent, target } = setup();
    target.listeners.get('error')?.({ target, message: 'Uncaught X', filename: 'http://app.test/kpi/_app/a.js?x=1', lineno: 3 } as unknown as Event);
    target.listeners.get('unhandledrejection')?.({ reason: new Error('nope') } as unknown as Event);
    target.listeners.get('error')?.({ target: { src: 'http://app.test/kpi/img.png?sig=1' } } as unknown as Event);
    expect(sent.map((s) => s.body)).toEqual([
      { kind: 'error', message: 'Uncaught X', source: 'http://app.test/kpi/_app/a.js', line: 3 },
      { kind: 'rejection', message: 'Error: nope' },
      { kind: 'resource', message: 'resource load failed', source: 'http://app.test/kpi/img.png' },
    ]);
  });

  it('보내기가 실패해도 던지지 않는다', () => {
    const client = createClientLogger({
      endpoint: '/x',
      captureWindowErrors: false,
      send: () => {
        throw new Error('offline');
      },
    });
    expect(() => client.report({ kind: 'error', message: 'x' })).not.toThrow();
  });
});
