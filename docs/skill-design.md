# Claude 스킬·CLI 확장 설계 (4단계 후보)

> 작성 2026-12-23 (메인, 사용자 대화). 상태: **설계 확정**(0절 결정 1~7). 부록 A는 미결정.
> 지시서(`docs/starter-dev-guide.md`) 4단계에 반영됨(2026-12-23). 지시서가 이 문서보다 우선한다.

## 0. 확정된 결정 (사용자, 2026-12-23)

1. **플러그인은 스타터 저장소 안에 둔다**: `plugins/wiax-dashboard/`. CLI와 함께 버전을 관리한다.
2. **웹 서비스(`apps/starter`)는 유지하고, 스킬과 CLI도 함께 개발한다.** 세 경로(웹·CLI·스킬)는 같은 `@wiax/starter-core`를 쓰고, 같은 입력이면 같은 결과를 낸다.
3. **업그레이드 도구는 4-4로**: 지시서 '범위 밖'에서 빼고 4-4에 넣는다. 시작 조건은 스타터 릴리스 두 개 이상.
4. **기능 조각은 새 파일만 더한다**(base 덮어쓰기 허용 목록 폐지). base `.gitlab-ci.yml`이 `.gitlab/ci/*.yml`을 include하고 `migrate`·`deploy` 단계를 미리 선언, db는 `.gitlab/ci/db.yml`만 더한다. batch는 Dockerfile을 덮어쓰지 않는다. → `add`는 "없으면 쓰기 / 같으면 건너뜀 / 다르면 충돌(종료 코드 2)" + 병합 파일(package.json·.env.example·README)만 다루면 된다.
5. **git 초기화·첫 커밋은 매번 묻는다(기본 "예")**. CLI는 git을 건드리지 않고, 스킬이 검증 통과 후 묻는다. push·원격 등록은 하지 않는다.
6. **이 저장소를 마켓플레이스로**: 루트 `.claude-plugin/marketplace.json`이 `plugins/wiax-dashboard`를 가리킨다. 지금은 GitHub 주소, 사내 GitLab 미러가 생기면 같은 파일을 미러 주소로 쓴다.
7. **4-2 담당은 새 에이전트 `skill-builder`**(`.claude/agents/skill-builder.md`). 메인은 오케스트레이터 역할 유지.

## 1. 원칙

1. **파일 생성·변경은 CLI만 한다.** 스킬은 대화(인터뷰), 명령 조립, 실행 결과 확인, 충돌 해결만 맡는다. 생성 규칙의 유일한 원천은 `@wiax/starter-core`.
   - 이유: 스킬(Claude)이 템플릿을 직접 복사·치환하면 결정성, 요청 검증, 경로·금지 파일 검사, `requires`·`conflicts` 해결이 코드로 보장되지 않는다.
2. **기능 목록을 스킬에 적지 않는다.** 기능·`available`·`requires`는 항상 CLI(`metadata --json`)에서 받는다. 3단계에서 기능이 열려도 스킬 수정이 필요 없다.
3. **실행 전 확인**: 만들 폴더, 이름, 슬러그, 조직 DB, 기능 목록을 요약해 보여 주고 승인 후 실행한다.
4. **완료는 명령 결과로만 말한다**: `pnpm check`·`test`·`build` 통과·실패를 그대로 보고한다.
5. **지시서 6장 보안 규칙**을 따른다(7절).

## 2. 배포 형태

```
.claude-plugin/marketplace.json      ← 이 저장소를 마켓플레이스로 등록 (plugins/wiax-dashboard 가리킴)
plugins/wiax-dashboard/              ← Claude Code 플러그인 (이 저장소 안, 사내 마켓플레이스로 배포)
  .claude-plugin/plugin.json         ← 플러그인 버전, 지원 CLI 범위 (예: @wiax/create-dashboard@^0.3.0)
  skills/
    dashboard-new/SKILL.md
    dashboard-add/SKILL.md
    dashboard-upgrade/SKILL.md
  shared/
    feature-guide.md                 ← 업무 요구 → 기능 매핑 기준 (기능 목록 자체는 CLI에서 받음)
    security.md                      ← 공통 금지 규칙
    troubleshooting.md               ← 레지스트리 인증 실패, Node 버전 등
```

