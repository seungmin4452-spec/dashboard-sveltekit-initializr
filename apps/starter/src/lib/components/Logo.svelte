<!--
  스타터 로고 마크: Svelte 주황 둥근 사각 안에 대시보드 막대 3개, 그 위를 S자 리본이 감싸 지나간다.
  리본은 주황 테두리(4.6)를 먼저 그려 막대와 엮인 것처럼 보이게 한다. 32px 기준으로 단순하게.
  static/favicon.svg 와 같은 그림이다(바꾸면 둘 다 바꾼다).
-->
<script lang="ts">
  let { size = 32, title }: { size?: number; title?: string } = $props();
  const ribbon = 'M4.5 22C10 22 10.5 15.5 16 15.5S22 9.5 27.5 9.5';
</script>

<svg
  class="logo"
  width={size}
  height={size}
  viewBox="0 0 32 32"
  role={title ? 'img' : undefined}
  aria-label={title}
  aria-hidden={title ? undefined : 'true'}
  focusable="false"
>
  <rect width="32" height="32" rx="8" fill="#ff3e00" />
  <g fill="#fff">
    <rect x="7" y="17" width="4.5" height="9" rx="1.5" />
    <rect x="13.75" y="12.5" width="4.5" height="13.5" rx="1.5" />
    <rect x="20.5" y="7" width="4.5" height="19" rx="1.5" />
  </g>
  <path d={ribbon} fill="none" stroke="#ff3e00" stroke-width="4.6" stroke-linecap="round" />
  <path d={ribbon} fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" />
</svg>

<style>
  .logo {
    display: block;
    flex: none;
  }
</style>
