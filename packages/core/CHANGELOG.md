# @wiax/dashboard-core

## 0.2.0

### Minor Changes

- a105d85: 워크스페이스 밖에서 설치해 쓸 수 있는 배포 형태로 바꿨다.
  
  - core: `tsc`로 빌드한 `dist/`(JS + `.d.ts`)를 배포한다. `exports`의 `.`, `./contract`, `./client`가 `dist`를 가리킨다(`types`·`import` 조건).
  - ui: `@sveltejs/package`로 만든 `dist/`를 배포한다. 가져오는 경로(`./styles.css`, `./format`, `./*.svelte`)는 그대로이고, `.svelte`는 `types`·`svelte` 조건을 갖는다.
  - 두 패키지 모두 `private`를 풀고 `publishConfig.registry`를 GitLab npm 레지스트리로 지정했다.
  - core: `dashboard.invalidate(id?)` 추가. id를 주면 그 데이터셋의 서버 메모리 캐시만, 생략하면 전체를 비운다. 다음 `dataset()` 호출은 원천을 다시 읽는다.
  
  깨지는 변경(0.x minor): 패키지를 쓰기 전에 `dist`가 있어야 한다. 워크스페이스에서는 앱을 검사·빌드하기 전에 패키지를 먼저 빌드한다.

### Patch Changes

- 78ddb50: `DatasetError`의 응답 메시지에 서버 경로·파일 내용·원천 값을 넣지 않는다(보안 점검 M3).
  
  - `jsonSnapshot`: 파일이 없으면 `스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.`(503). 경로는 메시지에서 뺐다.
  - `jsonSnapshot`: 파일 읽기 실패(EACCES 등)는 `스냅샷 파일을 읽지 못했습니다.`(503), JSON이 깨졌거나 최상위가 객체가 아니면 `스냅샷 파일 형식이 올바르지 않습니다. 배치를 다시 실행하세요.`(502)인 `DatasetError`로 감싼다. 전에는 Node 원래 오류(경로, 파일 앞부분 포함)가 그대로 나갔다.
  - 경로와 원래 오류는 `error.cause`(`{ path, error }`)에만 담는다. 서버 로그에서 확인한다. 응답에는 `error.message`만 내보낸다.
  - 계약 위반: 메시지에는 위치(`행.열`)와 사유만 남기고, `num`의 `숫자가 아닙니다` 메시지에서 원천 값을 뺐다. 전체 `ZodError`는 `cause`에 있다.
  - `DatasetError` 생성자가 세 번째 인자 `{ cause }`를 받고, `name`이 `'DatasetError'`다.