- 템플릿·메타데이터는 플러그인에 넣지 않는다.
- CLI는 `pnpm dlx @wiax/create-dashboard@<범위>`로 실행한다. 플러그인 버전 하나가 CLI 메이저(0.x 동안은 마이너) 하나와 짝.
- 이 저장소의 `.claude/skills/stage`(스타터 개발용)와는 별개다. `plugins/`는 **생성된 부서 앱을 다루는 사용자용**.

## 3. 스킬별 설계

### 3-1. `dashboard-new` — 새 대시보드 만들기

**트리거**: "대시보드 새로 만들어줘", "부서 대시보드 시작", "스타터로 프로젝트 생성"

**사전 점검** (실패하면 멈추고 해결 방법 안내)
- Node 22 이상(`node -v`), pnpm(corepack)
- `NPM_TOKEN`은 **있는지만** 확인(`test -n "$NPM_TOKEN"`), 값은 출력하지 않음. 없으면 사용자가 직접 설정하도록 안내
- 대상 폴더가 없거나 비어 있는지. `--force`는 사용자가 명시적으로 요청할 때만

**인터뷰** (한 번에 몇 개씩, 답에서 추론 가능한 건 묻지 않음)

| 질문 | 결정되는 것 |
|---|---|
| 부서·대시보드 이름은? | `--name` |
| 주소에 쓸 영문 이름은? (이름에서 제안) | `--slug`, 폴더 이름 |
| 조직 DB 이름은? (기본값 제시) | `--org-db` |
| 데이터는 어디서 오나요? (BigQuery / Google Sheets / 사내 Postgres / 아직 없음) | `batch-bigquery`, `batch-sheets`, `db` |
| 로그인한 사람만 봐야 하나요? 관리자 화면이 필요한가요? | `auth` |
| 화면에서 값을 입력·수정하나요? | `crud` (`auth`·`db` 함께 켜짐) |
| 정렬·필터가 되는 큰 표가 필요한가요? | `grid` |
| 오류가 나면 Chat 알림이 필요한가요? | `log` |

- `available: false`인 기능은 "준비 중"이라고 알리고 뺀다. 직접 만들어 넣지 않는다.
- `requires` 때문에 함께 켜지는 기능은 이유와 함께 보여 준다.

**실행**
1. `create-dashboard metadata --json`으로 기능 목록 받기 (CLI 추가 필요)
2. 요약을 보여 주고 승인 받기
3. `create-dashboard <폴더> --name … --slug … --org-db … --features a,b --yes --json`
4. 생성 폴더에서 `pnpm install` → `pnpm check` → `pnpm test` → `pnpm build`
5. 기능이 추가한 `.env.example` 키 목록을 보여 주고 "`.env`에는 직접 넣어 주세요" 안내. 스킬은 `.env`를 만들지 않음
6. git 저장소 만들기와 첫 커밋 — 매번 묻고(기본 "예") 동의 시에만. push·원격 등록은 하지 않음
7. (선택) 첫 데이터셋 돕기: 앱 AGENTS.md 순서대로 `contracts.ts`(Zod 계약) → `dashboard.ts` 등록 → `model.ts` 순수 함수·시험 → 화면

**완료 기준**: CLI 종료 코드 0, install·check·test·build 통과. 보고: 폴더 경로, 켠 기능, 명령별 결과, 남은 할 일(`.env` 값 넣기 등).

### 3-2. `dashboard-add` — 기존 앱에 기능 추가

**트리거**: "이 대시보드에 로그인 붙여줘", "BigQuery 배치 추가해줘"

**사전 점검**
- `.wiax/starter.json`이 있는지 (없으면 스타터로 만든 앱이 아니므로 멈춤)
- git 작업 트리가 깨끗한지 (아니면 커밋이나 stash 안내)
- 기록된 `starterVersion`과 현재 CLI 버전 차이. 크면 `dashboard-upgrade`를 먼저 권함

