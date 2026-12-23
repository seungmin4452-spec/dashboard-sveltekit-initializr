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
| 3. 기능 조각 (log, auth, db, crud, grid, batch-*) | 완료 (2026-12-23) | stage3.mjs: 첫 전체 143/151(실패 8 = 스크립트·낡은 기대값), 수정 후 부분 재실행 CI 52/52·full 실행 50/50·stage2 72/72, 제품 실패 0. security 높음 0·중간 3→수정 | 생성 행렬 9조합 install/check/build/test, 전체 조합 Docker 이미지 healthy. 스타터 웹 Google 로그인 연결 |
| 4. Claude 스킬·CLI 확장 | 설계 확정·지시서 반영 (2026-12-23) | - | `docs/skill-design.md`. 4-1은 3단계·스타터 CI 검증 통과 뒤, 4-4는 릴리스 2개 이후 |
| 5. 스타터 CI | 완료 (2026-12-23) | GitHub Actions 첫 실행 run 51246795772 전체 success(12작업, 약 2분 30초), Linux에서 db·auth·batch Postgres 시험 실제 통과 | 브랜치 보호 필수 검사 `Starter CI result` 지정은 사용자 |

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

### 3단계 공유 계약 (메인 결정, 2026-12-23)

진행: `/stage 3`(기능 id 없음) → 3단계 전체. 순서: 공통 정비(3-0) → `log`·`db`·`grid`(소스 작업 병렬, 종단 시험은 하나씩) → `auth` → 스타터 웹 로그인 연결 → `crud` → `batch-bigquery`·`batch-sheets` → 보안 점검 → 검증.

**3-0. 공통 정비 (조각끼리 파일이 겹치지 않게)**
- **hooks 확장 지점(base)**: `src/hooks.server.ts`는 base의 압축 훅을 유지하고, `import.meta.glob('./lib/server/hooks/*.ts', { eager: true })`(`*.test.ts` 제외)로 모듈을 모아 **파일 이름 순**으로 합친다. 각 모듈은 `handle?: Handle`, `handleError?: HandleServerError`, `init?: ServerInit`를 선택적으로 내보낸다. `handle = sequence(압축, ...기능 handle)`(압축이 가장 바깥). `handleError`는 순서대로 모두 호출하고 처음으로 값을 돌려준 것을 쓴다. `init`은 순서대로 모두 await. 모듈이 없으면 지금과 동작이 같아야 한다.
- **클라이언트 hooks(base 추가)**: `src/hooks.client.ts`가 `./lib/client/hooks/*.ts`의 `handleError`를 같은 방식으로 합친다(없으면 아무것도 안 함).
- **메뉴 확장 지점(base)**: `src/lib/nav/*.ts`가 `export default { label: string; path: string; order: number }`를 내보내면 `+layout.svelte`가 `order` 순으로 링크를 보여 준다(`path`는 앱 내부 경로, base 경로는 레이아웃이 붙임). 항목이 없으면 메뉴를 그리지 않는다(지금 화면과 같음).
- **기능 파일 이름 규칙**: 기능 조각은 새 파일만 더한다. hooks 파일 이름은 `src/lib/server/hooks/<두자리>-<id>.ts`(log `10`, auth `20`, 나머지는 필요 시 메인 배정), 클라이언트 `src/lib/client/hooks/<두자리>-<id>.ts`, 메뉴 `src/lib/nav/<id>.ts`. **base 파일 덮어쓰기는 허용 목록만**: `db` → `.gitlab-ci.yml`(마이그레이션 작업 추가), `batch-*` → `Dockerfile`(필요할 때만, 두 batch 조각은 같은 내용). 그 밖의 덮어쓰기가 필요하면 메인에 보고하고 멈춘다.
- **조각끼리 같은 경로**: 켜진 두 조각이 같은 경로에 **다른 내용**을 쓰면 생성 오류(`dependency-conflict` 코드 재사용, summary에 경로 없음). 같은 내용이면 허용(batch 공용 파일).
- **feature.json `scripts`**: `scripts?: Record<string,string>` 추가. package.json `scripts`에 병합. base나 다른 조각에 같은 키가 다른 값으로 있으면 생성 오류(`dependency-conflict`), 같은 값이면 허용. 값 검사: 빈 문자열 금지, 줄바꿈 금지.
- **Drizzle 예외(1단계 미결 해소)**: 루트 `drizzle/` 바로 아래 `*.sql`과 `drizzle/meta/` 바로 아래 `*.json`(`_journal.json`, `*_snapshot.json`)만 데이터 파일 검사에서 예외. 내용 검사(키·토큰·웹훅)는 그대로 적용. 다른 위치의 `.sql`은 계속 금지.
- **메타데이터**: `auth.requires = ['db']`(auth 세션·역할 테이블은 db 조각의 Drizzle `auth` 스키마·마이그레이션에 둔다. 마이그레이션 경로를 하나로). `crud.requires = ['auth','db']` 그대로. 새 패키지는 `meta.packages`에 추가.

**새 패키지 공통**
- 이름·경로: `@wiax/dashboard-log`(`packages/log`), `@wiax/dashboard-auth`(`packages/auth`), `@wiax/dashboard-db`(`packages/db`). 배포 형태는 core와 같음(tsc → dist + .d.ts, exports·files `dist`, publishConfig 자리 주소, Changesets). 첫 버전 `0.1.0`, 템플릿·메타데이터 범위 `^0.1.0`.
- 서버 전용 코드는 서버 진입점(예: `@wiax/dashboard-log/server`)에, 브라우저에서 쓰는 것은 별도 진입점에.
- 기능 조각의 코드는 `process.env`로 환경 값을 읽는다. `data`·`logs` 폴더 이름과 데이터 확장자 파일을 소스에 두지 않는다. `_password:` 같은 표기 금지(생성기 인증 값 검사).
- 외부 서비스(OAuth, BigQuery, Sheets, Chat 웹훅)는 시험에서 모의. Postgres는 Docker 컨테이너로 실제 시험 가능(데몬이 꺼져 있으면 그 시험은 건너뛰고 보고).

### 3-0 생성기 결과 (generator-engineer, 2026-12-23, 메인 승인)

