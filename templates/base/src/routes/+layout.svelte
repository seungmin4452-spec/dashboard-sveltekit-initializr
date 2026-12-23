<script lang="ts">
  import '@wiax/dashboard-ui/styles.css';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { Path } from '$app/types';
  import { navItems, withHome, type NavItem } from '#lib/extensions.ts';

  let { children } = $props();

  /* 기능 메뉴: src/lib/nav/*.ts 의 default export. 하나라도 있으면 맨 앞에 홈, 없으면 메뉴를 그리지 않는다 */
  const menu = withHome(
    navItems(import.meta.glob<{ default?: NavItem }>(['../lib/nav/*.ts', '!../lib/nav/*.test.ts'], { eager: true })),
  ).map((item) => ({ ...item, href: resolve(item.path as Path) }));
  /* 링크는 상대 경로(./x)로 나올 수 있어 현재 주소 기준으로 풀어 비교한다 */
  const trim = (p: string) => p.replace(/\/+$/, '');
  const isCurrent = (href: string) => trim(new URL(href, page.url.href).pathname) === trim(page.url.pathname);
</script>

<svelte:head><title>__DASH_NAME__ · 대시보드</title></svelte:head>
{#if menu.length}
  <!-- 서버가 그린 상대 링크(./x)는 하이드레이션 뒤에도 남으므로 이동할 때마다 다시 그린다 -->
  {#key page.url.pathname}
    <nav class="menu">
      {#each menu as item (item.href)}
        <a href={item.href} aria-current={isCurrent(item.href) ? 'page' : undefined}>{item.label}</a>
      {/each}
    </nav>
  {/key}
{/if}
{@render children()}

<style>
  /* 공통 스타일의 세로 메뉴(nav a) 규칙을 가로 막대로 되돌린다 */
  .menu {
    display: flex;
    gap: 4px;
    max-width: 1200px;
    margin: 0 auto;
    padding: 12px 16px 0;
    border: 0;
  }
  .menu a {
    display: inline-block;
    width: auto;
    margin: 0;
    padding: 6px 12px;
    border: 0;
    border-radius: 4px;
    color: var(--muted, #64748b);
    font-size: 13px;
    text-decoration: none;
  }
  .menu a:hover,
  .menu a[aria-current='page'] {
    background: #eef2fb;
    color: var(--blue, #245ac6);
  }
</style>
