# 대시보드 스타터 개발 지시서

> 대상: 대시보드 스타터를 구현할 개발자와 코딩 에이전트
> 기준 코드: `feed-dashboard-svelte` (pnpm 워크스페이스 `dashboard-starter`)
> 작성일: 2026-12-22

## 1. 목적

부서 담당 개발자가 화면에서 몇 가지를 고르면 **바로 실행되는 부서 대시보드 프로젝트(zip)** 를 받게 한다. Spring Initializr(start.spring.io)와 같은 역할이다.

받은 프로젝트로 하는 일은 다음 순서다.

1. 압축을 푼다.
2. Google Chat 스페이스와 웹훅을 만든다.
3. dicconnex 저장소 생성 화면으로 GitLab 저장소를 만든다.
4. 개발한다.
5. GitLab CI로 Docker에 배포한다.

### 핵심 원칙

1. **생성된 프로젝트는 얇게, 기능은 패키지에.** 공통 기능은 `@wiax/*` 패키지에 두고 버전으로 배포한다. 템플릿에는 그 패키지를 부르는 코드만 둔다. 공통 코드를 부서 저장소에 복사하지 않는다.
2. **생성기는 하나.** 웹 화면, HTTP API, CLI가 같은 `generate()` 함수를 쓴다.
3. **만들어 준 프로젝트는 반드시 실행된다.** 모든 지원 조합은 스타터 CI에서 실제로 생성한 뒤 `install → check → build → test`를 통과해야 한다.
4. **선택지는 적게.** 프레임워크, DB, 계약 도구는 고정한다. 부서마다 고를 수 있는 것은 기능을 켜고 끄는 것뿐이다.
5. **비밀값은 절대 넣지 않는다.** zip에는 환경 변수의 키 이름만 들어간다.

### 하지 않는 것 (이번 범위 밖)

- Next.js, Spring 같은 다른 프레임워크 선택지
- GitLab 저장소 생성이나 웹훅 등록 자동화 (지금은 dicconnex 화면에서 직접 함)
- HTML 시안을 읽어 화면을 자동 생성하는 기능
- ~~이미 만들어진 부서 앱을 자동으로 업그레이드하는 도구~~ → 4단계 4-4로 옮김(스타터 릴리스가 두 개 이상 나간 뒤 시작)

## 2. 출발점 (현재 상태)

| 위치 | 내용 | 스타터에서의 역할 |
|---|---|---|
| `packages/core` (`@wiax/dashboard-core` 0.1.0) | `defineDashboard`, 원천 어댑터 `fixture`·`jsonSnapshot`, 데이터셋 60초 메모리 캐시, `DatasetError`, `/contract`(Zod 필드 `num`·`text` 등), `/client` | 그대로 사용. 보강 필요 (4.1) |
| `packages/ui` (`@wiax/dashboard-ui` 0.1.0) | v18.1 스타일, `format`, `Modal`·`Grade`·`Delta`·`LinePlot` | 그대로 사용 |
| `apps/feed` | 사료영업 앱: 계약 `contracts.ts`, 계산 `model.ts`, 화면, `/api/datasets`, `/api/datasets/[id]`, `/health`, 압축 훅 | 템플릿을 뽑아낼 원본 |
| `docs/stack-designer.html` | 스택 선택 화면 시제품 (선택지·기본값·호환 규칙 `resolve()`) | 스타터 화면과 메타데이터의 원형 |

### 먼저 해결할 문제

- **패키지 배포 형태**: 두 패키지는 `"private": true`이고, `exports`가 `.ts` 소스를 직접 가리킨다. 워크스페이스 밖의 부서 저장소에서 설치해 쓰려면 빌드된 JS와 `.d.ts`를 배포해야 한다.
  - core: `tsc`
  - ui: `@sveltejs/package`
- **버전 고정**: `apps/feed`의 `@sveltejs/kit`, `vite`, `adapter-node`가 `latest`다. 템플릿에서는 정확한 버전 범위로 고정한다.
- **원본의 업무 코드**: `apps/feed`에는 사료영업 업무 코드가 섞여 있다. 템플릿에는 예시 데이터셋 하나만 남긴다.

## 3. 목표 구조

같은 워크스페이스에 추가한다.

