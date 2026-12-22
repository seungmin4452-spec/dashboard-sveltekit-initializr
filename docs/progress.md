# 진행 기록 (인수인계)

> 메인 에이전트만 수정한다. 서브에이전트는 시작할 때 이 파일을 읽고, 끝날 때 보고에 "progress.md에 반영할 내용"을 포함한다.

## 단계 상태

| 단계 | 상태 | 완료 기준 확인 | 비고 |
|---|---|---|---|
| 0. 패키지 배포 준비 | 완료 (2026-12-22) | verifier 6/6 통과, security 높음·중간 없음 | 첫 배포 버전 0.2.0 예정 (changeset 대기) |
| 1-1. templates/base | 완료 (2026-12-22) | verifier 53/53 통과(stage1.mjs --docker), security 높음·중간 없음 | Docker 빌드·healthy·비루트·토큰 미잔류 확인 |
| 1-2. starter-core | 완료 (2026-12-22) | 위와 같음, 시험 103개 | 결정성 28파일 동일 |
| 1-3. create-dashboard CLI | 완료 (2026-12-22) | 위와 같음, 시험 19개(+1 건너뜀) | tgz 설치본으로 생성→install/check/build/test/dev 통과 |
| 2. apps/starter | 완료 (2026-12-22) | verifier 76/76 통과(stage2.mjs 전체 118초), 메인 재실행 72/72(--skip-build --skip-workspace), security 높음 0·중간 1→수정 | Google 로그인은 auth 완료 후 연결 |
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

### 1단계 공유 계약 (메인 결정, 2026-12-22)

- **templates/base는 워크스페이스 멤버가 아니다** (`pnpm-workspace.yaml`은 `packages/*`, `apps/*`만). 그 자체로 독립 빌드되는 앱이며, 빌드 시험은 시스템 임시 폴더에 복사 후 로컬 `.tgz`(`pnpm.overrides`의 `file:`)로 `@wiax/*`를 설치해서 한다. 템플릿에는 lockfile을 두지 않는다.
- **버전**: 템플릿 `package.json`의 의존성은 모두 범위 고정(`latest` 금지). `@wiax/*`는 `^0.2.0`. 생성기는 생성 시 `@wiax/*` 범위를 `meta.packages` 값으로 덮어쓴다(메타데이터가 단일 기준).
- **package.json name**: 생성 결과에서 유효한 npm 이름이 되도록 `__DASH_SLUG__`를 쓴다(예: `"name": "__DASH_SLUG__-dashboard"` → `feed-dashboard`). 템플릿 상태에서도 pnpm install·build가 되어야 한다.
- **템플릿 로더 제외 목록**: `node_modules/`, `.svelte-kit/`, `build/`, `dist/`, `pnpm-lock.yaml`, `.env`·`.env.*`(단 `.env.example`은 포함). 로더는 템플릿 폴더에서 빌드해 본 흔적이 있어도 결과에 섞지 않는다.
- **텍스트/바이너리**: 바이너리 확장자(png, jpg, gif, ico, webp, woff, woff2 등)는 `Uint8Array`로 그대로, 나머지는 UTF-8 문자열로 읽고 토큰 4개만 치환. 줄 끝은 LF 유지.
- **템플릿 묶기**: `@wiax/starter-core`는 빌드 시 저장소 `templates/`를 패키지 안(`packages/starter-core/templates/`, gitignore)으로 복사해 `files`에 포함한다. `generate(req, meta)`는 지시서 시그니처 그대로 동작하고(기본: 묶인 템플릿), 시험·웹용으로 세 번째 인자 `options?: { templates?: TemplateSet; now?: Date }`를 받는다. `loadTemplates(dir)`가 파일 시스템 로더이고 `generate` 자체는 순수 함수.
- **조각 병합 출력 형식**: `.env.example`에는 기능별로 `# <설명>` 주석 + `KEY=` 줄을 파일 끝에 덧붙인다. README에는 파일 끝에 `## 켜진 기능` 절을 만들고 기능별 `### <이름>` + 문단을 덧붙인다(켜진 기능이 없으면 절을 만들지 않음). 마커 주석은 쓰지 않는다.
- **`.wiax/starter.json`**: `{ starterVersion, request: { name, slug, orgDb, features }, features(해석 후), generatedAt }` 순서, 2칸 들여쓰기 + 끝 줄바꿈. 결정성 비교에서 `generatedAt`만 예외.
- **기본 메타데이터**: `packages/starter-core/src/metadata.ts`. `starterVersion`은 starter-core 버전, `packages`는 `@wiax/dashboard-core`·`@wiax/dashboard-ui` → `^0.2.0`. 기능 7개(log, auth, db, crud, grid, batch-bigquery, batch-sheets) 모두 `available: false`. `crud.requires = ['auth', 'db']`. 준비 중 기능을 요청하면 검증 오류. `default: true`라도 `available: false`면 기본 선택에서 빠진다.
- **템플릿 묶기 변경 (2026-12-22 메인 승인)**: 폴더 복사 대신 빌드 시 `dist/templates.json` 단일 파일(`serializeTemplates` 형식 format 1, 바이너리 base64)로 묶는다. 이유: `pnpm pack`이 `.npmrc`·`.gitignore`를 빼고 하위 `.gitignore`를 적용함. 웹은 `@wiax/starter-core/templates.json` + `parseTemplateBundle()`로 주입. 진입점: Node용 `@wiax/starter-core`, 파일 시스템 없는 `@wiax/starter-core/pure`.
- **CLI**: 패키지 `@wiax/create-dashboard`, bin `create-dashboard`. `[dir] --name --slug --org-db --features --yes --force`. slug 기본값 = dir 이름, orgDb 기본값 = slug의 `-`→`_`. 파일만 쓰고 `pnpm install`은 하지 않는다(다음 할 일로 안내).

