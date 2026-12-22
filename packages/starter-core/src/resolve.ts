import { StarterValidationError, type StarterIssue } from './errors.ts';
import type { FeatureDef, ResolvedFeatures, StarterMetadata, StarterRequest } from './types.ts';

/**
 * 요청한 기능에 호환 규칙을 적용한다.
 *
 * 1. 요청한 기능을 메타데이터 순서로 하나씩 본다(중복은 한 번만).
 * 2. 그 기능과 `requires`(이어지는 것까지)를 묶음으로 잡는다.
 * 3. 묶음 중 하나라도 이미 켜진 기능과 `conflicts`(어느 쪽에 적혀 있든)면 그 기능을 빼고 알린다.
 * 4. 아니면 묶음을 켜고, 요청하지 않았는데 켜진 기능을 알린다.
 *
 * 결과 `features`는 메타데이터 순서. 알 수 없는 기능, 준비 중 기능(필요해서 켜지는 것 포함)은
 * `StarterValidationError`.
 */
export function resolveFeatures(
  req: Pick<StarterRequest, 'features'>,
  meta: StarterMetadata,
): ResolvedFeatures {
  const order = new Map(meta.features.map((f, i) => [f.id, i]));
  const byId = new Map(meta.features.map((f) => [f.id, f]));
  const issues: StarterIssue[] = [];

  req.features.forEach((id, i) => {
    const def = byId.get(id);
    if (!def) issues.push({ path: ['features', i], message: `알 수 없는 기능입니다: ${id}` });
    else if (!def.available) issues.push({ path: ['features', i], message: `준비 중인 기능입니다: ${id} (${def.name})` });
  });
  if (issues.length > 0) throw new StarterValidationError('요청이 올바르지 않습니다.', issues);

  const byOrder = (a: string, b: string) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  const requested = [...new Set(req.features)].sort(byOrder);
  const requestedSet = new Set(requested);
  const label = (id: string) => byId.get(id)?.name ?? id;

  const conflictsWith = (a: FeatureDef, b: FeatureDef) =>
    (a.conflicts ?? []).includes(b.id) || (b.conflicts ?? []).includes(a.id);

  const closureOf = (id: string): string[] => {
    const seen = new Set<string>();
    const stack = [id];
    while (stack.length > 0) {
      const cur = stack.pop() as string;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const r of byId.get(cur)?.requires ?? []) stack.push(r);
    }
    return [...seen].sort(byOrder);
  };

  const enabled = new Set<string>();
  const notices: string[] = [];

  for (const id of requested) {
    if (enabled.has(id)) continue;
    const closure = closureOf(id);

    const unavailable = closure.filter((c) => !byId.get(c)?.available);
    if (unavailable.length > 0) {
      throw new StarterValidationError('요청이 올바르지 않습니다.', [
        {
          path: ['features'],
          message: `${label(id)}에 필요한 기능이 준비 중입니다: ${unavailable.map(label).join(', ')}`,
        },
      ]);
    }

    let blocker: [string, string] | undefined;
    outer: for (const c of closure) {
      const cDef = byId.get(c) as FeatureDef;
      for (const other of [...enabled, ...closure]) {
        if (other !== c && conflictsWith(cDef, byId.get(other) as FeatureDef)) {
          blocker = [c, other];
          break outer;
        }
      }
    }
    if (blocker) {
      const [c, other] = blocker;
      const via = c === id ? '' : ` (필요한 ${label(c)} 때문)`;
      notices.push(`${label(id)}을(를) 뺐습니다: ${label(other)}와(과) 함께 켤 수 없습니다${via}.`);
      continue;
    }

    for (const c of closure) {
      if (enabled.has(c)) continue;
      enabled.add(c);
      if (!requestedSet.has(c)) {
        notices.push(`${label(c)}을(를) 켰습니다: ${label(id)}에 필요합니다.`);
      }
    }
  }

  return { features: [...enabled].sort(byOrder), notices };
}