- feature.json `scripts`: 키 `/^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/`(예약 키 금지), 값은 한 줄·제어 문자 없음·1000자 이하. 병합 시 base 순서 유지, 더한 키는 뒤에 이름순. 같은 키·다른 값은 `dependency-conflict`. 조각 scripts 값은 토큰 치환 안 함.
- 조각끼리 같은 경로: 토큰 치환 뒤 바이트 동일이면 허용, 다르면 `dependency-conflict`(summary에 경로 없음). base 덮어쓰기는 허용(허용 목록은 리뷰로 관리).
- Drizzle 예외: 소문자 정확히 `drizzle/<파일>.sql`, `drizzle/meta/<파일>.json`만(`isDrizzleMigrationPath`), 데이터 확장자·snapshot 검사에서만 빠짐.
- `auth.requires = ['db']`. `meta.packages` 덮어쓰기는 package.json에 있는 패키지에만 적용 → 새 `@wiax/dashboard-{log,auth,db}`는 **각 기능을 열 때** feature-builder가 `metadata.ts`·`metadata.test.ts`에 추가(웹 `/api/metadata`·레지스트리 조회에 미배포 패키지가 미리 나오지 않게).
- `checkRequest`가 모든 필드 issues를 함께 반환(2단계 참고 미결 해소).
- 실제 템플릿 스냅샷은 3-0 템플릿 확정 후 메인이 `-u`로 갱신(131/131 통과, starter-core 재빌드: base 30파일).

### 3-0 템플릿 결과 (template-builder, 2026-12-23, 메인 승인)

- 합치기 규칙은 `src/lib/extensions.ts`(`ordered`, `firstResult`, `inOrder`, `navItems`, `NavItem`), 시험 `extensions.test.ts`. **기능 조각은 이 파일과 `hooks.server.ts`·`hooks.client.ts`·`+layout.svelte`를 덮어쓰지 않는다.**
- glob은 `*.test.ts`를 제외한다. 기능 조각은 hooks·nav 폴더에 시험 파일은 둬도 되지만 그 밖의 일반 모듈은 두지 않는다(모두 hooks·메뉴 모듈로 import됨). 도우미 코드는 `src/lib/server/<id>/` 등 다른 곳에.
- 순서: 파일 이름 코드 단위 정렬. `handle = sequence(compress, ...)`(없으면 compress). `handleError`·`init`: 없으면 `undefined` export(SvelteKit 기본). 있으면 모두 순서대로 호출, 처음 정의된 값 사용. 모두 `undefined`면 SvelteKit 기본 콘솔 로그가 꺼진다 → **서버 오류 기록은 log(10번) `handleError`가 맡는다.**
- 메뉴 `path`는 앱 내부 경로(`resolve(path as Path)`), 같은 order면 파일 이름 순, 홈 링크 자동 없음. SSR 링크는 상대 경로라 `{#key page.url.pathname}`로 다시 그림.
- 확인: 토큰 사본·feed 값 사본·가짜 모듈 사본 install/check/test/build, `node build` curl(헤더 순서, br 압축, handleError, 메뉴 순서). 미확인: 브라우저 이동 후 메뉴, 클라이언트 handleError 실제 호출, Docker.
### 3 log 결과 (feature-builder, 2026-12-23, 메인 승인)

- `@wiax/dashboard-log@0.1.0`, 진입점 `/server`(`createLogger`, `createHandle`, `createHandleError`, `createClientErrorEndpoint`, `errorFields`, `redact` 등)·`/client`(`createClientLogger`). 실행 의존성 없음(kit은 optional peer, 타입만).
- 조각: `src/lib/server/log.ts`(앱 `logger`, `#lib/server/log.ts`), `src/lib/server/hooks/10-log.ts`, `src/lib/client/hooks/10-log.ts`, `src/routes/api/client-errors/+server.ts`(POST, 같은 출처·크기·빈도 제한). env: `CHAT_WEBHOOK_URL`, `LOG_DIR`(기본 logs, 쓰기 실패 시 콘솔만), `APP_SERVICE`.
- 로그 줄은 팀 한 줄 텍스트(JSON 아님), 값은 JSON 문자열 이스케이프로 줄 위조 방지, info 이상만 파일, 14일 보관, error 이상 알림·10분 중복 억제. cause(서버 경로)는 파일·콘솔에만, 응답·알림에는 없음.
- **사용자 식별 규약**: `event.locals.user = { id, role }`(문자열). 이메일은 로그에 남기지 않음 → auth가 이 모양으로 locals를 채운다. auth가 모든 경로를 막을 때 `POST /api/client-errors`는 허용 목록에 넣는다.
- feature.json의 env 설명·readme에는 토큰이 치환되지 않으므로 자리표시자를 쓰지 않는다(조각 공통).
- 확인: log check·test(52)·build·pack(dist·package.json만), starter-core 131·묶음 "기능 조각 1개", 종단(`--features=log` 생성 → tgz 설치 → install·check·build·test → `node build` curl: 503 한 줄, 중복 억제, cause는 파일에만, 수집 라우트 204/403/413/400/429, 비밀 문자열 0건). 미확인: 브라우저 전송, Docker 안 쓰기 실패 대체, 실제 Chat, Linux.
- 메인 조치(2026-12-23): log를 열어 깨진 시험 2곳 수정(create-dashboard `cli.test.ts` 질문형 2건, starter `registry.test.ts` packages 개수) → create-dashboard 20+1건너뜀, starter 44 통과.
- **새 패키지 첫 배포 정책(메인 결정)**: 새 패키지는 package.json에 `0.1.0`으로 두고 **첫 배포용 changeset을 만들지 않는다**(patch changeset이면 0.1.1이 됨). 이후 변경부터 changeset. → `.changeset/dashboard-log-initial.md` 삭제.
- **base 후속(메인 결정)**: (1) base 라우트가 DatasetError를 잡아 응답으로 바꿀 때 `event.locals.datasetError = e`로 남긴다(`App.Locals.datasetError?: unknown`). log `createHandle`은 응답 뒤 이 값이 있으면 `errorFields`(cause 포함)로 남긴다. (2) base Dockerfile 최종 단계에 `/app/logs`를 만들고 `node` 소유로(볼륨 없이도 쓰기 가능).

- base 후속 반영(2026-12-23): template-builder가 `App.Locals.datasetError`·라우트 2곳·Dockerfile `/app/logs` 반영. log `createHandle`·`createHandleError`(app·framework 5xx)가 `locals.datasetError`의 오류·cause를 같은 줄에 붙임(log 시험 56). 스냅샷 갱신(starter-core 131 통과). 실행 확인(check·build·종단 cause_path)은 최종 검증에서.
- db 위임 시 계약(메인): `@wiax/dashboard-db`가 공용 `auth`(users·sessions) / `audit` 테이블과 staging·mart·app `pgSchema`를 정의. auth·crud는 이 패키지를 쓴다.

### 3 db 결과 (feature-builder, 2026-12-23, 메인 승인)