```
dashboard-starter/
  packages/
    core/                 @wiax/dashboard-core     (있음, 보강)
    ui/                   @wiax/dashboard-ui       (있음)
    log/                  @wiax/dashboard-log      (3단계)
    auth/                 @wiax/dashboard-auth     (3단계)
    db/                   @wiax/dashboard-db       (3단계)
    starter-core/         @wiax/starter-core       생성기 (1단계)
    create-dashboard/     @wiax/create-dashboard   CLI (1단계)
  templates/
    base/                 실행 가능한 최소 부서 앱 (1단계)
    features/
      auth/  crud/  grid/  log/  batch-bigquery/  batch-sheets/   (3단계)
  apps/
    feed/                 사료영업 앱 (기존)
    starter/              대시보드 스타터 웹 서비스 (2단계)
  plugins/
    wiax-dashboard/       Claude Code 플러그인: 부서 앱용 스킬 (4단계)
  .claude-plugin/
    marketplace.json      이 저장소를 플러그인 마켓플레이스로 등록 (4단계)
```

## 4. 단계별 작업

### 0단계: 패키지 배포 준비

| 작업 | 완료 기준 |
|---|---|
| core와 ui에 빌드 스크립트 추가 (`dist/` + 타입 선언), `exports`를 `dist`로 | 워크스페이스 밖 임시 폴더에서 `.tgz`(`pnpm pack`)를 설치해 import하고 빌드할 수 있다 |
| `private` 해제, `publishConfig.registry`를 GitLab npm 레지스트리로 | `pnpm publish --dry-run` 성공 |
| Changesets 도입 (`.changeset/`), 패키지 버전 정책 문서화 | 변경 기록이 CHANGELOG에 남는다 |
| core에 캐시 비우기 `dashboard.invalidate(id?)` 추가 | 단위 시험: 비운 뒤 다음 호출이 원천을 다시 읽는다 |

### 1단계: 템플릿 · 생성기 · CLI

#### 1-1. `templates/base` 뽑기

`apps/feed`에서 업무 코드를 빼고 다음만 남긴다.

```
templates/base/
  package.json            @wiax/* 의존성은 버전 범위로 (workspace:* 아님)
  vite.config.ts          adapter-node, inlineStyleThreshold
  src/app.html  src/app.d.ts  src/hooks.server.ts   (압축 훅)
  src/lib/contracts.ts    예시 계약 1개 (sample)
  src/lib/server/dashboard.ts   fixture | snapshot 선택, cacheSeconds
  src/lib/server/fixture.ts     예시 가상 데이터
  src/lib/model.ts  src/lib/model.test.ts   예시 계산 1개 + 시험
  src/routes/+layout.svelte  +page.svelte  +page.server.ts  +error.svelte
  src/routes/api/datasets/+server.ts  api/datasets/[id]/+server.ts  health/+server.ts
  .env.example            키 이름만
  .npmrc                  @wiax 범위 → GitLab npm 레지스트리 (토큰은 CI 변수 참조)
  Dockerfile  .dockerignore  .gitlab-ci.yml
  AGENTS.md  CLAUDE.md  README.md
  .gitignore              .env, data/, logs/, build/ 포함
```

**자리표시자 규칙**: 템플릿은 그 자체로 실행 가능한 앱이어야 한다(CI에서 그대로 빌드). 그래서 자리표시자는 파일을 깨뜨리지 않는 토큰만 쓴다.

| 토큰 | 바뀌는 값 | 예 |
|---|---|---|
| `__DASH_NAME__` | 부서 대시보드 이름 | 사료영업본부 |
| `__DASH_SLUG__` | 경로·패키지 이름 | `feed` |
| `__ORG_DB__` | 조직 DB 이름 | `feed` |
| `__STARTER_VERSION__` | 스타터 버전 | `0.1.0` |

템플릿 엔진(조건문, 반복문)은 쓰지 않는다. 조건이 필요한 것은 기능 조각(features)으로 나눈다.

#### 1-2. `@wiax/starter-core` 생성기

**메타데이터** (Zod로 검증하고, `/api/metadata`로 그대로 내보낸다):

```ts
interface StarterMetadata {
  starterVersion: string;
  packages: Record<string, string>;      // '@wiax/dashboard-core' → '^0.2.0'
  features: FeatureDef[];
}

interface FeatureDef {
  id: string;                    // 'auth' | 'crud' | 'grid' | 'log' | 'batch-bigquery' ...
  name: string;                  // 화면 표시 이름
  description: string;           // 무엇을 넣는지 한두 문장
  default: boolean;
  requires?: string[];           // 함께 켜져야 하는 기능 (예: crud → auth)
  conflicts?: string[];          // 함께 켤 수 없는 기능
  available: boolean;            // 패키지가 준비되기 전에는 false (화면에 '준비 중')
}
```

