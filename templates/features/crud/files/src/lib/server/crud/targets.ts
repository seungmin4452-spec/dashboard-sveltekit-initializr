/**
 * 월별 목표(app.kpi_targets) 읽기·저장 (서버 전용). 저장은 한 트랜잭션에서:
 *   1) 행을 잠그고(SELECT … FOR UPDATE) 화면이 읽은 버전과 비교 (decideSave)
 *   2) UPDATE … WHERE month = ? AND version = ? → version + 1 (0행이면 충돌)
 *      또는 새 달이면 INSERT … ON CONFLICT DO NOTHING (0행이면 그 사이 누가 만든 것 → 충돌)
 *   3) 같은 트랜잭션에서 audit.events 에 전후 값 기록 (recordAudit) — 저장이 실패하면 기록도 되돌아간다
 * DB 오류는 그대로 던진다. 부르는 쪽이 database.describe(e) 로 로그에 남기고 일반 문구로 응답한다.
 */
import { recordAudit } from '@wiax/dashboard-db';
import { and, desc, eq, sql } from 'drizzle-orm';
import { auditSnapshot, decideSave, emptyToNull, toNumeric, type TargetInput, type TargetView } from '#lib/crud/targets.ts';
import { database } from '#lib/server/db/index.ts';
import { kpiTargets, users, type KpiTarget } from '#lib/server/db/schema.ts';

/** 목록에 보이는 최대 행 수 (최근 달부터) */
const LIST_LIMIT = 120;

export type SaveResult = { ok: true; created: boolean; saved: TargetView } | { ok: false; reason: 'conflict' };

function toView(row: KpiTarget, editor: string | null): TargetView {
  return {
    month: row.month,
    target: Number(row.target),
    note: row.note,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    editor,
  };
}

/** updated_by(text) 는 auth.users.id(uuid) 를 문자열로 담는다 */
const editorJoin = sql`${users.id}::text = ${kpiTargets.updatedBy}`;
const editorName = sql<string | null>`coalesce(${users.name}, ${users.email})`;

export async function listTargets(): Promise<TargetView[]> {
  const rows = await database.db
    .select({ row: kpiTargets, editor: editorName })
    .from(kpiTargets)
    .leftJoin(users, editorJoin)
    .orderBy(desc(kpiTargets.month))
    .limit(LIST_LIMIT);
  return rows.map((r) => toView(r.row, r.editor));
}

export async function getTarget(month: string): Promise<TargetView | undefined> {
  const [found] = await database.db
    .select({ row: kpiTargets, editor: editorName })
    .from(kpiTargets)
    .leftJoin(users, editorJoin)
    .where(eq(kpiTargets.month, month))
    .limit(1);
  return found ? toView(found.row, found.editor) : undefined;
}

/** 목표 저장. actorId 는 locals.user.id (이메일이 아니다) */
export async function saveTarget(input: TargetInput, actorId: string): Promise<SaveResult> {
  return database.db.transaction(async (tx) => {
    const [current] = await tx.select().from(kpiTargets).where(eq(kpiTargets.month, input.month)).for('update');
    const decision = decideSave(current?.version, input.version);
    if (decision.kind === 'conflict') return { ok: false, reason: 'conflict' } as const;

    const values = {
      target: toNumeric(input.target),
      note: emptyToNull(input.note),
      updatedAt: new Date(),
      updatedBy: actorId,
    };

    const [saved] =
      decision.kind === 'insert'
        ? await tx
            .insert(kpiTargets)
            .values({ month: input.month, version: 1, ...values })
            .onConflictDoNothing()
            .returning()
        : await tx
            .update(kpiTargets)
            .set({ ...values, version: sql`${kpiTargets.version} + 1` })
            .where(and(eq(kpiTargets.month, input.month), eq(kpiTargets.version, decision.expectedVersion)))
            .returning();
    // 0행: 확인과 저장 사이에 다른 사람이 먼저 만들었거나 고쳤다 → 아무것도 쓰지 않고 충돌
    if (!saved) return { ok: false, reason: 'conflict' } as const;

    const after = toView(saved, null);
    await recordAudit(tx, {
      actorId,
      action: decision.kind === 'insert' ? 'create' : 'update',
      entity: 'app.kpi_targets',
      entityId: saved.month,
      before: current ? auditSnapshot(toView(current, null)) : undefined,
      after: auditSnapshot(after),
    });
    return { ok: true, created: decision.kind === 'insert', saved: after } as const;
  });
}