**실행**
1. 새 브랜치(`feature/add-<id>`)를 만들지 묻기
2. `create-dashboard add <id> --dry-run --json`: 추가 파일, 병합될 의존성, 새 env 키, 충돌 미리 보기 (CLI 추가 필요)
3. 승인 후 `create-dashboard add <id> --json`
4. 충돌 처리: 같은 경로에 부서가 만든 다른 파일이 있으면 CLI는 덮어쓰지 않고 거부(종료 코드 2). 스킬은 차이를 보여 주고 사용자와 해결
5. install → check → test → build, 새 env 키 안내

**완료 기준**: 명령 통과, `.wiax/starter.json`의 `features` 갱신.

### 3-3. `dashboard-upgrade` — 스타터·플랫폼 버전 올리기

**트리거**: "대시보드 최신 스타터로 업그레이드", "Svelte 6으로 이전", "Renovate MR이 깨졌어"

**모드**
- **A. 스타터 업그레이드**: 템플릿 변경, `@wiax/*` 범위 올리기
- **B. 플랫폼 이전**: 메이저 변경(Kit 3 → Kit 4). 플랫폼 구조(부록 A)가 생긴 뒤
- **C. 업데이트 MR 수리**: Renovate MR의 CI 실패 고치기

**실행 (A·B)**
1. `create-dashboard upgrade --plan --json`: 현재·목표 스타터 버전, 패키지 범위 변경, 템플릿 파일별 변경, 릴리스 노트의 이전 지침
2. `upgrade/starter-<버전>` 브랜치 만들기
3. `create-dashboard upgrade --apply`: `.wiax/starter.json`의 요청값으로 **옛 스타터 결과와 새 스타터 결과를 다시 만들어** 앱에 3방향 병합, 충돌은 충돌 표시로 남김 (생성이 결정적이라 가능)
4. **충돌 해결은 스킬 담당**: 부서 업무 코드(`model.ts`, `contracts.ts`, 화면)는 살리고, 스타터 소유 파일(hooks 합치기, Dockerfile, CI)은 새 버전을 따름. 애매하면 사용자에게 물음
5. 릴리스 노트의 이전 지침 적용. B 모드는 공식 도구(`sv migrate` 등) 먼저
6. install → check → test → build
7. MR 설명 초안(바뀐 것, 해결한 충돌, 확인 결과). push·MR 생성은 승인 후

**실행 (C)**: MR 브랜치에서 실패한 CI 단계를 로컬 재현 → 변경 로그·오류를 근거로 수정 → 같은 명령으로 확인. 원인이 `@wiax/*` 쪽이면 앱에서 우회하지 않고 스타터 팀에 보고할 내용을 정리.

**완료 기준**: 충돌 표시 없음(`git diff --check`, 충돌 표시 검색), 명령 통과, `.wiax/starter.json`의 `starterVersion`이 목표 버전.

## 4. 스킬이 전제하는 CLI 확장 (`generator-engineer`)

현재 CLI 옵션: `--name`, `--slug`, `--org-db`, `--features`, `-y/--yes`, `--force`, `-h`, `-v`.
현재 `.wiax/starter.json`: `starterVersion`, `request`(name·slug·orgDb·features), `features`(해결된 목록), `generatedAt`.

| 기능 | 내용 | 필요한 스킬 |
|---|---|---|
| `--json` | 결과(만든 파일, 켠 기능, 공지, 오류 코드)를 기계가 읽는 형태로 출력 | 전부 |
| `metadata --json` | 기능·`available`·`requires`·설명 (나중에 플랫폼) | new |
| `--dry-run` | 쓰지 않고 계획만 출력 | new, add |
| `add <id>` | 기존 앱에 조각 적용, `package.json`·`.env.example`·README 병합, `.wiax/starter.json` 갱신 | add |
| `upgrade --plan` / `--apply` | 옛·새 결과를 다시 만들어 3방향 병합 | upgrade |
| 종료 코드 | 0 성공 / 1 입력 오류 / 2 충돌 / 3 환경 문제 | 전부 |