**요청과 결과**:

```ts
interface StarterRequest {
  name: string;        // 1~40자
  slug: string;        // /^[a-z][a-z0-9-]{1,30}$/, 예약어(admin, api, health, starter) 금지
  orgDb: string;       // /^[a-z][a-z0-9_]{1,30}$/
  features: string[];
}

interface GeneratedFile {
  path: string;                  // 상대 경로, '/' 구분, '..' 금지
  content: string | Uint8Array;
}

function resolveFeatures(req, meta): { features: string[]; notices: string[] };  // requires·conflicts 처리
function generate(req: StarterRequest, meta: StarterMetadata): GeneratedFile[];
```

**조각 합치는 규칙**:

1. `base` 파일을 모두 읽고 토큰을 바꾼다.
2. 켜진 기능 조각을 메타데이터 순서대로 덮어쓴다. 같은 경로가 있으면 조각이 이긴다.
3. 각 조각의 `feature.json`으로 다음을 처리한다.
   - `package.json`의 `dependencies`·`devDependencies`를 병합한다. 버전이 충돌하면 오류를 낸다.
   - `.env.example`에 키를 추가한다.
   - README에 넣을 안내 문단을 추가한다.
4. `.wiax/starter.json`에 `starterVersion`, 요청값, 켜진 기능, 생성 시각을 기록한다.
5. 결과는 **결정적**이어야 한다. 같은 요청이면 같은 파일 목록과 같은 내용이 나와야 하고, 생성 시각만 예외다. 파일은 경로순으로 정렬한다.

**시험**:

- 요청 검증(경계값, 예약어, 경로 탈출)
- requires·conflicts 처리
- 스냅샷 시험(대표 조합의 파일 목록과 주요 파일 내용)

#### 1-3. `@wiax/create-dashboard` CLI

```
pnpm create @wiax/dashboard            # 질문형
pnpm create @wiax/dashboard feed --name 사료영업본부 --features auth,log --yes
```

- 질문 순서: 이름 → 슬러그 → 조직 DB → 기능(다중 선택, 기본값 체크)
- 대상 폴더가 비어 있지 않으면 중단한다(`--force` 없이 덮어쓰지 않음).
- 끝나면 다음 할 일을 출력한다.
  - `pnpm install`
  - `pnpm dev`
  - Chat 스페이스·웹훅 만들기
  - dicconnex에서 저장소 만들기
  - CI 변수 `CHAT_WEBHOOK_URL` 등록

**1단계 완료 기준**: CLI로 만든 `base` 프로젝트가 워크스페이스 밖에서 `pnpm install && pnpm check && pnpm build && pnpm test`를 통과하고, `pnpm dev`로 예시 화면과 `/api/datasets/sample`이 뜬다.

### 2단계: 스타터 웹 서비스 (`apps/starter`)

SvelteKit + adapter-node. 기존 부서 앱과 같은 Docker·Nginx·GitLab CI 흐름으로 배포한다. 화면은 `@wiax/dashboard-ui` 스타일을 쓴다.

#### 화면 (`/`)

- 왼쪽: 입력(이름, 슬러그, 조직 DB)과 기능 목록. 각 기능 옆에 설명, `requires` 안내, 준비 중 표시를 둔다.
- 오른쪽: **미리보기**. 생성될 파일 트리를 보여 주고, 파일을 누르면 내용을 보여 준다.
- 아래: `zip 받기`, `CLI 명령 복사`, `공유 링크 복사`.
- 선택값은 URL 쿼리에 담는다. 링크로 열면 그대로 복원된다.
- 호환 규칙 때문에 기능이 자동으로 바뀌면 그 이유를 화면에 알린다(`role="status"`).

#### API

| 메서드·경로 | 응답 |
|---|---|
| `GET /api/metadata` | `StarterMetadata` JSON |
| `GET /api/preview?name=&slug=&orgDb=&features=` | `{ files: { path, size }[], notices }`, 파일 내용은 `?file=경로`로 따로 받음 |
| `GET /api/starter.zip?…` | `application/zip`, `Content-Disposition: attachment; filename="<slug>-dashboard.zip"` |
| `GET /health` | `ok` |

