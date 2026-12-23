---
name: stage
description: 대시보드 스타터의 한 단계(0, 1, 2, 3, 4, ci)를 서브에이전트로 진행하고 검증까지 마친다. "/stage 0", "/stage 1", "/stage 3 log", "/stage 4-1" 처럼 사용. 사용자가 단계 진행, 다음 단계, 스타터 구현 계속을 요청할 때 사용.
---

# 단계 진행 절차

인자: 단계(`0`, `1`, `2`, `3 <기능id>`, `4-1`~`4-4`, `ci`). 인자가 없으면 `docs/progress.md`에서 다음 미완료 단계를 고른다.

1. **준비**: `CLAUDE.md`, `docs/progress.md`, `docs/starter-dev-guide.md`의 해당 절을 읽는다. 앞 단계가 완료 기준을 통과하지 않았으면 멈추고 사용자에게 알린다.
2. **(0단계일 때만)** 워크스페이스 뼈대가 없으면 메인이 직접 만든다: 루트 `package.json`, `pnpm-workspace.yaml`(`packages/*`, `apps/*`), `.gitignore`, 원본에서 `packages/core`·`packages/ui`·`apps/feed` 복사(node_modules·빌드 산출물 제외). `pnpm install`이 되는지 확인.
3. **계약 정하기**: 위임 전에 이 단계의 공유 계약을 `docs/progress.md`에 적는다. 산출물이 배포·묶음 형태(npm 패키지, zip, Docker 이미지)로 나가면, 계약을 확정하기 전에 그 형태에서 실제로 무엇이 남고 빠지는지 먼저 확인하거나 담당에게 첫 작업으로 확인시킨다(예: `pnpm pack`은 `.npmrc`·`.gitignore`를 빼고 하위 `.gitignore`를 적용한다).
4. **위임**: 단계별 담당에 Agent 도구로 맡긴다. 프롬프트에 지시서 절 번호, 입력, 쓰는 경로, 완료 기준, `docs/progress.md`의 관련 결정을 넣는다.
   - 구현 담당을 병렬로 돌릴 때는 각자 자기 패키지의 check·test까지만 자체 확인하게 하고, 임시 폴더 설치·빌드 종단 시험은 병렬 담당이 모두 끝난 뒤 한 에이전트에게만 맡긴다(CLAUDE.md "무거운 작업은 동시에 하나만").
   - `0` → `package-publisher`
   - `1` → `template-builder`와 `generator-engineer` 병렬. 둘 다 끝나면 `generator-engineer`에 실제 템플릿으로 스냅샷 시험 갱신과 CLI 종단 확인을 다시 맡긴다.
   - `2` → `starter-web`
   - `3 <id>` → `feature-builder`(기능 하나). `crud`는 `auth`·`db` 완료 후. 끝나면 메인이 메타데이터의 `available: true`를 반영(또는 `generator-engineer`에 맡김).
   - `4-1` → `generator-engineer`(CLI `--json`·`metadata`·`--dry-run`·`add`·종료 코드). `4-2` → `skill-builder`. `4-3` → `starter-verifier`(스킬 평가·웹·CLI·스킬 동일성)와 `starter-web`("Claude Code에서 계속하기"). `4-4` → `generator-engineer`(upgrade) 다음 `skill-builder`(dashboard-upgrade), 스타터 릴리스 2개 이상 뒤. 세부는 `docs/skill-design.md`.
   - `ci` → `starter-verifier`에 스타터 CI(GitHub Actions `.github/workflows/`) 작성.
5. **보안 점검 먼저**: 구현이 끝나면 `security-reviewer`만 먼저 호출한다(읽기 전용이라 가볍다). 높음·중간 발견은 담당 에이전트에 재현 방법과 함께 맡겨 고치고, 고친 뒤 필요하면 보안 재점검을 한 번 더 한다. 낮음은 이 단계에서 고칠지 메인이 정하고, 고친다면 이때 함께 고친다.
6. **완료 기준 검증은 마지막에 한 번**: 소스 수정이 모두 끝나 코드가 멈춘 뒤에 `starter-verifier`를 호출한다. 검증이 도는 동안에는 어떤 에이전트도 소스·템플릿·패키지를 고치지 않는다(바뀌는 중인 코드를 검증하면 결과를 믿을 수 없어 재검증해야 한다). 실패하면 담당에게 재현 명령과 함께 맡겨 고친 뒤 검증을 다시 한다. 같은 문제로 두 번 넘게 실패하면 사용자에게 상황을 알리고 판단을 구한다.
   - 이미 있는 검증 스크립트(`scripts/verify/stageN.mjs`)로 충분한 재검증은 에이전트를 부르지 않고 메인이 직접 실행한다(에이전트가 맥락을 다시 읽는 시간을 줄인다). 새 단계의 검증 항목을 만들거나 스크립트를 고칠 때만 `starter-verifier`를 부른다.
   - Docker 데몬이 필요한 항목(이미지 빌드 등)이 있으면 검증을 띄우기 전에 사용자에게 데몬을 켜 달라고 요청한다.
7. **기록·커밋**: `docs/progress.md`의 단계 상태, 결정 사항, 남은 문제를 갱신하고, 단계 결과를 한 커밋으로 남긴다(`stage N: ...`). push는 사용자에게 묻는다.
8. **보고·멈춤**: 사용자에게 완료 기준별 결과(실행한 명령 포함)와 다음 단계를 짧게 보고하고, 다음 단계는 승인을 받은 뒤 시작한다.
   - `3 auth`가 끝나면 `starter-web`을 다시 불러 스타터 웹에 Google 로그인을 연결한다.