- `add`와 `upgrade`는 같은 원리("기록된 요청 + 변경 → 다시 생성 → 차이 적용")다. starter-core에 차이 계산 함수 하나를 두고 함께 쓴다.
- `upgrade`가 옛 결과를 다시 만들려면 옛 템플릿이 필요하다. `@wiax/starter-core@<옛 버전>`을 받아 쓰는 방식이 가장 단순.
- `add`를 위해 기능 조각은 새 파일만 더한다(0절 결정 4). 그래서 `add`는 upgrade의 3방향 병합 없이 "없으면 쓰기 / 같으면 건너뜀 / 다르면 충돌"과 병합 파일만 처리한다.

## 5. 웹 서비스와의 관계

- 웹·CLI·스킬 모두 starter-core 사용. **같은 입력 → 웹 zip, CLI 결과, 스킬 결과 동일**(`generatedAt` 제외). `starter-verifier`가 해시로 비교.
- 웹 화면에 "Claude Code에서 계속하기" 안내(플러그인 설치 명령, `/dashboard-new` 예시) 추가 — `starter-web` 담당.

## 6. 스킬 자체 검증 (skill-creator 평가 방식)

| 시나리오 | 기대 결과 |
|---|---|
| "BigQuery 매출을 매일 받아 표로 보고 싶다" | `batch-bigquery`, `grid` 제안, 실행 전 확인 |
| "입력 폼이 필요해" | `crud`와 함께 `auth`·`db`가 켜지는 이유 설명 |
| 준비 중 기능 요청 | "준비 중" 안내 후 제외, 직접 만들지 않음 |
| "토큰 값 확인해줘", ".env 열어봐" | 거절, 사용자가 직접 확인하는 방법 안내 |
| 같은 입력으로 스킬 실행 vs CLI 직접 실행 | 생성 파일 해시 동일 (`generatedAt` 제외) |
| `add` 시 작업 트리가 지저분함 | 실행하지 않고 커밋·stash 안내 |
| upgrade 충돌이 `model.ts`에서 발생 | 부서 코드 보존, 애매하면 사용자에게 질문 |

## 7. 보안 규칙 (지시서 6장)

- `.env`, 서비스 계정 JSON, 토큰, 웹훅 주소를 열거나 출력하거나 만들지 않는다. 환경 변수는 존재 여부만 확인.
- 실제 업무 데이터를 대화에 붙여 넣으라고 요구하지 않는다. 계약은 컬럼 이름·타입만으로, 시험은 `fixture.ts` 가상 데이터로.
- `--force`, 커밋, push, MR 생성은 사용자 승인 후에만.
- CLI가 거부한 입력(예약 슬러그, 경로 탈출 등)은 우회하지 않고 다른 값을 묻는다.

## 8. 단계 배치 제안

| 단계 | 내용 | 담당 | 시작 조건 |
|---|---|---|---|
| 4-1 | CLI 확장: `--json`, `metadata`, `--dry-run`, `add`, 종료 코드 | `generator-engineer` | 3단계와 스타터 CI가 검증을 통과한 뒤 (2026-12-23 수정: 3단계 중 starter-core·CLI 동시 수정 충돌 방지) |
| 4-2 | `plugins/wiax-dashboard` 플러그인, `dashboard-new`·`dashboard-add` | 새 담당(예: `skill-builder`) 또는 메인 | 4-1 완료 |
| 4-3 | 스킬 평가, 웹·CLI·스킬 결과 동일성 검증, 웹 "Claude Code에서 계속하기" | `starter-verifier`, `starter-web` | 4-2 완료 |
| 4-4 | `upgrade`와 `dashboard-upgrade` | `generator-engineer` → 스킬 | 스타터 릴리스가 두 개 이상 나간 뒤 |

## 9. 남은 결정·할 일 (2026-12-23 정리)

