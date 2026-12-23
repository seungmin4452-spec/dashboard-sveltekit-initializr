/**
 * @wiax/dashboard-auth/postgres — Postgres 저장소 (Drizzle).
 *
 *   import { postgresStore } from '@wiax/dashboard-auth/postgres';
 *   import { users, sessions } from '@wiax/dashboard-db/schema';
 *   const store = postgresStore({ db: () => database.db, users, sessions });
 *
 * 테이블은 주입받는다(이 패키지는 @wiax/dashboard-db 에 의존하지 않는다). 모양은 dashboard-db 의
 * auth.users(id uuid, email 소문자, name, google_sub, role, created_at, last_login_at)·
 * auth.sessions(id = 토큰 sha256 hex, user_id, expires_at, created_at, last_seen_at) 와 같아야 한다.
 */
import { and, asc, eq, lte, ne } from 'drizzle-orm';
import type { AnyPgColumn, PgDatabase, PgTable } from 'drizzle-orm/pg-core';
import type { AuthStore, RoleChange } from './store.ts';
import { isRole, type AuthUser, type Role, type SessionRecord } from './types.ts';

export type UsersTable = PgTable & {
  id: AnyPgColumn;
  email: AnyPgColumn;
  name: AnyPgColumn;
  googleSub: AnyPgColumn;
  role: AnyPgColumn;
  createdAt: AnyPgColumn;
  lastLoginAt: AnyPgColumn;
};