- `@wiax/dashboard-db@0.1.0`, 진입점 `.`(`createDatabase`, `postgresSource`, `recordAudit`, 오류 도우미 `safeDbError`·`unwrapDbError`·`redactConnection`…)·`/schema`(staging·mart·app·auth·audit `pgSchema`, `users`·`sessions`·`auditEvents`, `ROLES`)·`/migrate`(`runMigrations`, advisory lock), bin `wiax-db-migrate`(`.env` 읽음, 출력에 연결 정보 없음). pg ^8.23.1 + drizzle-orm ^0.45.4(둘 다 peer, 조각이 앱 dependencies에 넣음). **core에 의존하지 않고 `postgresSource({ DatasetError })`로 주입**(peer면 Changesets가 core minor 때 major로 올리고, 일반 의존이면 instanceof가 깨짐). drizzle-kit이 CJS require로 읽어서 exports에 `default` 조건 필요.
- 테이블: `auth.users`(id uuid, email 소문자 CHECK·UNIQUE, name, google_sub UNIQUE, role `user|admin` 기본 user, created_at, last_login_at), `auth.sessions`(id=토큰 해시 text, user_id FK cascade, expires_at, created_at, last_seen_at), `audit.events`(id identity, at, actor_id text, action, entity, entity_id, before/after jsonb). 예시 `staging.sample`·`mart.sample`·`app.kpi_targets`(month PK, target, note, version, updated_at, updated_by).
- **마이그레이션은 db 조각 하나뿐**: 다른 기능은 `drizzle/`을 더하지 않는다(`_journal.json` 경로 충돌). crud·batch가 쓸 테이블은 이미 첫 마이그레이션에 있음. 새 마이그레이션도 `CREATE SCHEMA IF NOT EXISTS`로 손질(조각 시험이 확인).
- Drizzle 쿼리 오류 메시지에 매개변수 값이 들어가므로 로그에는 `database.describe(e)`를 쓴다(crud 주의).
- 조각: `src/lib/server/db/{index,schema,source,migrations.test}.ts`, `drizzle.config.ts`, `drizzle/0000_init.sql`·`meta/*`. scripts `db:generate`·`db:migrate`. base 덮어쓰기는 `.gitlab-ci.yml`만(`migrate` 작업: needs docker, 기본 브랜치, resource_group, DATABASE_URL 없으면 실패; stages에 migrate·deploy). **base `.gitlab-ci.yml`을 바꾸면 db 조각 사본도 같이 고친다**(verifier 점검 후보). 이미지에는 `drizzle/` 없음(CI 체크아웃에서 실행) → `.dockerignore` 충돌 없음.
- 확인: db check·test 32(Docker 7 실제), pack, starter-core 131·"기능 조각 2개", create-dashboard 시험 기대값 1곳 수정(20+1), starter 44, 종단(`db` 생성·설치·check·build·test 13, `db:generate` 변경 없음, 빈 DB `db:migrate` 1회차 1개·2회차 0개, 비밀번호 미노출, `node build` health, martSource 연결 200/503), `log,db` 생성 충돌 없음. 미확인: GitLab CI 실행, Docker 이미지, SIGTERM 풀 닫기, `log,db` 설치·빌드, Linux.

### 3 grid 결과 (feature-builder, 2026-12-23, 메인 승인)

- `@wiax/dashboard-grid@0.1.0`(packages/grid, ui와 같은 svelte-package 배포). 진입점 `./Grid.svelte`(rows·columns·caption 필수, pageSize 기본 10, sort, search, empty, noMatch, rowKey), `./grid`(GridColumn `{key, header, type, format, cellClass, sortable, searchable, align}`와 순수 함수).
- TanStack v9 stable(9.3.7) `@tanstack/svelte-table`이 Svelte 5 runes 지원 → 그대로 사용, svelte-table·table-core 정확 버전 `9.3.7` 고정. 앱 package.json에는 TanStack 불필요.
- **ui에 의존하지 않음**(db가 core를 피한 것과 같은 이유). 숫자 형식은 열 `format`으로 받고 예시가 ui `fmt`를 넘김.
- 조각: `src/routes/grid/+page.server.ts`·`+page.svelte`(sample → summarize, 열 5개), `src/lib/nav/grid.ts`(표, order 50). env·scripts 없음.
- 확인: grid check·test 18·build·pack, starter-core 131·"기능 조각 3개", create-dashboard 기대값 1곳 수정(20+1), starter 44, 종단(`grid` 설치·check·build·test, curl SSR 표·aria-sort·메뉴, 헤드리스 Chrome 정렬·페이지·검색·콘솔 오류 없음), `log,db,grid` 생성 충돌 없음. 미확인: 3개 조합 설치·빌드, Docker, 화면 낭독기, Linux.
- **base 후속(메인 결정)**: 메뉴 항목이 하나라도 있으면 레이아웃이 맨 앞에 홈 링크(`/`)를 자동으로 붙인다(항목이 없으면 지금처럼 메뉴 없음). base favicon 404 해소(작은 `static/favicon.svg` + `app.html` 링크).

- base 후속 반영(template-builder, 2026-12-23): `withHome`(항목이 있을 때만 맨 앞 홈, `/` 중복 없음), `static/favicon.svg` + `app.html` link. 임시 폴더(feed 값·토큰 사본) install·check·test 13·build, curl로 홈+데모 메뉴·nav 없음·`/feed/favicon.svg` 200. **이전 base 수정(`locals.datasetError`)도 check·build 통과로 확인.** Dockerfile `/app/logs`는 Docker 미빌드. 템플릿 `@wiax/core·ui ^0.2.0` vs 워크스페이스 0.1.0은 의도(첫 배포 0.2.0). 메인이 스냅샷 갱신.

### 3 auth 위임 계약 (메인, 2026-12-23)

