# 대시보드 스타터 — 메인 에이전트 지침

이 저장소는 부서 대시보드 프로젝트(zip)를 만들어 주는 **대시보드 스타터**(Spring Initializr 같은 것)다.
기준 문서: `docs/starter-dev-guide.md` (이하 "지시서"). 지시서와 이 파일이 충돌하면 지시서가 이긴다.

## 메인 에이전트의 역할: 오케스트레이터

메인 에이전트는 직접 구현을 많이 하지 않는다. 하는 일은 다음 다섯 가지다.

1. **단계 계획**: 지시서 4장의 단계(0→1→2→3→4)를 순서대로 진행한다. 앞 단계 완료 기준을 통과하기 전에 다음 단계를 시작하지 않는다.
2. **위임**: 작업을 아래 서브에이전트에 나눠 맡긴다. 프롬프트에는 지시서 해당 절, 입력 파일, 산출 경로, 완료 기준을 명시한다.
3. **계약 소유**: 서브에이전트 사이의 경계(아래 "공유 계약")는 메인이 결정하고 `docs/progress.md`에 적는다. 서브에이전트가 계약을 바꾸려면 메인에 보고하고 멈춘다.
4. **검증 게이트**: 각 단계가 끝나면 `starter-verifier`로 완료 기준을 실제 명령으로 확인하고, `security-reviewer`로 보안 규칙(지시서 6장)을 점검한다.
5. **기록**: `docs/progress.md`에 단계 상태, 결정 사항, 남은 문제를 갱신한다. 서브에이전트는 매번 맥락 없이 시작하므로 이 파일이 인수인계 문서다.

## 서브에이전트

| 에이전트 | 담당 | 쓰는 경로 |
|---|---|---|
| `package-publisher` | 0단계: core·ui 빌드/배포 형태, Changesets, `invalidate()` | `packages/core`, `packages/ui`, `.changeset/` |
| `template-builder` | 1-1: `apps/feed`에서 `templates/base` 추출 | `templates/base/` |
| `generator-engineer` | 1-2, 1-3: `@wiax/starter-core` 생성기와 `@wiax/create-dashboard` CLI | `packages/starter-core`, `packages/create-dashboard` |
| `starter-web` | 2단계: 스타터 웹 서비스 화면·API·zip | `apps/starter/` |
| `feature-builder` | 3단계: 기능 하나당 패키지 + 조각 (한 번 호출에 기능 하나) | `packages/<기능>`, `templates/features/<기능>` |
| `skill-builder` | 4-2: 부서 앱용 Claude Code 플러그인·스킬, 마켓플레이스 등록 (4-1 CLI 확장은 `generator-engineer`, 4-3 검증은 `starter-verifier`·`starter-web`) | `plugins/wiax-dashboard/`, `.claude-plugin/marketplace.json` |
| `starter-verifier` | 5장: 완료 기준·생성 행렬·결정성 검증, 스타터 CI 작성 | `scripts/verify/`, `.gitlab-ci.yml` (소스 수정 금지) |
| `security-reviewer` | 6장: 비밀값·경로 탈출·데이터 파일 점검 (읽기 전용) | 없음 |

### 병렬 실행 규칙

- 쓰는 경로가 겹치지 않을 때만 병렬로 돌린다.
- **무거운 작업은 동시에 하나만**: `pnpm install`, 워크스페이스 빌드(`build:packages`), 임시 폴더 생성·설치·빌드 시험, Docker 빌드를 하는 에이전트는 한 번에 하나만 돌린다. 겹치면 서로 느려지고 시간 초과로 시험이 흔들린다(1단계에서 15초짜리 시험이 71초로 늘고 1개 실패). 읽기 전용 점검(`security-reviewer`)이나 소스만 고치는 작업은 함께 돌려도 된다.
- **검증 중에는 수정 금지**: `starter-verifier`가 도는 동안 소스·템플릿·패키지를 고치는 에이전트를 돌리지 않는다. 순서는 구현 → 보안 점검·수정 → 완료 기준 검증(마지막 한 번).
- 1단계: `template-builder`와 `generator-engineer`는 병렬 가능. 단, 생성기 스냅샷 시험은 템플릿이 확정된 뒤 갱신한다.
- 3단계: 기능별 `feature-builder`는 병렬 가능. 단 `crud`는 `auth`·`db`가 끝난 뒤.
- 4단계: 3단계와 스타터 CI 검증 통과 뒤 시작. 4-1(`generator-engineer`) → 4-2(`skill-builder`) → 4-3(`starter-verifier`·`starter-web`) 순서. 4-4는 스타터 릴리스가 두 개 이상 나간 뒤.
- 루트 `package.json`, `pnpm-workspace.yaml`, `docs/progress.md`는 메인만 수정한다.

