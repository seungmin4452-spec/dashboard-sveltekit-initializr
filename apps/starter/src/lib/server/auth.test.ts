import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { authMode, createAuthHandle } from './auth.ts';

const event = {} as RequestEvent;
const ok = async () => new Response('page');

describe('auth seam', () => {
  it('STARTER_AUTH=google 일 때만 켠다', () => {
    expect(authMode({})).toBe('off');
    expect(authMode({ STARTER_AUTH: 'off' })).toBe('off');
    expect(authMode({ STARTER_AUTH: 'on' })).toBe('off');
    expect(authMode({ STARTER_AUTH: 'google' })).toBe('google');
  });

  it('꺼져 있으면 그대로 통과, 켜면 아직 연결 전이라 503', async () => {
    expect(await (await createAuthHandle('off')({ event, resolve: ok })).text()).toBe('page');
    const res = await createAuthHandle('google')({ event, resolve: ok });
    expect(res.status).toBe(503);
  });
});
