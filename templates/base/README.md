# __DASH_NAME__ 대시보드

대시보드 스타터 `__STARTER_VERSION__`로 만든 부서 대시보드(SvelteKit + adapter-node)다.
운영 주소는 `https://<대시보드 도메인>/__DASH_SLUG__/`이다.

- 공통 기능: `@wiax/dashboard-core`(데이터셋·계약·API), `@wiax/dashboard-ui`(스타일·형식·컴포넌트)
- 예시 화면: "실적 KPI" — 데이터셋 `sample`(월별 목표 대비 실적)을 KPI 카드, 추이 그래프(`LinePlot`), 표로 보여 준다. 업무 화면으로 바꿔 쓴다.
- 팀 규칙(비밀값·데이터·로그·계산 위치): [AGENTS.md](AGENTS.md)
- herdr + Claude Code로 작업 시작하기: [docs/start-with-herdr.md](docs/start-with-herdr.md)

## 시작하기

1. **압축을 푼다.** 받은 zip을 작업 폴더에 푼다.
2. **Google Chat 스페이스와 웹훅을 만든다.** 대시보드 알림을 받을 스페이스를 만들고 웹훅을 추가한다. 웹훅 주소는 비밀값이다. 저장소에 적지 말고 GitLab CI 변수나 서버 환경 변수로만 넣는다.
3. **GitLab 저장소를 만든다.** dicconnex 저장소 생성 화면에서 저장소를 만들고 이 폴더를 올린다.
   ```sh
   git init -b main
   git add .
   git commit -m "대시보드 스타터로 생성"
   git remote add origin <dicconnex 가 알려 준 저장소 주소>
   git push -u origin main
   ```
4. **개발한다.** 아래 "로컬 개발"을 따른다. 처음 `pnpm install` 뒤 생기는 `pnpm-lock.yaml`도 커밋한다(CI가 이 파일로 설치한다).
5. **GitLab CI로 Docker에 배포한다.** `main`에 올리면 `.gitlab-ci.yml`이 install → check → test → build → docker 이미지 순서로 실행한다. 서버 배포 작업은 팀 인프라에 맞춰 `.gitlab/ci/` 아래 새 파일(`stage: deploy`)로 추가한다(아래 "CI 구조").

## 로컬 개발

필요한 것: Node 22, pnpm 10(`corepack enable`), `@wiax` 레지스트리 읽기 토큰.

```sh
# @wiax 패키지는 사내 GitLab npm 레지스트리에서 받는다 (.npmrc).
# read_api 권한의 GitLab 개인 액세스 토큰을 셸 환경 변수로 넣는다. 파일에 적지 않는다.
export NPM_TOKEN=<토큰>          # PowerShell: $env:NPM_TOKEN = '<토큰>'

pnpm install
pnpm dev                         # http://localhost:5173/__DASH_SLUG__/
```

| 명령 | 하는 일 |
|---|---|
| `pnpm dev` | 개발 서버 (포트 5173) |
| `pnpm check` | 타입·Svelte 검사 |
| `pnpm test` | 시험 (`src/**/*.test.ts`) |
| `pnpm build` | 운영 빌드 (`build/`) |
| `pnpm start` | 빌드 결과 실행 (`node build`, 포트 3000) |

주소:

| 경로 | 내용 |
|---|---|
| `/__DASH_SLUG__/` | 화면 |
| `/__DASH_SLUG__/api/datasets` | 데이터셋 목록 |
| `/__DASH_SLUG__/api/datasets/sample` | 데이터셋 하나 `{ meta, rows }` |
| `/__DASH_SLUG__/health` | 상태 확인 |

### 앱 경로 (`BASE_PATH`)

앱은 기본으로 `/__DASH_SLUG__/` 아래에서 열린다(SvelteKit `paths.base`, `vite.config.ts`). `BASE_PATH` 환경 변수로 바꿀 수 있다.

```sh
BASE_PATH= pnpm dev              # 루트(/)에서 열기
BASE_PATH=/other pnpm build      # /other/ 아래로 빌드
```

`.env`에 `BASE_PATH=`를 적어도 된다. 경로는 **빌드할 때** 정해지므로 `node build` 실행 때가 아니라 `pnpm dev`·`pnpm build`(Docker는 `--build-arg BASE_PATH=...`) 때 지정한다.

### 환경 변수

`.env.example`을 복사해 `.env`를 만든다. `.env`는 커밋하지 않는다. `pnpm dev`·`pnpm build`는 `.env`를 읽고(셸 환경 변수가 우선), `node build`·Docker는 실행 환경의 변수만 읽는다.

