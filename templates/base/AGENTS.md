# __DASH_NAME__ 대시보드 — 에이전트·개발자 규칙

이 저장소는 대시보드 스타터 `__STARTER_VERSION__`로 만든 SvelteKit 앱이다(경로 `/__DASH_SLUG__/`, 조직 DB `__ORG_DB__`).
공통 기능은 `@wiax/*` 패키지에 있다. 이 저장소에는 부서 업무 코드만 둔다.

## 비밀값

- `.env`, `.env.*`(단 `.env.example` 제외), 서비스 계정 JSON, 인증서·키 파일, 웹훅 주소, 토큰을 **열거나 읽거나 출력하지 않는다.** 값이 필요하면 사람에게 넣어 달라고 한다.
- 새 환경 변수가 필요하면 `.env.example`에 키 이름과 설명 주석만 추가한다. 값은 적지 않는다.
- 토큰을 코드, `.npmrc`, `.gitlab-ci.yml`, Dockerfile에 적지 않는다. CI 변수나 셸 환경 변수로만 준다.

## 데이터

- 실제 업무 데이터(csv, xlsx, json 스냅샷, DB 덤프)를 저장소에 커밋하지 않는다. `data/`는 `.gitignore`에 있다.
- 개발과 시험은 `src/lib/server/fixture.ts`의 가상 데이터로 한다. 가상 데이터에 실제 거래처·사람 이름을 쓰지 않는다.
- 새 데이터셋은 `src/lib/contracts.ts`에 계약(Zod 스키마)을 먼저 적고 `src/lib/server/dashboard.ts`에 등록한다. 화면은 `/api/datasets/{id}` 또는 서버 `load`로만 데이터를 받는다.

## 로그

- 로그에 비밀값, 토큰, 개인정보(이름·연락처·이메일), 데이터 행 원문을 남기지 않는다. 건수·데이터셋 ID·소요 시간처럼 요약만 남긴다.
- 디버그용 `console.log`는 커밋 전에 지운다. 서버 오류는 무엇이 실패했는지 알 수 있는 한 줄 메시지로 남긴다.
- 로그 파일(`logs/`, `*.log`)은 커밋하지 않는다.
- 로그 기능(`@wiax/dashboard-log`)이 켜져 있으면 그 패키지의 로거만 쓴다.

## 코드

- **계산은 `src/lib/model.ts`의 순수 함수로 둔다.** 입력 → 출력만 있고 화면·네트워크·현재 시각에 의존하지 않는다. 규칙을 바꾸면 `src/lib/model.test.ts`에 시험을 추가한다.
- `.svelte` 화면은 `model.ts`가 계산한 값을 표시만 한다.
- 공통으로 쓸 만한 코드(어댑터, 컴포넌트, 형식 함수)를 이 저장소에 복사하지 않는다. `@wiax/*` 패키지에 요청한다.
- 앱 안의 링크와 요청 주소는 `$app/paths`의 `resolve()`로 만든다(앱이 `/__DASH_SLUG__/` 아래에서 열린다).
- 의존성 버전은 범위로 고정한다(`latest` 금지). `pnpm-lock.yaml`은 커밋한다.

## 완료 확인

변경을 마치면 다음이 모두 통과해야 한다.

```sh
pnpm check
pnpm test
pnpm build
```