### 1-1 결과 (template-builder 보고, 2026-12-22)

- SvelteKit 3.6.0은 `$env/dynamic/private`가 없고 `src/env.ts`+`defineEnvVars` 방식이다. 템플릿은 이를 쓰지 않는다(조각 병합 불가). 서버 코드는 `process.env`를 읽고, `vite.config.ts`가 dev/build 때 `loadEnv`로 `.env`를 `process.env`에 넣는다(셸 값 우선). **기능 조각도 `.env.example`에 키를 덧붙이고 코드에서는 `process.env`로 읽는다.**
- `packageManager: pnpm@10.30.0`. 부서 CI·Docker는 `--frozen-lockfile` → 첫 `pnpm install` 뒤 lockfile 커밋(README 안내).
- 레지스트리 토큰 변수 `NPM_TOKEN`(CI: `$CI_JOB_TOKEN`, Docker: BuildKit secret `npm_token`).
- snapshot 기본 경로 `data/snapshot.json`. 예시 계약 `sample { month, target, actual }`, model 순수 함수 `achievement`·`summarize`·`series`.
- 템플릿에 `tsconfig.json` 추가(지시서 목록 밖, check에 필요). `CLAUDE.md`는 `AGENTS.md`와 같은 내용.

### 1-2·1-3 결과 (generator-engineer 보고, 2026-12-22, 메인 승인)

