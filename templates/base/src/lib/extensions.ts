/**
 * 확장 지점(hooks · 메뉴) 합치기. hooks.server.ts · hooks.client.ts · +layout.svelte 가
 * import.meta.glob 결과를 넘긴다. 기능은 이 파일을 고치지 않고 폴더에 파일을 더한다.
 *   src/lib/server/hooks/<두자리>-<id>.ts   handle · handleError · init
 *   src/lib/client/hooks/<두자리>-<id>.ts   handleError
 *   src/lib/nav/<id>.ts                     export default { label, path, order }
 */

export interface NavItem {
  label: string;
  /** 앱 내부 경로(예: '/admin'). base 경로는 레이아웃이 붙인다 */
  path: string;
  order: number;
}

/** glob 결과(경로 → 모듈)를 파일 이름 순으로 */
export function ordered<M>(modules: Record<string, M>): M[] {
  return Object.keys(modules)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => modules[key]);
}

/** 모든 handleError 를 순서대로 호출하고 처음으로 값을 돌려준 결과를 쓴다. 없으면 undefined(SvelteKit 기본 동작) */
export function firstResult<F extends (input: never) => unknown>(fns: (F | undefined)[]): F | undefined {
  const list = fns.filter((fn): fn is F => typeof fn === 'function');
  if (!list.length) return undefined;
  return (async (input: never) => {
    let result: unknown;
    for (const fn of list) {
      const value = await fn(input);
      if (result === undefined && value !== undefined) result = value;
    }
    return result;
  }) as unknown as F;
}

/** 모든 init 을 순서대로 await. 없으면 undefined */
export function inOrder(fns: ((() => unknown) | undefined)[]): (() => Promise<void>) | undefined {
  const list = fns.filter((fn): fn is () => unknown => typeof fn === 'function');
  if (!list.length) return undefined;
  return async () => {
    for (const fn of list) await fn();
  };
}

/** 메뉴 항목: default export 가 있는 것만, order 순(같으면 파일 이름 순) */
export function navItems(modules: Record<string, { default?: NavItem }>): NavItem[] {
  return ordered(modules)
    .map((m) => m.default)
    .filter((item): item is NavItem => !!item && typeof item.path === 'string' && typeof item.label === 'string')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** 홈 링크: 메뉴 항목이 하나라도 있으면 맨 앞에 '/' 를 붙인다. 이미 '/' 항목이 있거나 항목이 없으면 그대로 */
export function withHome(items: NavItem[]): NavItem[] {
  if (!items.length || items.some((item) => item.path === '/')) return items;
  return [{ label: '홈', path: '/', order: -Infinity }, ...items];
}
