# 진행 기록 (인수인계)

> 메인 에이전트만 수정한다. 서브에이전트는 시작할 때 이 파일을 읽고, 끝날 때 보고에 "progress.md에 반영할 내용"을 포함한다.

## 단계 상태

| 단계 | 상태 | 완료 기준 확인 | 비고 |
|---|---|---|---|
| 0. 패키지 배포 준비 | 완료 (2026-12-22) | verifier 6/6 통과, security 높음·중간 없음 | 첫 배포 버전 0.2.0 예정 (changeset 대기) |
| 1-1. templates/base | 대기 | - | |
| 1-2. starter-core | 대기 | - | |
| 1-3. create-dashboard CLI | 대기 | - | |
| 2. apps/starter | 대기 | - | Google 로그인은 auth 완료 후 연결 |
| 3. 기능 조각 (log, auth, db, crud, grid, batch-*) | 대기 | - | |
| 5. 스타터 CI | 대기 | - | |

## 결정 사항 (2026-12-22 사용자 인터뷰)

### 진행

- **범위**: 3단계까지 전체 (0 → 1 → 2 → 3 → CI).
- **진행 방식**: 단계마다 확인. 한 단계가 검증을 통과하면 결과를 보고하고, 다음 단계는 사용자 승인 후 시작.
- **저장소**: 이 폴더 `dashboard-starter-svelte`가 새 워크스페이스. git 원격은 GitHub `https://github.com/seungmin4452-spec/dashboard-sveltekit-initializr.git` (`main` 브랜치). 단계가 검증을 통과하면 커밋. push는 사용자 확인 후.
- **feed 앱**: 참조용. 원본 `feed-dashboard-svelte`는 수정하지 않는다. 이 워크스페이스로 복사한 `apps/feed`는 템플릿 추출 원본으로만 쓴다.

### 패키지·레지스트리

- **레지스트리**: 아직 없음. `publishConfig.registry`와 `.npmrc`의 주소는 자리 값(`https://gitlab.example.com/api/v4/...`)으로 두고, 모든 검증은 로컬 `pnpm pack` `.tgz`로 한다. 실제 배포는 하지 않는다.
- **팀 결정 항목**: 지시서 8장 기본안 그대로 (`@wiax`, Node 22 LTS, `/starter/`, 조직 DB는 DB 관리자가 생성, 0.x 동안 minor = 깨지는 변경, 템플릿은 `^0.x.0`).

### 템플릿 (`templates/base`)

- **예시 화면**: 업무 중립 "실적 KPI". 데이터셋 `sample` 하나(월별 목표 대비 실적). KPI 카드 + `LinePlot` + 표 1개로 core·ui 사용법을 보여 준다.
- **배포 경로**: 한 도메인 + 경로 `https://<대시보드 도메인>/<slug>/`. SvelteKit `paths.base` = `/<slug>`. 로컬 개발 편의를 위해 `BASE_PATH` 환경 변수로 덮어쓸 수 있게(빈 값이면 루트).
- **CI**: 생성되는 부서 앱은 GitLab CI(`.gitlab-ci.yml`) 그대로.

### 기능 조각

- **auth**: 회사 Google Workspace 도메인만 로그인 허용(`ALLOWED_DOMAIN`). 역할은 `auth` 스키마에 저장. 최초 admin은 `ADMIN_EMAILS`(쉼표 구분)로 지정 — 로그인 시 목록에 있으면 admin 부여.
- **db 마이그레이션**: GitLab CI 배포 직전 작업에서 `pnpm db:migrate`. 실패하면 배포 중단. 앱 컨테이너 시작 시 자동 실행하지 않는다.
- **batch-bigquery·batch-sheets 실행**: 같은 이미지를 **별도 배치 컨테이너**로 띄우고 cron으로 `pnpm batch:run` 실행. 조각에 배치용 실행 진입점, cron 설정 예시, compose/배포 안내를 넣는다. 동시 실행 방지(잠금) 포함.
- **GCP 인증**: 서비스 계정 파일 경로 `GOOGLE_APPLICATION_CREDENTIALS`. CI에서는 File 타입 변수로 주입. zip·저장소에는 절대 넣지 않는다.

### 스타터 웹 (`apps/starter`)

- **접근 제한**: 회사 도메인 Google 로그인 필요. `@wiax/dashboard-auth`를 써서 붙인다. 2단계는 auth보다 먼저이므로, 2단계에서는 로그인 연결 지점(hooks)만 만들어 두고 기본은 꺼 둔다. 3단계 `auth` 완료 후 연결하고 켠다.
- **스타터 자체 CI**: 저장소가 GitHub이므로 스타터 워크스페이스의 CI는 **GitHub Actions**(`.github/workflows/`)로 작성한다(지시서 5장 내용 그대로). 스타터 배포(Docker) 방식은 2단계 완료 시점에 다시 확인.

### 검증 환경

- 이 PC: **Docker 있음**(Postgres 컨테이너, 이미지 빌드 시험 가능), **Google OAuth 시험 클라이언트 있음**(사용자가 직접 `.env`에 넣고 수동 로그인 확인. 에이전트는 값을 읽지 않는다).
- 자동 시험에서는 OAuth·BigQuery·Sheets·Chat 웹훅을 모의 객체로 대체. Postgres는 Docker 컨테이너로 실제 시험 가능.

### 0단계 결과 (2026-12-22)

- core는 `tsc`(`tsconfig.build.json`), ui는 `@sveltejs/package@^3`(4.x는 Node 24+ 요구라 제외). exports·files 모두 `dist`. import 경로는 이전과 동일.
- 워크스페이스에서 앱 check·test·dev 전에 `pnpm build:packages` 필요 → 루트 `check`/`test`/`dev` 스크립트가 자동 실행. CI 순서: install → build:packages → check/test.
- `dashboard.invalidate(id?)`: id면 해당 캐시만, 없으면 전체, 알 수 없는 id는 무시.
- Changesets 3.x. 비공개 앱(feed 등)은 버전을 올리지 않음. 버전 올리기는 `pnpm version-packages`.
- 버전 정책(잠정, 사용자 확인 필요): 0.x 동안 minor = 깨지는 변경, 기능 추가·수정 = patch. 템플릿은 `^0.x.0`.
- ui 시험 파일은 `packages/ui/test/`로 옮겨 dist에 만들어지지 않게 함(보안 L1).

### 1단계에 넘길 것

- **템플릿의 `@wiax/*` 범위는 `^0.2.0`** (첫 배포가 0.2.0).
- **SvelteKit 3.6.0에는 `$lib` 별칭이 없음** → 템플릿은 feed처럼 `#lib/*`(package.json `imports`) 사용.
- **`.npmrc`에 `@wiax:registry=<GitLab 주소>` 필수**(보안 L2: 없으면 공개 npm에서 같은 이름을 받는 의존성 혼동 위험). 토큰은 `${NPM_TOKEN}`/`${CI_JOB_TOKEN}` 변수 참조만.
- 외부 설치 시험은 로컬 `.tgz`를 `file:` 또는 `pnpm.overrides`로.

## 남은 문제

- 스타터 웹 자체의 배포 대상(GitLab 인프라의 Docker·Nginx인지)과 CI 연결: 2단계 완료 시 확인.
- 레지스트리 실제 주소: 준비되면 반영.