| 키 | 설명 |
|---|---|
| `DASHBOARD_SOURCE` | `fixture`(가상 데이터, 기본) 또는 `snapshot`(배치가 만든 JSON) |
| `SNAPSHOT_PATH` | `snapshot`일 때 읽을 파일. 기본 `data/snapshot.json` (`data/`는 커밋하지 않는다) |
| `BASE_PATH` | 앱 경로. 위 절 참고 |
| `PORT`, `ORIGIN` | `node build` 실행 포트와 프록시 뒤 외부 주소 |

## 구조

```
src/lib/contracts.ts          데이터 계약 (데이터셋 ID → Zod 스키마)
src/lib/server/dashboard.ts   데이터셋 등록, 원천 선택(fixture | snapshot), 캐시(cacheSeconds)
src/lib/server/fixture.ts     가상 데이터
src/lib/model.ts              계산 규칙 (순수 함수) + model.test.ts
src/routes/+page.*            예시 화면
src/routes/api/datasets/**    공통 데이터셋 API
src/routes/health/+server.ts  상태 확인
src/hooks.server.ts           HTML·JSON 응답 압축 + 기능 hooks 합치기
src/hooks.client.ts           기능 클라이언트 hooks 합치기
src/lib/extensions.ts         확장 지점 합치기 규칙 (hooks·메뉴) + extensions.test.ts
src/lib/server/hooks/*.ts     기능 서버 hooks (기능을 켜면 생김)
src/lib/client/hooks/*.ts     기능 클라이언트 hooks (기능을 켜면 생김)
src/lib/nav/*.ts              메뉴 항목 (있으면 화면 위에 메뉴가 보임)
```

새 데이터셋 추가: `contracts.ts`에 계약 → `fixture.ts`에 가상 데이터 → `dashboard.ts` 설명 등록 → `model.ts`에 계산과 시험 → 화면.

## 배포 (Docker)

```sh
docker build --secret id=npm_token,env=NPM_TOKEN -t __DASH_SLUG__-dashboard .
docker run -p 3000:3000 __DASH_SLUG__-dashboard    # http://localhost:3000/__DASH_SLUG__/
```

CI에서는 `NPM_TOKEN`에 `CI_JOB_TOKEN`을 쓴다. `@wiax` 레지스트리 프로젝트의 Job token 허용 목록에 이 저장소를 추가해야 한다. 이미지는 GitLab 컨테이너 레지스트리(`$CI_REGISTRY_IMAGE`)에 커밋 SHA와 브랜치 이름 태그로 올라간다.

### CI 구조

- `.gitlab-ci.yml`: 단계 선언(`install → check → test → build → docker → migrate → deploy`)과 기본 작업. `.gitlab/ci/*.yml`을 `include`한다.
- `.gitlab/ci/00-common.yml`: 공통 숨은 작업 `.pnpm`(pnpm 설치·캐시). 고치지 않는다.
- 작업을 더할 때는 기존 파일을 고치지 말고 `.gitlab/ci/<이름>.yml`을 새로 만든다. pnpm이 필요하면 `extends: .pnpm`. 서버 배포는 `stage: deploy`.
- DB 기능을 켜면 `.gitlab/ci/db.yml`의 마이그레이션 작업(`stage: migrate`)이 deploy 앞에 돈다.
- 배포 비밀(`DATABASE_URL`, `GOOGLE_CLIENT_SECRET`, 웹훅 주소 등)은 Settings → CI/CD → Variables에 Masked·Protected로, **Environment scope를 `production` 같은 환경으로 좁혀** 등록한다. 그 값을 쓰는 migrate·deploy 작업에만 `environment: production`을 두면 install·check·test·build 등 다른 작업에는 노출되지 않는다.

## 보안 주의

- 부서 앱들은 같은 도메인(같은 출처)에서 경로(`/<slug>/`)로만 나뉜다. 그래서 한 앱의 XSS나 오염된 의존성은 같은 도메인의 다른 앱 세션에도 영향을 준다. 한 앱의 XSS는 모든 앱의 문제다.
- 화면에서 `{@html}`을 쓰지 않는다. 의존성은 꼭 필요할 때만, 관리가 잘 되는 패키지로 신중하게 추가한다.
- 모든 응답에 `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` 헤더가 붙는다(`src/hooks.server.ts`, 이미 정한 값은 덮지 않음).
- GCP 서비스 계정 키 파일 등 비밀 파일은 저장소 폴더 밖에 두고 경로만 환경 변수로 준다. `.gitignore`·`.dockerignore`가 막아 주지만 저장소 안에 두지 않는 것이 원칙이다.

## 스타터 정보

- 스타터 버전: `__STARTER_VERSION__`
- 조직 DB 이름: `__ORG_DB__` (DB 기능을 켜면 사용)
- 생성 정보: `.wiax/starter.json`