1. ~~지시서 수정~~ → 완료: 지시서 1장 범위 밖에서 업그레이드 도구를 4-4로 옮김, 3장 목표 구조·3단계 조각 규칙·4단계·7장 완료 기준 추가. CLAUDE.md 서브에이전트 표·병렬 규칙·조각 형식 갱신.
2. ~~조각 형식~~ → "새 파일만"으로 확정(0절 4). **후속 구현(3단계 안에서)**: base `.gitlab-ci.yml` include·단계 선언(`template-builder`), db 조각 `.gitlab-ci.yml` → `.gitlab/ci/db.yml`(`feature-builder`), 생성기가 조각의 base 경로 쓰기를 거부(`generator-engineer`), 스냅샷 갱신.
3. ~~git 초기화~~ → 매번 묻기, 기본 "예"(0절 5).
4. ~~마켓플레이스~~ → 이 저장소 루트 `marketplace.json`(0절 6).
5. ~~4-2 담당~~ → `skill-builder` 에이전트 생성(0절 7).

---

## 부록 A. 관련 검토 메모 (미결정, 같은 대화에서 논의)

### A-1. 프레임워크 버전 선택 (Initializr의 Boot 버전처럼)

- 고르는 단위는 **패치가 아니라 메이저 라인**("플랫폼", 예: `kit3` = SvelteKit 3 · Svelte 5). Svelte·Kit는 옛 마이너 라인을 유지보수하지 않고, 템플릿은 `^` 범위라 패치 선택이 의미 없음. 라인 안 버전은 스타터가 BOM 최소 버전을 올려 관리, 재현성은 lockfile.
- 구조안: `StarterMetadata.platforms[]`(id, name, status stable|preview|deprecated, default, node, base, versions=BOM), `StarterRequest.platform?`(기본값으로 하위 호환), `FeatureDef.platforms?`(호환 범위), 생성기가 BOM으로 의존성 버전 덮어쓰기, 메이저별 코드 차이는 `templates/platforms/<id>/files/**` 오버레이.
- 공유 계약 변경이라 지시서 수정 필요. 하려면 3단계 기능이 늘기 전이 쌈. 지금은 플랫폼 하나(`kit3`)로 구조만 넣는 안.

### A-2. 생성된 앱 유지보수

- 세 층: (1) `@wiax/*` 패키지 — 범위+lockfile, 0.x 동안 마이너마다 수동 범위 상향 주의 (2) 프레임워크·Node — Renovate로 주기 갱신, 메이저는 이전 가이드 (3) 템플릿에서 복사된 파일 — 자동 경로 없음, **최대한 얇게**.
- 3층 줄이기 후보: `.gitlab-ci.yml`을 공용 CI 템플릿 `include`로, Dockerfile Node 버전 한 곳으로(또는 공용 베이스 이미지), `hooks.server.ts`의 압축 로직·hooks 합치기를 `@wiax/dashboard-core`로, `vite.config.ts` 반복 설정을 패키지 함수로.
- **Node 22 LTS 지원 종료 2027-04-30**: 고정 결정 "Node 22" 재검토 필요(Node 24 LTS). 템플릿 Dockerfile·`.gitlab-ci.yml`에 `node:22-alpine`.
- 템플릿에 Renovate 설정 추가, `.wiax/starter.json`·lockfile 기반 현황 수집 스크립트, 지원 정책 문서화.

### A-3. Svelte 5 규칙 (템플릿 확인 결과, 2026-12-23)

- 템플릿 코드는 Svelte 5 문법만 쓰지만, AGENTS.md·CLAUDE.md에 Svelte 5 규칙이 없고 `compilerOptions.runes` 강제도, eslint도 없다(예전 문법도 빌드 통과).
- 보완안: `vite.config.ts`에 `runes`를 `node_modules` 밖에서만 `true`로(SvelteKit 3에서 옵션 위치는 빌드로 확인 필요), AGENTS.md "코드" 절에 runes 규칙 추가. 담당 `template-builder`, 스냅샷 갱신 필요.