- 요청 검증에 실패하면 `400`과 `{ error, issues }`를 돌려준다.
- zip은 `<slug>-dashboard/` 폴더 하나를 최상위로 둔다. 파일 시각은 고정한다(결정적 결과).
- `@wiax/*` 최신 버전은 서버가 GitLab 레지스트리에서 조회한다. 레지스트리 토큰은 서버 환경 변수로만 받는다. 조회에 실패하면 메타데이터에 고정된 버전을 쓰고 로그를 남긴다.
- 생성 기록은 한 줄 로그로 남긴다: 시각, 슬러그, 기능 목록. 개인정보는 남기지 않는다.

**2단계 완료 기준**: 웹에서 받은 zip과 CLI로 만든 폴더가 같은 요청에 대해 내용이 같다(`.wiax/starter.json`의 생성 시각만 다름).

### 3단계: 기능 조각 추가

패키지가 준비되는 순서대로 `available: true`로 연다. **패키지 없이 조각에 코드를 직접 넣지 않는다.**

**조각은 새 파일만 더한다(base 파일 덮어쓰기 금지).** 이미 만들어진 앱에 나중에 기능을 붙이는 `create-dashboard add`(4단계)가 같은 조각을 그대로 쓰기 위해서다. base는 확장 지점을 미리 둔다: 서버·클라이언트 hooks 폴더, 메뉴 폴더, CI는 `.gitlab-ci.yml`이 `.gitlab/ci/*.yml`을 `include`하고 기능이 쓸 단계(예: `migrate`, `deploy`)를 미리 선언한다. `package.json`(의존성·scripts), `.env.example`, README는 덮어쓰기가 아니라 생성기가 병합한다.