- 오류: `StarterValidationError { issues: {path,message}[] }`(웹 400 `{ error, issues }`용), `StarterGenerateError { code, details }`(code: dependency-conflict | forbidden-file | invalid-path | missing-template | invalid-template). 던지지 않는 `checkRequest`도 있음.
- `name`: 코드 포인트 1~40자, 앞뒤 공백·제어 문자·`< > { } " ' \` \ $` 금지(HTML·Svelte·JSON에 그대로 들어가므로).
- resolveFeatures: 메타데이터 순서로 기능+requires 묶음을 켜고, 이미 켜진 기능과 충돌하면 그 기능을 빼고 notice. 준비 중 기능에 기대면 검증 오류.
- 병합: `meta.packages`의 패키지는 충돌 검사 없이 메타 값으로 덮어씀. dependencies↔devDependencies 사이 버전 차이도 충돌. 조각이 더한 섹션은 키 정렬. `.env.example` 중복 키 생략. README 문단은 `readme` 없으면 FeatureDef `description`.
- 금지 검사 추가: tsv, xls, parquet, sqlite, db, pem, key, p12, pfx, `client_secret*`, `token.json`, 내용의 `"type":"service_account"`·`"private_key"`·`BEGIN PRIVATE KEY`·Chat 웹훅 주소, 대소문자만 다른 경로 겹침, 조각의 `.wiax/starter.json` 덮어쓰기.
- 로더: `.git/` 제외, 심볼릭 링크 무시, 기능 폴더에 `feature.json`·`files/` 외 파일이 있으면 오류. 토큰은 내용에서만 치환(경로는 안 함).
- **`STARTER_VERSION`은 `src/version.ts` 상수** — starter-core 버전을 올릴 때 함께 올린다(시험이 package.json과 일치 확인).
- CLI: `--yes`+`--name` 없음 → 이름=슬러그. dir 없으면 슬러그 폴더. `--force`는 같은 경로만 덮어씀. 종료 코드 0/1/취소 130. 다음 할 일에 `.env.example`→`.env` 복사 안내 추가. 질문 UI `@clack/prompts@^1.9.0`.
- starter-core 빌드는 저장소 `templates/`가 있어야 묶음. 없으면 경고만.

### 1단계 보안 점검 반영 결정 (메인, 2026-12-22)

- **name은 허용 목록 방식**: 한글(가-힣, 자모 포함 여부는 담당 판단으로 완성형만도 가능), 영문, 숫자, 공백(U+0020, 앞뒤 금지), `- _ . ( ) · &`만 허용. 1~40 코드 포인트. 줄 구분 문자(U+2028/2029/0085), C1, 양방향·폭 없는 문자, `*`·`/`는 자연히 거부된다(보안 M1·M2).
- 템플릿의 JS/TS 주석과 YAML 주석에 `__DASH_NAME__`을 넣지 않는다(이중 방어). 이름은 문자열 리터럴·마크다운·HTML 텍스트에만.
- core `DatasetError` 응답 메시지에 서버 경로·파일 내용을 넣지 않는다. 경로는 서버 로그(cause)에만. readFile·JSON.parse 실패는 일반 메시지의 DatasetError로 감싼다. 템플릿은 DatasetError가 아닌 오류에 고정 문구만 쓴다(보안 M3).
- 생성기 금지 검사·로더 제외·Windows 경로 검사·묶음 검증 강화(보안 L2~L5), CLI `--force`는 링크를 따라 쓰지 않는다(L1).
- 반영 결과(generator-engineer): name 허용 목록 `/^[가-힣A-Za-z0-9 \-_.()·&]+$/u`(완성형 한글만, 자모·이모지 거부, `NAME_ALLOWED_PATTERN`). 금지: `data/`·`logs/` 아래 전부, sql·dump·bak·jsonl·ndjson·log, 압축 파일(zip·gz·tgz·tar·7z·rar·bz2·xz), `.envrc`·`*.env`(허용은 정확히 `.env.example`), 토큰 패턴(npmrc 비변수 값, glpat-, ghp_, github_pat_, AIza, xox?-, slack 웹훅). 버전 범위는 semver 문자만(`file:`·`git+`·`workspace:`·`npm:`·태그 거부). `StarterGenerateError.summary`(경로 없는 요약) — **웹 응답에는 summary만 쓴다.** 실제 템플릿 스냅샷에 전 파일 sha256 해시 스냅샷 추가(템플릿을 바꾸면 `pnpm --filter @wiax/starter-core test -u`로 의도 확인 후 갱신).
- 재점검(2026-12-22): M1~M3·L1~L6 해결 확인. 새 낮음 N1~N5도 이 단계에서 고친다. **기능 조각·메타데이터의 버전 범위는 `^x.y.z`, `~x.y.z`, 정확 버전만 허용**(N2, `||`·`>=`·`x` 와일드카드 거부). CLI의 검사-쓰기 사이 TOCTOU는 로컬 CLI라 수용.
- **소스 폴더·파일 이름 규칙**: 생성기는 경로 어디든 `data/`·`logs/` 폴더(대소문자 무시)를 거부하고, 템플릿 `.dockerignore`도 `**/data`, `**/logs`, `**/*.csv` 등을 뺀다. 그래서 기능 조각과 부서 코드는 `data`·`logs`를 소스 폴더 이름으로 쓰지 않고, 시험용 csv 같은 데이터 확장자 파일을 소스에 두지 않는다.
- 생성기의 인증 값 검사(`_authToken`·`_auth`·`_password` 뒤 `=`/`:` + 비변수 값)는 모든 텍스트 파일에 적용된다. 기능 조각 코드에 `_password: string` 같은 표기를 쓰지 않는다(쓰면 생성 오류).
- 3단계 log로 넘김: 로그에 넣는 요청 값(예: `params.id`)은 `JSON.stringify` 등으로 줄 위조를 막는다.
- **미결(3단계 db에서 결정)**: `.sql` 전면 금지가 Drizzle 마이그레이션과 부딪친다. db 조각을 만들 때 마이그레이션 폴더(예: `drizzle/`)만 예외로 둘지 정한다.

