import type { NavItem } from '#lib/extensions.ts';

/** 메뉴: 내 계정·로그아웃 (관리 화면 링크는 admin 에게만 이 화면 안에서 보인다) */
export default { label: '로그아웃', path: '/logout', order: 90 } satisfies NavItem;