- `@wiax/dashboard-auth@0.1.0`(`packages/auth`, 서버 전용). Google OAuth 직접 연동(authorization code + PKCE + state, ID 토큰은 Google JWKS로 서명·aud·iss·exp 검증 또는 동등한 검증), `email_verified` 필수, `ALLOWED_DOMAIN`(hd 클레임과 이메일 도메인 모두 확인, 쉼표로 여러 개 허용 여부는 담당 판단), `ADMIN_EMAILS`(쉼표, 대소문자 무시)에 있으면 로그인 때 admin 부여(목록에서 빠져도 자동 강등은 하지 않음 — 담당이 다르게 판단하면 보고).
- 세션: 무작위 토큰 쿠키(httpOnly, Secure(로컬 http 예외), SameSite=Lax, path=base), DB에는 sha256 해시만. 만료·갱신 정책은 담당 결정 후 보고. **저장소 주입식**: db 패키지에 의존하지 않고 `drizzle db + users/sessions 테이블`을 받는 Postgres 저장소와, 스타터 웹용 메모리 저장소(DB 없는 단일 인스턴스) 두 가지.
- `event.locals.user = { id, role, email?, name? }`(log 규약: id·role 문자열). 보호 기본: 모든 경로 로그인 필요, 예외 `/login*`, `/health`, `/api/client-errors`, 정적 자산. API는 401 JSON, 화면은 로그인으로 이동(돌아갈 경로는 같은 앱 상대 경로만).
- 조각: `src/lib/server/hooks/20-auth.ts`, `/login`, 콜백 라우트, `/logout`(POST + 확인 화면), `/admin`(admin만, 사용자 목록·역할 변경 정도, 역할 변경은 `recordAudit`), 메뉴 항목은 담당 판단. env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL`, `ALLOWED_DOMAIN`, `ADMIN_EMAILS`(+ 리디렉트 주소용 `ORIGIN` 안내). 새 마이그레이션 금지(db 조각의 auth 테이블 사용).

### 3 auth 결과 (feature-builder, 2026-12-23, 메인 승인)

- `@wiax/dashboard-auth@0.1.0`: 진입점 `.`(`createAuth` → handle·startLogin·callback·logout·changeRole·listUsers…, `memoryStore`, 도우미)·`./postgres`(`postgresStore({ db, users, sessions })` 주입식). jose ^6.3.1, kit·drizzle은 선택 peer, db 패키지 비의존.
- 정책: 세션 7일 미사용·30일 상한·1시간 간격 연장, 역할은 요청마다 DB에서. 임시 값(state·nonce·PKCE·redirectTo)은 HMAC 서명 쿠키(GOOGLE_CLIENT_SECRET에서 HKDF, 10분). ID 토큰 RS256·iss·aud·exp·nonce, `email_verified === true`, hd·이메일 도메인 **둘 다** 허용 목록. `ALLOWED_DOMAIN` 쉼표 여러 개, 비면 로그인 불가(fail closed). ADMIN_EMAILS 부여·자동 강등 없음, 자기 강등 금지. 같은 이메일에 새 sub → 행 인수·역할 user·세션 삭제. 쿠키 `<slug>-session`, Secure는 https일 때.
- 보호: 공개 `/login`·`/health`·`/api/client-errors`·`/_app`. 비로그인 GET 화면 302 `/login?redirectTo=`, API·비GET 401 JSON, `/admin` user 403, 저장소 오류 시 보호 경로 503.
- 조각: `src/lib/server/auth/{index.ts,locals.d.ts}`, `hooks/20-auth.ts`, `nav/auth.ts`(로그아웃=내 계정, order 90), `/login`·`/login/google`·`/login/google/callback`·`/logout`·`/admin`(역할 변경 + 같은 트랜잭션 recordAudit). 관리 링크는 내 계정 화면에서 admin에게만.
- base 경로는 `new URL(resolve('/'), event.url).pathname`(kit 3에 `base` 없음). Svelte 최신은 `use:enhance` 대신 `{@attach enhance()}`(조각 공통).
- 확인: auth 시험 72(모의 Google, Docker Postgres 실제), pack, starter-core 조각 4개, create-dashboard 기대값 2곳·starter 1곳 수정(20+1, 44), `auth`·`log,auth,grid` 생성 충돌 없음(db 자동 notice). 종단은 install·check까지만, 나머지는 최종 검증. 미확인: 실제 Google 로그인(사용자), 브라우저, Docker 이미지.
- 스타터 웹 연결 준비: 메인이 `apps/starter`에 `@wiax/dashboard-auth: workspace:*` 추가·install.


### 스타터 웹 로그인 연결 결과 (starter-web, 2026-12-23, 메인 승인)

- `STARTER_AUTH=google`일 때만 켜짐(기본 꺼짐, 꺼지면 로그인 라우트 404). `createAuth` + `memoryStore()`(단일 인스턴스, 재시작 시 재로그인). 쿠키 `starter-session`, 공개 `/login`·`/health`·`/_app`, `adminPaths: []`, API 401 JSON, 화면 302 `/starter/login?redirectTo=`.
- fail closed: 켰는데 `GOOGLE_CLIENT_ID`/`SECRET` 없음, `ALLOWED_DOMAIN` 없음·무효, `ORIGIN` 무효 → 보호 경로 503, `/login`은 "설정되지 않음", 로그에는 빠진 키 이름만.
- 로그아웃은 `/`의 `POST ?/logout`. 헤더에 이름(이메일은 화면에만). auth 로그 `{"event":"starter.auth",…}`는 id·역할·이유 코드만, `starter.generate` 변경 없음.
- 훅 순서 보안 헤더 → 로그인 → 라우트(`security.ts` `composeHandle`). CSP는 302에 붙지 않고 로그인 버튼은 링크라 Google 이동과 충돌 없음. `ssr.noExternal`에 auth·jose 추가(실행 외부 패키지는 fflate뿐). `vite.config.ts`가 dev·build 때 `.env` 로드(test 제외), `apps/starter/.env.example` 추가.
- 확인: check, test 53, build, `node build` 세 설정 curl(꺼짐·키 없음·가짜 키: health 200, 503, 302, 401, Google 302 S256·hd·redirect_uri, state 거부, 다른 Origin 로그아웃 403). 미확인: 실제 Google 로그인(사용자), 브라우저, Docker.
- 사용자 확인 방법: Google 콘솔 리디렉트 URI `http://localhost:5180/starter/login/google/callback`, `apps/starter/.env`에 `STARTER_AUTH=google`·`GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`·`ALLOWED_DOMAIN`(·`ADMIN_EMAILS`), `pnpm --filter starter dev`.

### 3 crud 결과 (feature-builder, 2026-12-23, 메인 승인)

- 새 패키지 없음(auth·db 사용). `sveltekit-superforms ^3.1.0`(stable, peer kit ^2.12||^3, svelte ^5.56.4, zod ^4) + `zod4`/`zod4Client` 어댑터.
- 조각: `src/lib/crud/{targets.ts,targets.test.ts,superforms.d.ts}`, `src/lib/server/crud/targets.ts`(listTargets·getTarget·saveTarget), `src/routes/targets/+page.{server.ts,svelte}`, `src/lib/nav/crud.ts`(목표 입력, order 60). env·scripts·마이그레이션 없음.
- 역할: 보기 로그인 전원, 저장 admin만(`EDIT_ROLES`, 서버 403 재확인, readme에 여는 법).
- 저장: 한 트랜잭션에서 FOR UPDATE → 버전 비교 → `UPDATE … WHERE month=? AND version=?`(version+1) 또는 INSERT ON CONFLICT DO NOTHING → 0행이면 409 "다른 사람이 먼저 고쳤습니다" → 같은 tx `recordAudit`. 성공 후 `dashboard.invalidate('sample')`. DB 오류 `[crud]` + `database.describe`, 응답 일반 문구.
- 확인: starter-core 143·"기능 조각 5개"(스냅샷 변화 없음), create-dashboard 20+1(기대값 2곳), starter 53(기대값 1곳), CLI 생성 `crud`·`log,crud,grid` 충돌 없음, 조각 순수 함수 20·tsc strict(스크래치). 미확인: 라우트 svelte-check, 생성 앱 install·build·test, 실제 DB·브라우저.
- **메인 결정**: auth 조각의 `{@attach enhance()}`는 kit 3.7.0부터 → **base `@sveltejs/kit` 하한을 `^3.7.0`으로 올린다**(batch 완료 후 반영, 스냅샷 갱신). batch를 열면 "준비 중" 예시 시험 2곳(create-dashboard 107행, starter service.test 91행)을 사본 메타데이터 방식으로 바꿔야 함.