### 1단계 검증 (2026-12-22)

- 검증 스크립트: `node scripts/verify/stage1.mjs [--docker] [--keep] [--skip-workspace]` (Docker 포함 약 12분). 이후 단계에서는 메인이 이 스크립트를 직접 실행해 재검증할 수 있다.
- 레지스트리가 없어 Docker 시험은 임시 사본의 Dockerfile에 `COPY vendor ./vendor`를 install 전에 넣어 tgz를 썼다(템플릿 Dockerfile은 그대로). dev 확인은 `vite dev --port 5199`(템플릿 dev 포트 5173 고정).
- 미확인: 실제 레지스트리 설치, Linux에서 스크립트 실행, 스크립트 정리 코드 수정분 재실행, GitLab CI 실제 실행, 대화형 CLI(TTY).

### 2단계 공유 계약 (메인 결정, 2026-12-22)

- **위치·형태**: `apps/starter`, 패키지 이름 `starter`(private, 워크스페이스 멤버). SvelteKit 3.6 + adapter-node, 버전은 `templates/base/package.json`과 같은 범위로 고정(`latest` 금지). 의존성: `@wiax/starter-core`·`@wiax/dashboard-ui`는 `workspace:*`. `#lib/*` 별칭(SvelteKit 3.6에 `$lib` 없음). 서버 코드는 `process.env`를 읽는다.
- **템플릿 주입**: 서버는 `@wiax/starter-core/templates.json`을 읽어 `parseTemplateBundle()`로 한 번 파싱해 두고 `generateFiles(req, meta, templates, now)`를 쓴다(adapter-node 번들 뒤에도 파일 시스템 상대 경로에 기대지 않도록). 웹은 생성 규칙을 다시 구현하지 않는다 — 검증·해석·병합·금지 검사는 모두 starter-core 함수 호출.
- **요청 쿼리(공유 링크·API 공통)**: `name`, `slug`, `orgDb`, `features`(쉼표 구분). `features` 쿼리가 **없으면** `defaultFeatures(meta)`(CLI와 같음), **있지만 비었으면** 기능 없음. 중복·앞뒤 공백 제거는 CLI의 `parseFeatureList`와 같은 규칙. 화면 선택값은 `history.replaceState`로 URL 쿼리에 반영하고, 링크로 열면 복원.
- **API**
  - `GET /api/metadata` → `StarterMetadata`(레지스트리 조회 반영 후).
  - `GET /api/preview?…` → `{ files: { path, size }[], features, notices }`. `files`는 `comparePaths` 순서, `size`는 UTF-8 바이트 수(바이너리는 바이트 길이). `features`는 해석 후 기능 목록.
  - `GET /api/preview?…&file=<경로>` → `{ path, size, binary, content }`(JSON, 바이너리는 `content: null`). 생성 결과에 없는 경로는 404 `{ error }`. 내용은 언제나 JSON 문자열로만 돌려준다(text/html 금지).
  - `GET /api/starter.zip?…` → `application/zip`, `Content-Disposition: attachment; filename="<slug>-dashboard.zip"`. 최상위 폴더 `<slug>-dashboard/` 하나. 항목은 `comparePaths` 순서, 모든 항목 시각은 고정 상수 `1980-01-01T00:00:00Z`(로컬 시간대 영향 없게), 권한 비트 고정. 같은 요청이면 `.wiax/starter.json`을 빼고 바이트가 같아야 한다.
  - `GET /health` → `200 text/plain` `ok`. 로그인 훅이 켜져도 항상 열림.
  - 검증 실패 → `400 { error, issues }`(`StarterValidationError.issues`). 생성 실패(`StarterGenerateError`) → `500 { error: summary }` — **`summary`만** 쓰고 경로·details는 응답에 넣지 않는다(서버 로그에만). 쿼리 값 하나가 지나치게 길면(예: 200자 초과) 검증 전에 400.
