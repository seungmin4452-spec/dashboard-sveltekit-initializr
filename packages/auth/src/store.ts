import type { AuthUser, Role, SessionRecord, VerifiedProfile } from './types.ts';

export interface UpsertUserInput {
  profile: VerifiedProfile;
  /** ADMIN_EMAILS 에 있으면 true → role 을 admin 으로. false 여도 기존 admin 을 내리지는 않는다 */
  grantAdmin: boolean;
  now: Date;
}

export interface UpsertUserResult {
  user: AuthUser;
  created: boolean;
  /** 같은 이메일에 다른 Google 계정(sub)이 로그인해 기존 행을 넘겨받음 (역할은 user 로 초기화, 기존 세션 삭제) */
  replacedAccount: boolean;
  /** 이번 로그인으로 admin 이 됨 */
  grantedAdmin: boolean;
}

export interface RoleChange {
  before: AuthUser;
  after: AuthUser;
}

/**
 * 사용자·세션 저장소. Postgres(`@wiax/dashboard-auth/postgres`)와 메모리(`memoryStore`) 두 가지.
 * Tx: setRole 이 콜백에 넘기는 트랜잭션 객체 (Postgres: Drizzle tx, 메모리: undefined).
 */
export interface AuthStore<Tx = unknown> {
  upsertUser(input: UpsertUserInput): Promise<UpsertUserResult>;
  getUser(id: string): Promise<AuthUser | null>;
  listUsers(): Promise<AuthUser[]>;
  /**
   * 역할 변경. 같은 트랜잭션 안에서 inTransaction(tx, 변경)을 부른다(감사 기록용).
   * 콜백이 던지면 역할 변경도 되돌린다. 사용자가 없으면 null.
   */
  setRole(userId: string, role: Role, inTransaction?: (tx: Tx, change: RoleChange) => Promise<void>): Promise<RoleChange | null>;
  createSession(session: SessionRecord): Promise<void>;
  /** 세션 id(토큰 해시)로 세션과 사용자. 만료 여부는 부른 쪽이 판단한다 */
  findSession(id: string): Promise<{ session: SessionRecord; user: AuthUser } | null>;
  touchSession(id: string, update: { expiresAt: Date; lastSeenAt: Date }): Promise<void>;
  deleteSession(id: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  /** 만료된 세션을 지우고 지운 개수 */
  deleteExpiredSessions(now: Date): Promise<number>;
}

const clone = <T extends object>(v: T): T => ({ ...v });

/**
 * 메모리 저장소: DB 없는 단일 인스턴스용(스타터 웹, 시험). 프로세스가 끝나면 사용자·세션이 사라진다
 * (다시 로그인하면 된다. ADMIN_EMAILS 로 관리자를 정하면 재시작 뒤에도 같은 역할).
 * 여러 인스턴스로 띄우면 인스턴스마다 세션이 따로라 로그인이 풀린다 — 그때는 Postgres 저장소를 쓴다.
 */
export function memoryStore(options: { maxSessions?: number } = {}): AuthStore<undefined> {
  const users = new Map<string, AuthUser & { googleSub: string | null }>();
  const sessions = new Map<string, SessionRecord>();
  const maxSessions = options.maxSessions ?? 10_000;
  const strip = ({ googleSub: _sub, ...user }: AuthUser & { googleSub: string | null }): AuthUser => clone(user);

  return {
    async upsertUser({ profile, grantAdmin, now }) {
      const all = [...users.values()];
      let row = all.find((u) => u.googleSub === profile.sub);
      let created = false;
      let replacedAccount = false;
      let grantedAdmin = false;
      if (!row) {
        const byEmail = all.find((u) => u.email === profile.email);
        if (byEmail) {
          row = byEmail;
          if (byEmail.googleSub && byEmail.googleSub !== profile.sub) {
            replacedAccount = true;
            row.role = 'user';
            for (const [id, s] of sessions) if (s.userId === row.id) sessions.delete(id);
          }
          row.googleSub = profile.sub;
        }
      } else if (row.email !== profile.email && all.some((u) => u.email === profile.email && u.id !== row!.id)) {
        throw new Error('같은 이메일의 다른 사용자가 있습니다.');
      }
      if (!row) {
        row = { id: crypto.randomUUID(), email: profile.email, name: profile.name, role: 'user', createdAt: now, lastLoginAt: null, googleSub: profile.sub };
        users.set(row.id, row);
        created = true;
      }
      row.email = profile.email;
      row.name = profile.name;
      row.lastLoginAt = now;
      if (grantAdmin && row.role !== 'admin') {
        row.role = 'admin';
        grantedAdmin = true;
      }
      return { user: strip(row), created, replacedAccount, grantedAdmin };
    },
    async getUser(id) {
      const row = users.get(id);
      return row ? strip(row) : null;
    },
    async listUsers() {
      return [...users.values()].map(strip).sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
    },
    async setRole(userId, role, inTransaction) {
      const row = users.get(userId);
      if (!row) return null;
      const before = strip(row);
      const after = { ...before, role };
      await inTransaction?.(undefined, { before, after });
      row.role = role;
      return { before, after: strip(row) };
    },
    async createSession(session) {
      if (sessions.size >= maxSessions) {
        // 가장 오래된 세션부터 비운다 (메모리 상한)
        const oldest = [...sessions.values()].sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime());
        for (const s of oldest.slice(0, sessions.size - maxSessions + 1)) sessions.delete(s.id);
      }
      sessions.set(session.id, clone(session));
    },
    async findSession(id) {
      const session = sessions.get(id);
      if (!session) return null;
      const user = users.get(session.userId);
      if (!user) {
        sessions.delete(id);
        return null;
      }
      return { session: clone(session), user: strip(user) };
    },
    async touchSession(id, update) {
      const session = sessions.get(id);
      if (session) Object.assign(session, update);
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async deleteUserSessions(userId) {
      for (const [id, s] of sessions) if (s.userId === userId) sessions.delete(id);
    },
    async deleteExpiredSessions(now) {
      let n = 0;
      for (const [id, s] of sessions) {
        if (s.expiresAt.getTime() <= now.getTime()) {
          sessions.delete(id);
          n++;
        }
      }
      return n;
    },
  };
}