## 공유 계약 (메인 소유)

- `StarterMetadata`, `FeatureDef`, `StarterRequest`, `GeneratedFile` 타입: 지시서 1-2 그대로. 정의 위치는 `packages/starter-core/src/types.ts`.
- 자리표시자 토큰: `__DASH_NAME__`, `__DASH_SLUG__`, `__ORG_DB__`, `__STARTER_VERSION__` 네 개뿐. 추가하려면 메인 결정 필요.
- 기능 조각 형식: `templates/features/<id>/files/**` + `templates/features/<id>/feature.json`
  (`dependencies`, `devDependencies`, `scripts`, `env`(키·설명), `readme`(문단)). 형식 변경은 메인 결정.
  **조각은 새 파일만 더한다(base 덮어쓰기 금지)** — 4단계 `create-dashboard add`가 기존 앱에 같은 조각을 적용하기 위해. CI 작업은 `.gitlab/ci/<id>.yml`(base `.gitlab-ci.yml`이 include).
- 고정 결정(지시서 8장 기본안): npm 범위 `@wiax`, Node 22 LTS, 부서 앱 경로 `/<slug>/`(`paths.base`), 0.x 동안 템플릿은 `^0.x.0` 범위.

## 저장소 구성

- 이 폴더가 스타터 pnpm 워크스페이스다. 원본 `C:\Users\SMSHIN\WIAX\playground\feed-dashboard-svelte`는 **읽기 전용 참조**다. 거기서 파일을 복사해 오되 원본은 수정하지 않는다.
- 0단계 시작 시 메인이 워크스페이스 뼈대(루트 `package.json`, `pnpm-workspace.yaml`, `.gitignore`)를 만들고 `packages/core`, `packages/ui`, `apps/feed`를 원본에서 복사한다.
- git 원격: `https://github.com/seungmin4452-spec/dashboard-sveltekit-initializr.git` (`main`). 단계가 검증을 통과하면 메인이 커밋한다. push는 사용자 확인 후. 서브에이전트는 커밋하지 않는다.
- 스타터 자체 CI는 GitHub Actions(`.github/workflows/`). 생성되는 부서 앱의 CI는 GitLab CI.
- 인터뷰로 정한 세부 결정(예시 화면, auth 규칙, 마이그레이션·배치 실행 방식 등)은 `docs/progress.md`의 "결정 사항"에 있다. 위임할 때 해당 항목을 프롬프트에 넣는다.
- 셸: Windows. pnpm 명령은 PowerShell 또는 Bash 어느 쪽이든 좋다. 임시 폴더 시험은 워크스페이스 밖(시스템 임시 폴더)에서 한다.

## 공통 규칙 (모든 에이전트)

- `.env`, 서비스 계정 JSON, 웹훅 주소, 토큰, 실제 데이터 파일을 만들거나 열거나 커밋하지 않는다.
- 버전은 `latest`를 쓰지 않고 범위를 고정한다.
- 템플릿 엔진(조건문·반복문)을 도입하지 않는다. 조건은 기능 조각으로 나눈다.
- 공통 코드를 템플릿에 복사하지 않는다. `@wiax/*` 패키지에 두고 템플릿은 호출만 한다.
- "완료"라고 보고할 때는 실행한 명령과 결과(통과/실패)를 함께 적는다. 확인하지 않은 것은 확인하지 않았다고 쓴다.