- **레지스트리 조회**: 환경 변수 `STARTER_REGISTRY_URL`(npm 레지스트리 기준 주소)·`STARTER_REGISTRY_TOKEN`(읽기 전용). URL이 없으면 조회하지 않고 메타데이터 고정 버전을 쓴다(기본값, 이 PC 시험도 이 상태). 있으면 `meta.packages`의 각 패키지 `dist-tags.latest`를 조회(시간 제한 약 3초, 결과 약 10분 캐시)해 `^x.y.z`(정확히 `^\d+\.\d+\.\d+`만 인정)로 덮어쓴다. 실패하면 고정 버전 + 한 줄 경고 로그(토큰·응답 본문 미포함). 토큰은 로그·응답·클라이언트 번들에 절대 나오지 않는다. ※ 웹 zip = CLI 결과는 조회가 꺼져 있거나 실패했을 때 성립(CLI는 메타데이터 고정 버전).
- **생성 로그**: zip 내려받기마다 stdout 한 줄 JSON `{"ts","event":"starter.generate","slug","features"}`. 이름·IP·사용자 정보·User-Agent는 넣지 않는다. 미리보기는 로그하지 않는다.
- **화면**: 지시서 2단계 "화면" 그대로(왼쪽 입력·기능 목록[설명, requires 안내, 준비 중 표시], 오른쪽 파일 트리 미리보기+파일 내용, 아래 zip 받기·CLI 명령 복사·공유 링크 복사, 자동 변경 이유 `role="status"`). `@wiax/dashboard-ui` 스타일 사용. 입력 오류는 서버 `issues`를 필드 옆에 보여 준다. 준비 중 기능은 선택 불가.
- **CLI 명령 형식** (보안 M1·L5 반영 수정): `pnpm create @wiax/dashboard <slug> --name "<name>" --slug <slug> --org-db <orgDb> --features=<a,b> --yes`. 기능이 없으면 `--features=`. 이 명령으로 CLI를 실행한 결과가 같은 쿼리의 웹 zip과 같아야 한다.
- **로그인 연결 지점**: `src/hooks.server.ts`에 인증 훅 자리(`#lib/server/auth.ts`)를 만들고 `STARTER_AUTH` 환경 변수가 `google`일 때만 켠다(2단계에서는 켜면 "아직 연결되지 않음"으로 503, 기본 꺼짐). `/health`는 예외. 실제 연결은 3단계 auth 후.
- **배포**: 2단계에서는 `pnpm --filter starter build` → `node build`(adapter-node)로 동작까지. Dockerfile·Nginx·CI 연결은 2단계 완료 시 사용자에게 배포 대상을 확인한 뒤 정한다.
- **완료 기준 검증**: `scripts/verify/stage2.mjs` — 빌드된 서버를 띄워 여러 요청(기본, 기능 없음, 한글·특수문자 이름)에 대해 웹 zip을 풀어 같은 요청의 CLI(빌드된 `create-dashboard`) 결과와 파일 목록·내용 비교(`.wiax/starter.json`의 generatedAt만 예외), 같은 요청 zip 두 번 결정성, API 응답 형식·400·404·health, 생성 로그 형식.

