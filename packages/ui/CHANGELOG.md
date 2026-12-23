# @wiax/dashboard-ui

## 0.2.0

### Minor Changes

- a105d85: 워크스페이스 밖에서 설치해 쓸 수 있는 배포 형태로 바꿨다.
  
  - core: `tsc`로 빌드한 `dist/`(JS + `.d.ts`)를 배포한다. `exports`의 `.`, `./contract`, `./client`가 `dist`를 가리킨다(`types`·`import` 조건).
  - ui: `@sveltejs/package`로 만든 `dist/`를 배포한다. 가져오는 경로(`./styles.css`, `./format`, `./*.svelte`)는 그대로이고, `.svelte`는 `types`·`svelte` 조건을 갖는다.
  - 두 패키지 모두 `private`를 풀고 `publishConfig.registry`를 GitLab npm 레지스트리로 지정했다.
  - core: `dashboard.invalidate(id?)` 추가. id를 주면 그 데이터셋의 서버 메모리 캐시만, 생략하면 전체를 비운다. 다음 `dataset()` 호출은 원천을 다시 읽는다.
  
  깨지는 변경(0.x minor): 패키지를 쓰기 전에 `dist`가 있어야 한다. 워크스페이스에서는 앱을 검사·빌드하기 전에 패키지를 먼저 빌드한다.