export type SessionsTable = PgTable & {
  id: AnyPgColumn;
  userId: AnyPgColumn;
  expiresAt: AnyPgColumn;
  createdAt: AnyPgColumn;
  lastSeenAt: AnyPgColumn;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPgDatabase = PgDatabase<any, any, any>;
export type PgTx = Parameters<Parameters<AnyPgDatabase['transaction']>[0]>[0];

export interface PostgresStoreOptions {
  /** Drizzle db. 앱 시작 때 DATABASE_URL 이 없어도 되게 함수로 넘길 수 있다(처음 쓸 때 부른다) */
  db: AnyPgDatabase | (() => AnyPgDatabase);
  users: UsersTable;
  sessions: SessionsTable;
}

interface UserRow {
  id: unknown;
  email: unknown;
  name: unknown;
  googleSub: unknown;
  role: unknown;
  createdAt: unknown;
  lastLoginAt: unknown;
}

const toDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

function toUser(row: UserRow): AuthUser {
  return {
    id: String(row.id),
    email: String(row.email),
    name: row.name == null ? null : String(row.name),
    role: isRole(row.role) ? row.role : 'user',
    createdAt: toDate(row.createdAt),
    lastLoginAt: row.lastLoginAt == null ? null : toDate(row.lastLoginAt),
  };
}

export function postgresStore(options: PostgresStoreOptions): AuthStore<PgTx> {
  const db = (): AnyPgDatabase => (typeof options.db === 'function' ? options.db() : options.db);
  const u = options.users;
  const s = options.sessions;
  const userCols = {
    id: u.id,
    email: u.email,
    name: u.name,
    googleSub: u.googleSub,
    role: u.role,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };

  async function selectUser(tx: AnyPgDatabase | PgTx, where: ReturnType<typeof eq>, lock = false): Promise<UserRow | undefined> {
    const q = tx.select(userCols).from(u).where(where).limit(1);
    const rows = (lock ? await q.for('update') : await q) as UserRow[];
    return rows[0];
  }

  return {
    async upsertUser({ profile, grantAdmin, now }) {
      return db().transaction(async (tx) => {
        let row = await selectUser(tx, eq(u.googleSub, profile.sub), true);
        let created = false;
        let replacedAccount = false;
        let grantedAdmin = false;
        let role: Role;
        if (!row) {
          const byEmail = await selectUser(tx, eq(u.email, profile.email), true);
          if (byEmail) {
            row = byEmail;
            if (byEmail.googleSub != null && byEmail.googleSub !== profile.sub) {
              // 같은 이메일을 새 Google 계정이 씀(계정 삭제 후 재발급 등): 행을 넘겨받되 역할·세션은 초기화
              replacedAccount = true;
              await tx.delete(s).where(eq(s.userId, byEmail.id as string));
            }
          }
        } else if (row.email !== profile.email) {
          const other = await selectUser(tx, and(eq(u.email, profile.email), ne(u.id, row.id as string))!);
          if (other) throw new Error('같은 이메일의 다른 사용자가 있습니다.');
        }
        if (!row) {
          role = grantAdmin ? 'admin' : 'user';
          const inserted = (await tx
            .insert(u)
            .values({ email: profile.email, name: profile.name, googleSub: profile.sub, role, lastLoginAt: now } as never)
            .returning(userCols)) as UserRow[];
          created = true;
          grantedAdmin = role === 'admin';
          return { user: toUser(inserted[0]!), created, replacedAccount, grantedAdmin };
        }
        const current: Role = replacedAccount ? 'user' : isRole(row.role) ? row.role : 'user';
        role = grantAdmin ? 'admin' : current;
        grantedAdmin = role === 'admin' && (replacedAccount || row.role !== 'admin');
        const updated = (await tx
          .update(u)
          .set({ email: profile.email, name: profile.name, googleSub: profile.sub, role, lastLoginAt: now } as never)
          .where(eq(u.id, row.id as string))
          .returning(userCols)) as UserRow[];
        return { user: toUser(updated[0]!), created, replacedAccount, grantedAdmin };
      });
    },

    async getUser(id) {
      if (!isUuid(id)) return null;
      const row = await selectUser(db(), eq(u.id, id));
      return row ? toUser(row) : null;
    },

    async listUsers() {
      const rows = (await db().select(userCols).from(u).orderBy(asc(u.email))) as UserRow[];
      return rows.map(toUser);
    },

    async setRole(userId, role, inTransaction) {
      if (!isUuid(userId)) return null;
      return db().transaction(async (tx) => {
        const row = await selectUser(tx, eq(u.id, userId), true);
        if (!row) return null;
        const updated = (await tx.update(u).set({ role } as never).where(eq(u.id, userId)).returning(userCols)) as UserRow[];
        const change: RoleChange = { before: toUser(row), after: toUser(updated[0]!) };
        await inTransaction?.(tx, change);
        return change;
      });
    },

    async createSession(session: SessionRecord) {
      await db()
        .insert(s)
        .values({
          id: session.id,
          userId: session.userId,
          expiresAt: session.expiresAt,
          createdAt: session.createdAt,
          lastSeenAt: session.lastSeenAt,
        } as never);
    },

    async findSession(id) {
      if (!/^[0-9a-f]{64}$/.test(id)) return null;
      const rows = (await db()
        .select({
          session: { id: s.id, userId: s.userId, expiresAt: s.expiresAt, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt },
          user: userCols,
        })
        .from(s)
        .innerJoin(u, eq(s.userId, u.id))
        .where(eq(s.id, id))
        .limit(1)) as { session: Record<string, unknown>; user: UserRow }[];
      const row = rows[0];
      if (!row) return null;
      return {
        session: {
          id: String(row.session.id),
          userId: String(row.session.userId),
          expiresAt: toDate(row.session.expiresAt),
          createdAt: toDate(row.session.createdAt),
          lastSeenAt: toDate(row.session.lastSeenAt),
        },
        user: toUser(row.user),
      };
    },

    async touchSession(id, update) {
      await db()
        .update(s)
        .set({ expiresAt: update.expiresAt, lastSeenAt: update.lastSeenAt } as never)
        .where(eq(s.id, id));
    },

    async deleteSession(id) {
      await db().delete(s).where(eq(s.id, id));
    },

    async deleteUserSessions(userId) {
      if (!isUuid(userId)) return;
      await db().delete(s).where(eq(s.userId, userId));
    },

    async deleteExpiredSessions(now) {
      const rows = (await db().delete(s).where(lte(s.expiresAt, now)).returning({ id: s.id })) as unknown[];
      return rows.length;
    },
  };
}

/** auth.users.id 는 uuid: 형식이 아니면 쿼리하지 않는다(DB 형식 오류 방지) */
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