### 2단계 결과 (starter-web 보고, 2026-12-22, 메인 승인)

- 구현: check 0오류, test 41개, build, curl 점검, 웹 zip↔CLI 수동 diff(`generatedAt`만 다름), `pnpm check` 통과. 브라우저 실제 조작은 미확인.
- **배포 경로 `/starter/` 승인**(지시서 8장 기본안): `paths.base` 기본 `/starter`, `BASE_PATH`로 덮어씀(빈 값이면 루트). API·health는 `/starter/api/...`, `/starter/health`. dev 포트 5180.
- 템플릿 묶음은 `templates.json?raw` + `ssr.noExternal`(starter-core·ui)로 서버 번들에 포함. 실행 시 외부 패키지는 `fflate`(^0.8.4)뿐.
- zip: fflate `zipSync`, deflate 6, Unix 0o100644, 파일 항목만(폴더 항목 없음), DOS 시각은 로컬 `new Date(1980,0,1)`로 시간대 무관 같은 바이트(TZ 3종 시험).
- 레지스트리 경고 로그: `{"ts","event":"starter.registry","level":"warn","package","reason":"timeout|network|http|invalid-json|invalid-version","status?","fallback":"metadata"}`. 캐시 성공 10분·실패 1분.
- API의 `orgDb` 쿼리가 없으면 400(기본값 채우기는 화면에서만). 모든 API 응답 `cache-control: no-store`, `nosniff`.
- **기능 목록 파싱 통일(메인 결정)**: CLI `parseFeatureList`는 중복 제거를 안 했음 → starter-core에 `parseFeatureList`(trim·빈 값 제거·중복 제거, 처음 순서 유지)를 두고 웹·CLI가 함께 쓴다.

### 2단계 보안 점검 반영 결정 (메인, 2026-12-22)

