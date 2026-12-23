// 첫 페인트 전에 저장된 테마(라이트/다크)를 적용한다. 인라인 스크립트는 CSP가 막으므로 파일로 둔다.
try {
  var t = localStorage.getItem('starter-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) {
  // 저장소를 못 쓰면 시스템 설정을 따른다
}