### 3 batch 결과 (feature-builder, 2026-12-23, 메인 승인)

- `@wiax/dashboard-batch@0.1.0`(`.`, `./bigquery`, `./sheets`), 주입식(connect·audit·notify·log·secrets), db에 devDependency로만. `pg-copy-streams ^7.0.0`, 선택 peer `@google-cloud/bigquery ^9.7.2`·`@googleapis/sheets ^18.3.0`(묶음 googleapis 246MB 회피, 읽기 전용 범위).
- 흐름(연결 하나): `pg_try_advisory_lock`(mart 테이블 기준) → BEGIN·`SET LOCAL statement_timeout`(10분) → TRUNCATE staging → 계약 검증하며 COPY → DELETE mart + INSERT…SELECT → 같은 tx 감사 `batch.run` → COMMIT. 실패 시 ROLLBACK·`batch.fail`·알림, 잠금 실패 시 `batch.skip`. 종료 코드 0/1/2. 위반 정책 기본 fail(skip은 상한 5%), 0행 기본 실패, 위반 기록에 값 없음. 비밀값(SA 경로·웹훅·DB URL 등) 가림.
- **실행 위치(a)**: 조각 `src/lib/server/hooks/90-batch.ts`의 `init`이 `--batch` 인자일 때만 배치를 돌리고 `process.exit`(adapter-node는 listen 전에 init을 await). 컨테이너는 `node build --batch [작업…]`(이미지에 pnpm 없음), 로컬 `pnpm batch:run`(`node --env-file-if-exists=.env build --batch`, Node 22.9+). **base Dockerfile 변경 없음. hooks 번호 `90`은 메인 배정으로 확정.** kit·adapter 메이저가 바뀌면 "init이 listen 전" 동작을 다시 확인.
- 조각: 두 조각 바이트 동일 공용 파일 4개(`hooks/90-batch.ts`, `server/batch/run.ts`, `deploy/batch/compose.yml`, `deploy/batch/crontab.example`), 작업 파일 `server/batch/jobs/{bigquery,sheets}-sample.ts`(+시험). CI 파일·마이그레이션 없음. 메타데이터 두 기능 `requires: ['db']` → **7개 기능 모두 열림**. 준비 중 기능 시험은 사본 메타데이터 방식으로 변경.
- 확인: batch check·test 55(Docker Postgres 8 실제)·build·pack, starter-core 143·"기능 조각 7개", create-dashboard 20+1, starter 53, CLI 생성 `batch-bigquery`·`batch-sheets`·둘 다·전체 7개(76파일) 충돌 없음. 미확인: 생성 앱 install·build, `node build --batch` 실제 실행, 실제 BigQuery·Sheets·Chat, Docker·cron.
- 메인 반영: base `@sveltejs/kit` 하한 `^3.7.0`(crud 결과의 결정), 스냅샷 갱신.

### 3단계 보안 점검 반영 결정 (메인, 2026-12-23)