점검 결과 높음 0, 중간 1, 낮음 5. 계약 위반 없음.
- **M1 → CLI 명령의 name은 큰따옴표** `--name "<name>"` (계약 수정). 작은따옴표는 cmd.exe에서 따옴표가 아니어서 `&`로 명령 주입이 됨(재현됨). name 허용 목록에 `$`·백틱·`\`·`!`·`"`·`%`가 없어 bash·PowerShell·cmd 모두 안전. 허용 목록은 그대로 둔다.
- **L5 → 빈 기능 목록은 `--features=`** (계약 수정). PowerShell이 `.cmd` 셈에 빈 인자 `''`를 버림. 기능이 있으면 `--features=a,b`로 통일.
- L1: `cliCommand`는 starter-core의 `NAME_ALLOWED_PATTERN`·`SLUG_PATTERN`·`ORG_DB_PATTERN`·기능 id 패턴으로 다시 검사하고, 화면의 명령은 마지막으로 성공한 미리보기의 요청 값으로만 만든다.
- L2: `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `/health` 포함 모든 응답에 nosniff. SvelteKit `csp`(mode auto, default-src self, object-src none, base-uri self, frame-ancestors none)는 화면이 깨지지 않으면 적용.
- L3: 요청 빈도 제한은 배포 단계(Nginx `limit_req`)에서. 2단계에서는 코드 변경 없음.
- L4: 레지스트리 토큰이 있으면 `https:` 주소만 허용(아니면 조회 끄고 경고 로그), fetch `redirect: 'error'`.
- 웹의 `parseFeatureList`도 starter-core 공용 함수로 바꾼다(클라이언트 번들에 zod가 크게 끌려 들어오면 보고).
- 참고(미수정): 여러 필드 오류가 함께 있으면 issues에 features 항목이 빠지는 starter-core 동작 — 3단계에서 기능이 열릴 때 다시 본다.

- 반영 결과(starter-web, 2026-12-22): M1·L1·L2·L4·L5·공용 parseFeatureList 완료. check 통과, test 44개, build, 헤더 curl, 새 명령 형식으로 웹 zip↔CLI diff(`generatedAt`만 다름). CSP: `default-src 'self'; img-src 'self' data:; object-src 'none'; script-src 'self' +nonce; style-src 'self' +nonce; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`(mode auto, `vite.config.ts`). 레지스트리 경고 이유 코드에 `insecure-url`·`invalid-url`(조회 꺼짐, `lookup:"disabled"`) 추가. 화면은 입력이 바뀌면 새 미리보기가 오기 전까지 zip·CLI 복사 비활성.
- **zod 클라이언트 번들 수용(메인)**: L1 재검사 패턴이 `schema.ts`에 있어 zod가 클라이언트에 들어감(JS gzip 44.9KB→69.3KB). 사내 도구라 수용. 줄이려면 나중에 starter-core에 zod 없는 `patterns` 모듈을 분리(낮은 우선순위, 남은 문제에 기록).

### 2단계 검증 (2026-12-22)

- 검증 스크립트: `node scripts/verify/stage2.mjs [--skip-build] [--skip-workspace] [--keep]`. 서버는 빈 포트·`HOST=127.0.0.1`, `STARTER_REGISTRY_URL`·`STARTER_AUTH`·`BASE_PATH` 비움.
- 웹 zip = CLI(웹이 보여 주는 명령 그대로, 셸 없이 spawn): 기본(features 없음), `features=`, 한글 이름, `Sales & Ops (KR)·영업.팀_1` 모두 28개 파일 동일(`generatedAt`만 다름). 준비 중 기능 요청은 웹 400·CLI exit 1. 결정성, 생성 로그 9건 정확, 보안 헤더·CSP, 워크스페이스 check·test 통과.
- 미확인: 브라우저 UI·CSP 실제 적용, 실제 레지스트리, `STARTER_AUTH=google` 503(앱 단위 시험·보안 점검 curl로만), Docker·Nginx, Linux, 기능이 켜진 조합(3단계에서 stage2.mjs에 케이스 추가 필요).
- 참고: `file=.wiax/starter.json` 내용은 호출마다 `generatedAt`이 다르다(결함 아님).

## 남은 문제

- ~~core `DatasetError` 절대 경로 노출~~ → 보안 M3로 수정(2026-12-22): 응답 메시지에 경로·내용·값 없음, 원래 오류는 `error.cause`(`{ path, error }`, 계약 위반은 ZodError). 파일 없음·읽기 실패 503, JSON 깨짐·최상위 비객체 502. `num` 메시지는 값 제외. changeset `dataset-error-no-leak`(core patch).
- 앱이 `error.cause`를 서버 로그로 남기는 것은 앱 쪽 `handleError`/로깅 몫(3단계 log 기능에서 다룸). `apps/feed`(참조용)는 DatasetError가 아닌 오류 문구를 고정하지 않은 채로 둔다.

- 스타터 웹 자체의 배포 대상(GitLab 인프라의 Docker·Nginx인지)과 CI 연결: 2단계 완료 — 사용자 확인 대기.
- 스타터 웹 화면의 브라우저 확인(CSP 아래 입력·미리보기·복사): 사용자 확인 대기.
- 레지스트리 실제 주소: 준비되면 반영.
- (낮음) 스타터 웹 클라이언트 번들의 zod: starter-core 패턴 상수를 zod 없는 모듈로 분리하면 약 24KB(gzip) 감소.
- 스타터 웹 요청 빈도 제한(보안 L3): 배포 시 Nginx `limit_req`.