| 기능 | 필요한 패키지 | 조각이 넣는 것 |
|---|---|---|
| `log` | `@wiax/dashboard-log` | 팀 로그 표준 연결: `logs/`, 날짜별 파일, 14일 보관, `CHAT_WEBHOOK_URL`, 10분 중복 알림 억제. hooks와 클라이언트 오류 수집 라우트 |
| `auth` | `@wiax/dashboard-auth` | Google OAuth 직접 연동 + Postgres 세션, `/login`, `/logout`, `/admin`(admin 역할만), hooks의 세션 확인. 키: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL` |
| `db` | `@wiax/dashboard-db` | Postgres 원천 어댑터, Drizzle 스키마(staging·mart·app·auth·audit), 첫 마이그레이션 |
| `crud` (requires `auth`, `db`) | 위 둘 | superforms 예시 폼 1개, 트랜잭션·버전 확인·감사 기록 예시, 저장 후 `invalidate` |
| `grid` | (외부: TanStack Table) | 예시 표 컴포넌트 |
| `batch-bigquery`, `batch-sheets` | `@wiax/dashboard-db` | `batch/` 뼈대: 추출 → 검증(같은 Zod 계약) → staging COPY → mart 교체 → 기록·알림 |

### 4단계: Claude 스킬 · CLI 확장

세부 설계: `docs/skill-design.md`. 웹 서비스(`apps/starter`)는 그대로 두고, 같은 `@wiax/starter-core`를 쓰는 CLI 확장과 Claude Code 스킬을 더한다. **같은 입력이면 웹 zip, CLI 결과, 스킬 결과가 같다**(`generatedAt` 제외).

원칙
- 파일 생성·변경은 CLI만 한다. 스킬은 인터뷰, 명령 조립, 실행 결과 확인, 충돌 해결만 맡는다.
- 기능 목록·`available`·`requires`는 스킬에 적지 않고 항상 `create-dashboard metadata --json`에서 받는다.
- 실행 전 요약을 보여 주고 승인 받는다. 완료는 명령 결과(install·check·test·build)로만 말한다.
- git 초기화·첫 커밋은 매번 묻는다(기본 "예"). push·원격 등록·MR 생성·`--force`는 사용자 승인 후에만.

| 단계 | 내용 | 시작 조건 |
|---|---|---|
| 4-1 | CLI 확장: `--json`, `metadata --json`, `--dry-run`, `add <id>`, 종료 코드(0 성공 / 1 입력 오류 / 2 충돌 / 3 환경 문제) | 3단계와 스타터 CI(5장)가 검증을 통과한 뒤 |
| 4-2 | `plugins/wiax-dashboard` 플러그인(`dashboard-new`, `dashboard-add`), 루트 `.claude-plugin/marketplace.json` | 4-1 완료 |
| 4-3 | 스킬 평가(시나리오), 웹·CLI·스킬 결과 동일성 검증, 스타터 웹의 "Claude Code에서 계속하기" 안내 | 4-2 완료 |
| 4-4 | `upgrade --plan`/`--apply`(기록된 요청으로 옛·새 결과를 다시 만들어 3방향 병합)와 `dashboard-upgrade` | 스타터 릴리스가 두 개 이상 나간 뒤 |

- `add <id>`: 조각 파일이 앱에 없으면 쓰고, 같은 내용이면 건너뛰고, 다른 내용이면 덮어쓰지 않고 종료 코드 2. `package.json`·`.env.example`·README 병합, `.wiax/starter.json` 갱신.
- 플러그인에는 템플릿·메타데이터를 넣지 않는다. CLI는 `pnpm dlx @wiax/create-dashboard@<범위>`로 실행하고, 플러그인 버전 하나가 CLI 마이너(0.x 동안) 하나와 짝이다.
- 스킬은 `.env`·서비스 계정 JSON·토큰·웹훅 주소를 열거나 만들지 않는다. 환경 변수는 존재 여부만 확인한다.

## 5. 검증 (스타터 자체 CI)

1. 전체 패키지: `pnpm -r check`, `pnpm -r test`
2. 생성 행렬
   - 대상 조합: 기본 조합, 각 기능 하나씩 켠 조합, 모든 기능 켠 조합
   - 각 조합 실행 순서: 임시 폴더에 생성 → 레지스트리 대신 로컬 `.tgz`로 `@wiax/*` 설치 → `check` → `build` → `test`
3. `base` 템플릿 자체도 그대로 빌드한다(자리표시자가 파일을 깨뜨리지 않는지 확인).
4. zip 결정성 시험: 같은 요청을 두 번 생성해 해시 비교(생성 시각 제외)
5. 하나라도 실패하면 스타터 배포를 막는다.

## 6. 보안·운영 규칙

- zip에 `.env`, 서비스 계정 JSON, 웹훅 주소, 토큰, 실제 데이터 파일(csv, xlsx, json 스냅샷)을 넣지 않는다. 생성 결과에 이런 경로가 있으면 생성기가 오류를 낸다.
- `.env.example`에는 키 이름과 설명 주석만 둔다.
- 요청 값은 검증 후에만 파일 경로와 내용에 쓴다. 슬러그와 DB 이름은 정규식으로 제한하고, 경로에 `..`나 절대 경로가 나오면 거부한다.
- 템플릿의 `AGENTS.md`·`CLAUDE.md`에 팀 규칙을 넣는다.
  - 비밀 파일을 열지 않는다.
  - 실제 데이터를 커밋하지 않는다.
  - 로그 규칙을 따른다.
  - 계산은 `model.ts` 순수 함수에 둔다.
- 스타터 서비스의 레지스트리 토큰은 읽기 권한만 준다.

## 7. 전체 완료 기준

- [ ] core·ui가 GitLab npm 레지스트리에 배포되고, 워크스페이스 밖에서 설치해 빌드된다
- [ ] `pnpm create @wiax/dashboard`로 만든 앱이 바로 실행된다
- [ ] 스타터 웹에서 미리보기, zip 받기, 공유 링크가 동작한다
- [ ] 웹 zip과 CLI 결과가 같다
- [ ] (4단계) 스킬로 만든 앱이 같은 입력의 CLI 결과와 같고, `create-dashboard add`로 기존 앱에 기능을 붙여도 install·check·build·test가 통과한다
- [ ] 스타터 CI의 생성 행렬이 모두 통과한다
- [ ] 두 번째 부서 대시보드를 스타터로 만들어 배포까지 해 본다. 그 과정에서 나온 불편 사항을 템플릿과 패키지에 반영한다

## 8. 팀이 정할 것

| 항목 | 기본안 |
|---|---|
| npm 범위 이름 | `@wiax` (GitLab 그룹 이름) |
| 부서 앱 경로 규칙 | `https://<대시보드 도메인>/<slug>/` (SvelteKit `paths.base`) |
| Node 버전 | 22 LTS (Docker 기본 이미지와 맞춤) |
| 스타터 서비스 주소 | 예: `/starter/` |
| 조직 DB 생성 책임 | DB 관리자가 생성하고, 앱은 마이그레이션만 수행 |
| 패키지 버전 정책 | 0.x 동안은 minor를 깨지는 변경으로 봄. 템플릿은 `^0.x.0` 범위로 고정 |
