/** 라이트/다크 전환. 기본은 시스템 설정, 버튼으로 고르면 <html data-theme> 로 강제하고 저장한다. */
export type Theme = 'light' | 'dark';

const KEY = 'starter-theme';

export const theme = $state<{ current: Theme }>({ current: 'light' });

function stored(): Theme | null {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

/** 화면이 뜬 뒤 한 번: static/theme.js 가 못 돌았어도 저장값을 적용하고, 지금 테마를 읽는다 */
export function syncTheme(): void {
  const root = document.documentElement;
  const saved = stored();
  if (saved && root.dataset.theme !== saved) root.dataset.theme = saved;
  const forced = root.dataset.theme;
  theme.current =
    forced === 'light' || forced === 'dark' ? forced : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function toggleTheme(): void {
  const next: Theme = theme.current === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  theme.current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // 저장하지 못해도 이번 화면에는 적용된다
  }
}
