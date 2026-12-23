import { auditEvents } from './schema.ts';

export interface AuditEntry {
  /** 누가: 사용자 id(`event.locals.user.id`) 또는 'batch' 같은 시스템 이름. 이메일은 넣지 않는다 */
  actorId: string | null;
  /** 무엇을: create · update · delete 등 */
  action: string;
  /** 대상: 테이블 이름 등 (예: app.kpi_targets) */
  entity: string;
  /** 대상 행의 키 */
  entityId?: string | number | null;
  /** 바뀌기 전 값 (새로 만들 때는 생략) */
  before?: unknown;
  /** 바뀐 뒤 값 (지울 때는 생략) */
  after?: unknown;
}

/** recordAudit 이 받는 것: Drizzle db 또는 트랜잭션(tx). insert 만 쓴다 */
export interface AuditWriter {
  insert(table: typeof auditEvents): { values(value: typeof auditEvents.$inferInsert): PromiseLike<unknown> };
}

const MAX_TEXT = 200;

function short(value: string, name: string): string {
  const v = value.trim();
  if (!v) throw new TypeError(`감사 기록의 ${name} 이(가) 비었습니다.`);
  return v.length > MAX_TEXT ? v.slice(0, MAX_TEXT) : v;
}

/** JSON 으로 저장할 수 있는 값으로 (Date → ISO 문자열, undefined → null) */
function toJson(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) ?? 'null');
}

/**
 * 감사 기록 한 줄을 audit.events 에 쓴다. 바꾸는 쿼리와 **같은 트랜잭션(tx)** 으로 부르면
 * 저장이 실패할 때 기록도 함께 되돌아간다.
 *
 *   await database.db.transaction(async (tx) => {
 *     const [before] = await tx.select().from(targets).where(eq(targets.month, month)).for('update');
 *     const [after] = await tx.update(targets).set({ target, version: before.version + 1 }).where(…).returning();
 *     await recordAudit(tx, { actorId: locals.user.id, action: 'update', entity: 'app.kpi_targets', entityId: month, before, after });
 *   });
 */
export async function recordAudit(db: AuditWriter, entry: AuditEntry): Promise<void> {
  await db.insert(auditEvents).values({
    actorId: entry.actorId === null ? null : short(entry.actorId, 'actorId'),
    action: short(entry.action, 'action'),
    entity: short(entry.entity, 'entity'),
    entityId: entry.entityId == null ? null : String(entry.entityId),
    before: toJson(entry.before),
    after: toJson(entry.after),
  });
}
