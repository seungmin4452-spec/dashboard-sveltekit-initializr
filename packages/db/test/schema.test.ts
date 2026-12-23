import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { recordAudit, type AuditWriter } from '../src/audit.ts';
import * as schema from '../src/schema.ts';

describe('공용 스키마', () => {
  it('스키마 5개를 내보낸다', () => {
    expect(schema.SCHEMA_NAMES).toEqual(['staging', 'mart', 'app', 'auth', 'audit']);
    expect([schema.stagingSchema, schema.martSchema, schema.appSchema, schema.authSchema, schema.auditSchema].map((s) => s.schemaName)).toEqual([
      ...schema.SCHEMA_NAMES,
    ]);
  });

  it('auth.users: email unique·소문자 check, role 기본 user·check', () => {
    const t = getTableConfig(schema.users);
    expect(t.schema).toBe('auth');
    expect(t.name).toBe('users');
    expect(t.columns.map((c) => c.name)).toEqual(['id', 'email', 'name', 'google_sub', 'role', 'created_at', 'last_login_at']);
    const email = t.columns.find((c) => c.name === 'email')!;
    expect(email.isUnique && email.notNull).toBe(true);
    expect(t.columns.find((c) => c.name === 'role')!.default).toBe('user');
    expect(t.checks.map((c) => c.name).sort()).toEqual(['users_email_lower_check', 'users_role_check']);
    expect(schema.ROLES).toEqual(['user', 'admin']);
  });

  it('auth.sessions: id(토큰 해시) PK, user_id → users 삭제 시 함께 삭제', () => {
    const t = getTableConfig(schema.sessions);
    expect(t.schema).toBe('auth');
    expect(t.columns.map((c) => c.name)).toEqual(['id', 'user_id', 'expires_at', 'created_at', 'last_seen_at']);
    expect(t.foreignKeys).toHaveLength(1);
    expect(t.foreignKeys[0]!.onDelete).toBe('cascade');
    expect(t.indexes.map((i) => i.config.name).sort()).toEqual(['sessions_expires_at_idx', 'sessions_user_id_idx']);
  });

  it('audit.events: 누가·언제·무엇을·전후 값, 외래 키 없음', () => {
    const t = getTableConfig(schema.auditEvents);
    expect(t.schema).toBe('audit');
    expect(t.name).toBe('events');
    expect(t.columns.map((c) => c.name)).toEqual(['id', 'at', 'actor_id', 'action', 'entity', 'entity_id', 'before', 'after']);
    expect(t.foreignKeys).toHaveLength(0);
  });
});

describe('recordAudit', () => {
  function writer() {
    const calls: { table: unknown; value: Record<string, unknown> }[] = [];
    const w: AuditWriter = {
      insert: (table) => ({
        values: async (value) => {
          calls.push({ table, value: value as Record<string, unknown> });
        },
      }),
    };
    return { w, calls };
  }

  it('audit.events 에 한 줄, Date 는 ISO 문자열, 없는 값은 null', async () => {
    const { w, calls } = writer();
    await recordAudit(w, {
      actorId: 'u-1',
      action: 'update',
      entity: 'app.kpi_targets',
      entityId: 202601,
      before: { target: 1, at: new Date('2026-01-01T00:00:00Z') },
      after: { target: 2, big: 10n },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.table).toBe(schema.auditEvents);
    expect(calls[0]!.value).toEqual({
      actorId: 'u-1',
      action: 'update',
      entity: 'app.kpi_targets',
      entityId: '202601',
      before: { target: 1, at: '2026-01-01T00:00:00.000Z' },
      after: { target: 2, big: '10' },
    });
    await recordAudit(w, { actorId: null, action: 'create', entity: 'app.x' });
    expect(calls[1]!.value).toMatchObject({ actorId: null, entityId: null, before: null, after: null });
  });

  it('action·entity 가 비면 거부, 긴 값은 200자로', async () => {
    const { w, calls } = writer();
    await expect(recordAudit(w, { actorId: 'u', action: ' ', entity: 'x' })).rejects.toThrow(TypeError);
    await recordAudit(w, { actorId: 'u', action: 'a'.repeat(500), entity: 'x' });
    expect((calls[0]!.value.action as string).length).toBe(200);
  });
});