점검 결과 높음 0, 중간 3, 낮음 9, 계약 위반 없음. 모두 이 단계에서 고친다(병렬, 소스만).
- **M1·L1 → auth**: 판정 전에 kit과 같은 방식으로 경로 디코딩(`split('%25').map(decodeURI).join('%25')`, 실패 시 보호 경로), `event.isRemoteRequest`는 항상 보호(401 JSON), `/_app` 공개는 원격 함수 제외. 시험 `%61dmin`, `/%73lug/admin`, 원격 요청.
- **M2·L5 → log·batch**: client 분류는 알림 없음(warn, 파일·콘솔만), Chat 본문의 `<`·`>`는 공통으로 이스케이프(log `notify`, batch `chatNotifier`), Origin·Sec-Fetch-Site 둘 다 없는 POST는 거부. `errorFields`는 DrizzleQueryError·`query`/`params` 오류의 cause를 벗기고 매개변수 값 제외, batch 알림의 pg 메시지 값 노출 축소.
- **M3(설계) → 지금 구조 유지 + 문서·헤더**: 부서 앱이 같은 출처라는 점을 README·AGENTS에 명시("한 앱의 XSS는 모든 앱의 문제"), base에 보안 헤더(`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) 추가. 앱별 하위 도메인은 **사용자 결정(2026-12-23): 나중에. 지금은 `/<slug>/` 경로 구조로 진행**(남은 문제에 기록).
- **L2·L3·L4 → generator-engineer**: 조각 경로 ASCII 허용 목록 + `~숫자` 거부, 파일↔폴더 접두사 충돌 검사, scripts 수명 주기 키(`preinstall`·`install`·`postinstall`·`prepare`·`pre*`·`post*` 등) 거부, `drizzle/*.sql`에 `INSERT INTO`·`COPY … FROM` 있으면 거부.
- **L6·L7·L8 → template-builder**: base 데이터셋 라우트 `JSON.stringify(params.id)`, CI 비밀 변수는 environment 범위로 등록 안내(README, db 조각 `db.yml` 주석·readme), `.dockerignore`·`.gitignore` 비밀 패턴에 `**/`, GCP 키 파일은 저장소 밖에 둔다는 안내.
- **L9 → starter-web**: `STARTER_AUTH`가 비어 있지 않은데 `google`·`off`가 아니면 fail closed(503) + 경고 로그.

### 3단계 보안 수정 결과 (2026-12-23)

- auth(M1·L1): `decodePathname` 공개, 판정은 디코딩 경로, 디코딩 실패는 비공개(로그인 사용자 400), `isRemoteRequest`·`/_app/remote` 항상 보호. 시험 83.
- log·batch(M2·L5): client 항목 WARN·알림 기본 꺼짐(`alert` 옵션), Chat `&<>` 이스케이프(`chatSafe`), Origin·Sec-Fetch-Site 둘 다 없으면 403, `errorFields`가 DB 쿼리 오류 cause 벗김·값 가림(`maskDbValues`), batch `maskQuotedValues`. log 61, batch 57(Docker 8).
- starter-core(L2·L3·L4): 조각 경로 ASCII·`~숫자` 금지·파일↔폴더 충돌(`invalid-template`), 결과 접두사 충돌(`invalid-path`), scripts 수명 주기·`pre*`·`post*` 거부, drizzle `.sql`의 INSERT INTO·COPY FROM 거부(`forbidden-file`). 158.
- base(M3·L6·L7·L8): 보안 헤더 3종(기존 값 유지), 같은 출처 경고·`{@html}` 금지·키 파일 저장소 밖(README·AGENTS·CLAUDE), `JSON.stringify(params.id)`, `.dockerignore` `**/` 비밀 패턴, db `migrate`에 `environment: production` + 범위 변수 안내.
- starter-web(L9): `STARTER_AUTH` trim·소문자, 비거나 off=꺼짐, google=켜짐, 그 밖 `invalid` → 503 + 경고 로그. 56.
- 메인: 스냅샷 갱신, `pnpm build:packages`, `pnpm -r test` 전부 통과(log 61, core 12, ui 2, starter-core 158, grid 18, create-dashboard 20+1, db 32, feed 8, batch 57, auth 83, starter 56).

### 3단계 검증 (2026-12-23)

- 스크립트: `node scripts/verify/stage3.mjs [--keep] [--skip-workspace] [--skip-matrix] [--skip-docker] [--skip-regression] [--skip-determinism] [--skip-base] [--only=<조합>] [--ci-only]`. 전체 약 33분, Docker(`postgres:17-alpine`) 필요, 컨테이너 `wiax-verify-*`. `--skip-workspace`면 미리 `pnpm build:packages`·`pnpm --filter starter build`.
- 통과: 워크스페이스 build·check·test, pack 7개(dist·package.json만), 생성 행렬 9조합(기본·하나씩 7·전체) install·check·build·test, requires 자동 포함·토큰 잔류 0·금지 파일 0, 기본·전체 `node build` 점검(헤더 3종, 302/401, `%61dmin` 차단, client-errors Origin 없음 403, Google 302 S256, user/admin 세션 `/admin` 403/200, `/targets` 200, snapshot 없음 503과 `logs/` 한 줄, `db:migrate` 1회차 1·2회차 0, `--batch` 종료 1·비밀 없음), CLI 결정성·웹 zip 결정성·웹 zip=CLI(`log,crud,grid`, 전체), base 토큰 그대로 빌드, CI YAML 9조합(db 포함 조합만 migrate, environment production, needs docker), 전체 조합 Docker 이미지(healthy, 비루트, logs 쓰기, 토큰 미잔류).
- `stage2.mjs` 수정: 준비 중 기능 시험을 없는 id `nofeature`로(모든 기능이 열림).

### 3단계 진행 속도 조정 (사용자 결정, 2026-12-23)

- "조각 새 파일만" 전환은 **다른 대화가 맡는다**. 이 대화는 전환 완료 통보 전까지 base CI·db 조각·starter-core 생성 규칙·스냅샷을 건드리지 않는다.
- **기능별 종단 시험 생략**: auth 이후 feature-builder는 패키지 check·test·build + 빌드된 CLI로 **생성만**(충돌 확인)까지. 임시 폴더 설치·빌드·실행 시험은 마지막 starter-verifier 생성 행렬에서 한 번에.
- **batch-bigquery·batch-sheets는 한 에이전트에 함께**(공용 파이프라인. "한 번에 기능 하나" 예외).
- 무거운 작업이 없으므로 소스 작업(crud, batch)은 병렬 가능.
- 전환 세션 인계(2026-12-23): 전환 세션은 이후 보안 점검·검증·커밋·starter-core·templates·apps·progress.md를 고치지 않는다. 이 세션이 이어서 관리. **3단계 보안 점검에 넣을 것**: 조각의 base 경로·병합 파일·`.wiax/starter.json` 쓰기 거부(`invalid-template`) 우회 가능성. **최종 검증에 넣을 것**: 생성 앱 install·build(전환 후), GitLab include 와일드카드(실제 GitLab 없음 → 미확인으로 남김), db 조각 CI 파일.

- 확인 필요: db 조각의 `drizzle/` 파일이 이미지에 들어가야 하면 템플릿 `.dockerignore`의 `*.sql` 제외와 부딪치는지(db 담당이 확인).

### 스킬·CLI 방향 (사용자 결정, 2026-12-23)

- 설계: `docs/skill-design.md` (초안. 0절 결정만 확정).
- **웹 서비스 유지 + Claude 스킬 + CLI 확장을 함께 개발**한다. 셋 다 `@wiax/starter-core`를 쓰고 같은 입력이면 같은 결과.
- **플러그인은 이 저장소 안** `plugins/wiax-dashboard/`. 스킬은 파일을 직접 만들지 않고 CLI만 호출한다.
- 구현 전 할 일: 지시서에 4단계 추가(현재 지시서는 업그레이드 도구를 범위 밖으로 둠), CLAUDE.md 서브에이전트 표 갱신, 기능 조각 형식이 `add`(기존 앱 적용)에 맞는지 확인.
- 같은 대화의 미결정 검토(프레임워크 버전 선택, 유지보수 3층, Node 22 지원 종료 2027-04-30, Svelte 5 규칙 부재)는 `docs/skill-design.md` 부록 A.

### 4단계 결정 (사용자, 2026-12-23 — skill-design.md 9절)

- 지시서 반영 완료: 범위 밖의 "자동 업그레이드 도구"를 **4-4로 옮김**(스타터 릴리스 2개 이상 뒤 시작). 3장 목표 구조에 `plugins/`·`.claude-plugin/`, 4단계 절, 7장 완료 기준 추가.
- **기능 조각은 새 파일만 더한다(3단계 계약 수정)**: 3-0의 "base 덮어쓰기 허용 목록(db → `.gitlab-ci.yml`, batch → `Dockerfile`)"을 **폐지**. 이유: 4-1 `create-dashboard add`가 이미 고쳐진 앱에 같은 조각을 3방향 병합 없이 적용하려면.
  - base `.gitlab-ci.yml`: `include: - local: '.gitlab/ci/*.yml'`과 `stages`에 `migrate`·`deploy`를 미리 선언. 와일드카드가 0개 매칭될 때 GitLab 동작이 불확실하므로 base가 `.gitlab/ci/` 안에 항상 하나 이상의 파일을 두게 한다(구체 방식은 template-builder 판단, 보고).
  - db 조각: `.gitlab-ci.yml` 사본 삭제 → `.gitlab/ci/db.yml`(migrate 작업만). "base CI를 바꾸면 db 사본도 고친다" 주의 사항은 없어짐.
  - batch: Dockerfile을 덮어쓰지 않는다. 같은 이미지에 명령만 바꿔 실행.
  - 생성기: 조각이 base에 있는 경로에 쓰면 생성 오류(병합 파일 package.json·.env.example·README는 원래 조각 files에 없음).
  - `add` 규칙(4-1): 없으면 쓰기, 같으면 건너뜀, 다르면 덮어쓰지 않고 종료 코드 2.
- **git**: 스킬이 검증 통과 후 매번 묻는다(기본 "예"). CLI는 git을 건드리지 않음. push·원격 등록 없음.
- **마켓플레이스**: 이 저장소 루트 `.claude-plugin/marketplace.json` → `plugins/wiax-dashboard`. 사내 GitLab 미러가 생기면 같은 파일을 쓴다.
- **4-1 시작 조건 수정(사용자, 2026-12-23)**: "3단계 기능 2~3개 뒤" → "3단계와 스타터 CI 검증 통과 뒤". 3단계 중 starter-core·CLI를 함께 고치는 충돌을 막고 CLAUDE.md 단계 규칙과 맞춘다. 순서: 조각 새 파일만 전환 → auth → 웹 로그인 연결 → crud → batch → 3단계 보안·검증·커밋 → 스타터 CI → 4-1~4-3.
- 전환 결과 (2026-12-23):
  - template-builder: base `.gitlab-ci.yml`에 `include: - local: '.gitlab/ci/*.yml'`, stages `[install, check, test, build, docker, migrate, deploy]`. 숨은 작업 `.pnpm`을 **`.gitlab/ci/00-common.yml`**로 옮김(와일드카드 0개 매칭 대비로 항상 파일 하나, 고치지 않는 파일). 조각·팀 작업은 `.gitlab/ci/<id>.yml` + `extends: .pnpm`, 팀 배포는 `stage: deploy`. README "CI 구조" 소절, AGENTS/CLAUDE.md 한 줄, `.dockerignore`에 `.gitlab`. YAML 파싱 확인. 미확인: GitLab의 와일드카드 include·include 파일의 숨은 작업 extends·빈 단계 무시(문서 기억 기반, CI Lint 미실행).
  - feature-builder db: `files/.gitlab-ci.yml` 삭제, `files/.gitlab/ci/db.yml`(migrate 작업만, 본문은 이전과 동일). readme가 새 위치와 deploy 붙이는 법 안내. 조각 경로 9개 중 base와 겹침 0. → "3 db 결과"의 "base `.gitlab-ci.yml`을 바꾸면 db 사본도 고친다" 주의는 **폐기**.
  - generator-engineer: 조각이 base 경로(대소문자 무시)·병합 파일(`package.json`·`.env.example`·`README.md`)·`.wiax/starter.json`에 쓰면 `invalid-template`(summary 고정 문구·경로 없음, details `<id>: <경로>`, 위반 모아 한 번에). 검사 시점: `loadTemplates`(빌드 묶기·CLI `--templates`), `parseTemplateBundle`, `generateFiles`(켜진 조각). 공개 API `MERGED_PATHS`·`featureOverwrites`·`assertFeaturesAddOnly`. 조각끼리 같은 새 경로·같은 바이트 허용은 그대로. 확인: starter-core check·test 143(스냅샷 4개 갱신, 예상 목록과 일치), build "base 32파일, 조각 4개(auth, db, grid, log)", create-dashboard 20+1건너뜀, starter 44. 종단: 기본·`db` 생성의 CI 파일이 템플릿과 바이트 동일, yaml로 include 합쳐 extends·needs·stage 해석 확인. 미확인: 실제 GitLab, 생성 앱 install·build.
- **4-2 담당**: 새 에이전트 `skill-builder`(`.claude/agents/skill-builder.md`). `feature-builder` 지침도 "새 파일만" 규칙으로 갱신.

### 5단계(스타터 CI) 계약 (메인, 2026-12-23)

- 3단계 커밋(`08679cb`, `02e869a`) push 완료(사용자 승인).
- **GitHub Actions** `.github/workflows/starter-ci.yml`(지시서 5장). 트리거: `main` push, PR, 수동(`workflow_dispatch`). `ubuntu-latest`, Node 22, pnpm 10.30.0(루트 `packageManager`), 액션은 메이저 태그 고정(`@v4` 등, `latest`·브랜치 금지), 권한 `contents: read`, 비밀값 사용 없음.
- 작업: (1) workspace: `pnpm install --frozen-lockfile` → `build:packages` → `-r check` → `-r test` → `starter build`. (2) 생성 행렬: 9조합을 **매트릭스 병렬 작업**으로(`stage3.mjs --only=<조합>` + 필요한 skip). (3) 결정성·base 그대로 빌드·stage2 회귀·CI YAML. (4) full 조합 런타임(Postgres는 `docker run` 그대로 또는 서비스 컨테이너)과 Docker 이미지. pnpm 저장소 캐시 사용.
- 검증 스크립트는 Linux에서도 돌아야 한다(경로·`.cmd`·프로세스 종료·임시 폴더). 필요하면 `scripts/verify/*`를 고친다.
- "하나라도 실패하면 배포를 막는다": 지금 스타터 배포 작업이 없으므로 `main` 브랜치 보호의 필수 상태 검사로 지정하라는 안내를 README 또는 progress에 남긴다(설정은 사용자).

### 5단계 결과 (starter-verifier, 2026-12-23)

- `.github/workflows/starter-ci.yml`: 작업 `workspace`, `generate`(매트릭스 8: default·log·db·auth·crud·grid·batch-bigquery·batch-sheets), `verify`(정적·CI YAML·결정성·base·stage2 회귀), `full`(런타임·Postgres·Docker 이미지), `result`("Starter CI result", 모두 success여야 통과). 액션 `actions/checkout@v7`, `actions/setup-node@v7`(cache pnpm), `pnpm/action-setup@v6`(메인이 최신 메이저 확인). tgz·dist는 작업마다 다시 만듦(artifact보다 빠름).
- `stage3.mjs`: 모르는 `--only` 조합은 종료 2, GitHub에서 `::error::`·`$GITHUB_STEP_SUMMARY`, stage2 실패 시 마지막 40줄.
- 확인: actionlint 0오류. Windows: workspace 단계, `default` 19/19, `--ci-only` 52/52, 결정성·base·회귀 21/21, `full` 60/60. Linux 컨테이너(node:22, docker.sock): build·check, `default` 19/19, 결정성·base·회귀 21/21, `full` 60/60. `packages/db` Docker 시험은 로컬 Linux 컨테이너 안에서만 ECONNREFUSED(중첩 Docker) — **GitHub 러너에서는 통과(7 tests)로 해소**.
- 로컬 재현: `pnpm install --frozen-lockfile && pnpm build:packages && pnpm -r check && pnpm -r test && pnpm --filter starter build`, `node scripts/verify/stage3.mjs --skip-workspace --skip-determinism --skip-base --skip-regression --skip-docker --only=<조합>`, `… --ci-only`, `node scripts/verify/stage3.mjs --skip-workspace --skip-matrix`, `… --only=full`(Docker 포함).
- 브랜치 보호(사용자 설정): Settings → Branches → `main` → Require status checks → **`Starter CI result`**.
- GitHub 첫 실행(2026-12-23, `bef0bcb`): workspace 59초, generate 8개 각 40~60초(병렬), verify 61초, full 143초(60/60, Postgres·Docker 이미지), result success. 전체 약 2분 30초.
- 위험: `stage3.mjs`의 YAML 점검이 간접 의존 `yaml`에 기댐, `pnpm/action-setup@v6` 후속 액션 안내.

### git 작업 방식 변경 (사용자 결정, 2026-12-23)

- `main`에 branch ruleset(필수 상태 검사 `Starter CI result`) 적용 → **이후 `main` 직접 push 금지. 단계마다 브랜치(`stage/<단계>` 등)에 커밋·push → PR → CI 통과 후 병합.** push·PR 생성·병합은 기존처럼 사용자 확인 후.

### 스타터 화면 재디자인 (사용자 결정, 2026-12-23, 브랜치 `ui/starter-redesign`)

- start.spring.io 구성(왼쪽 프로젝트·메타데이터 / 오른쪽 기능 + "기능 추가… Ctrl+B" 모달 / 하단 고정 바 "생성 Ctrl+Enter"·"공유…")에 Svelte 주황(`#ff3e00`)·다크 모드.
- 로고: Svelte 느낌의 독자 마크(`apps/starter/src/lib/components/Logo.svelte`, `static/favicon.svg`). Svelte 로고 복제 아님.
- **파일 미리보기(트리·내용 보기) 화면 제거**(사용자 요청). `/api/preview` API는 유지하고 화면은 입력 검증·자동 기능 판단용으로만 호출. `src/lib/tree.ts`는 미사용으로 남김.
- 지시서 2단계 "스타일은 `@wiax/dashboard-ui`"에서 벗어남: 스타터 화면은 앱 전용 `src/app.css`(색 토큰) 사용. 부서 앱 템플릿은 그대로 `@wiax/dashboard-ui`.
- 테마 첫 페인트는 CSP(`script-src 'self'`) 때문에 `static/theme.js`(같은 출처 파일)로 적용.

### herdr 작업 안내 문서 (사용자 요청, 2026-12-23)

- `templates/base/docs/start-with-herdr.md` 추가(생성 앱에 포함, README 첫머리에서 링크): 받기 → `herdr` 시작 → 패널 3개(claude / pnpm dev / check·test) → 첫 업무(sample 데이터셋 교체) → MR → detach·재접속 → 단축키 → Windows 주의 → 비밀값 규칙.
- herdr 명령·단축키는 herdr 0.9.x 공식 문서 기준. herdr에는 프로젝트별 패널 배치 설정 파일이 확인되지 않아(전역 `config.toml`만) 수동 배치로 안내.
- `real-templates` 스냅샷 갱신(파일 목록·해시에 새 문서와 README만 바뀜).

### 레지스트리 없이 개인 시험 (사용자 상황, 2026-12-23)

- 사내 GitLab @wiax 레지스트리가 아직 없음(템플릿 `.npmrc`는 `gitlab.example.com` 자리 주소). 사용자는 개인 PC에서 시험 중.
- 루트 `pnpm local:packages <앱 폴더> [--remove]`(`scripts/local-packages.mjs`): 패키지 빌드 → `<앱>/vendor/*.tgz` → 앱 `pnpm.overrides`를 `file:./vendor/...`로. `scripts/verify`와 같은 방식. `.npmrc`는 그대로(토큰 없어도 설치됨 확인).
- ~~알려진 차이: 템플릿은 core·ui `^0.2.0`, 워크스페이스는 0.1.0~~ → 2026-12-23 `pnpm version-packages`로 changeset 2개 적용: `@wiax/dashboard-core`·`@wiax/dashboard-ui` **0.2.0**(CHANGELOG 생성). 나머지 기능 패키지는 0.1.0 그대로(템플릿 `^0.1.0`과 일치). 레지스트리 배포(`changeset publish`)는 레지스트리가 생긴 뒤.

## 남은 문제

- ~~core `DatasetError` 절대 경로 노출~~ → 보안 M3로 수정(2026-12-22): 응답 메시지에 경로·내용·값 없음, 원래 오류는 `error.cause`(`{ path, error }`, 계약 위반은 ZodError). 파일 없음·읽기 실패 503, JSON 깨짐·최상위 비객체 502. `num` 메시지는 값 제외. changeset `dataset-error-no-leak`(core patch).
- 앱이 `error.cause`를 서버 로그로 남기는 것은 앱 쪽 `handleError`/로깅 몫(3단계 log 기능에서 다룸). `apps/feed`(참조용)는 DatasetError가 아닌 오류 문구를 고정하지 않은 채로 둔다.

- 스타터 웹 자체의 배포 대상(GitLab 인프라의 Docker·Nginx인지)과 CI 연결: 2단계 완료 — 사용자 확인 대기.
- 스타터 웹 화면의 브라우저 확인(CSP 아래 입력·미리보기·복사): 사용자 확인 대기.
- 레지스트리 실제 주소: 준비되면 반영.
- (낮음) 스타터 웹 클라이언트 번들의 zod: starter-core 패턴 상수를 zod 없는 모듈로 분리하면 약 24KB(gzip) 감소.
- 스타터 웹 요청 빈도 제한(보안 L3): 배포 시 Nginx `limit_req`.
- ~~조각 "새 파일만" 전환~~: 3단계 보안 점검·stage3 검증으로 확인(2026-12-23).
- 부서 앱 하위 도메인 분리(보안 M3): 사용자 결정으로 나중에. 지금은 같은 출처 + 보안 헤더·문서 경고.
- 3단계 미확인: 실제 GitLab CI(include 와일드카드·environment 변수), 실제 Google 로그인(사용자가 스타터 웹·생성 앱에서 확인)·BigQuery·Sheets·Chat, 브라우저 화면(CSP·메뉴·클라이언트 handleError), Linux, 레지스트리 설치, 컨테이너 안 DB·로그인, cron·compose 배치 배포, batch 성공 경로.
- (낮음) 로그 파일 오류 줄의 `at=file:///...` 서버 경로: 사내 로그 수집기로 보낼 때 노출 여부 검토.
- 단일 기능 조합의 런타임 점검은 default·full만(나머지는 install·check·build·test까지).
