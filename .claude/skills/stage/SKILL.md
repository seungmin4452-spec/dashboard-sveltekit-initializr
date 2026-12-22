---
name: stage
description: 대시보드 스타터의 한 단계(0, 1, 2, 3, ci)를 서브에이전트로 진행하고 검증까지 마친다. "/stage 0", "/stage 1", "/stage 3 log" 처럼 사용. 사용자가 단계 진행, 다음 단계, 스타터 구현 계속을 요청할 때 사용.
---

# 단계 진행 절차

인자: 단계(`0`, `1`, `2`, `3 <기능id>`, `ci`). 인자가 없으면 `docs/progress.md`에서 다음 미완료 단계를 고른다.

1. **준비**: `CLAUDE.md`, `docs/progress.md`, `docs/starter-dev-guide.md`의 해당 절을 읽는다. 앞 단계가 완료 기준을 통과하지 않았으면 멈추고 사용자에게 알린다.
2. **(0단계일 때만)** 워크스페이스 뼈대가 없으면 메인이 직접 만든다: 루트 `package.json`, `pnpm-workspace.yaml`(`packages/*`, `apps/*`), `.gitignore`, 원본에서 `packages/core`·`packages/ui`·`apps/feed` 복사(node_modules·빌드 산출물 제외). `pnpm install`이 되는지 확인.
3. **위임**: 단계별 담당에 Agent 도구로 맡긴다. 프롬프트에 지시서 절 번호, 입력, 쓰는 경로, 완료 기준, `docs/progress.md`의 관련 결정을 넣는다.
   - `0` → `package-publisher`
   - `1` → `template-builder`와 `generator-engineer` 병렬. 둘 다 끝나면 `generator-engineer`에 실제 템플릿으로 스냅샷 시험 갱신과 CLI 종단 확인을 다시 맡긴다.
   - `2` → `starter-web`
   - `3 <id>` → `feature-builder`(기능 하나). `crud`는 `auth`·`db` 완료 후. 끝나면 메인이 메타데이터의 `available: true`를 반영(또는 `generator-engineer`에 맡김).
   - `ci` → `starter-verifier`에 스타터 `.gitlab-ci.yml` 작성.
4. **검증 게이트**: `starter-verifier`와 `security-reviewer`를 병렬로 호출해 해당 단계 완료 기준과 6장 규칙을 확인한다.
5. **수정 반복**: 실패나 높음/중간 발견이 있으면 해당 담당 에이전트에 재현 명령과 함께 다시 맡기고 4로 돌아간다. 같은 문제로 두 번 넘게 실패하면 사용자에게 상황을 알리고 판단을 구한다.
6. **기록·커밋**: `docs/progress.md`의 단계 상태, 결정 사항, 남은 문제를 갱신하고, 단계 결과를 한 커밋으로 남긴다(`stage N: ...`). push는 사용자에게 묻는다.
7. **보고·멈춤**: 사용자에게 완료 기준별 결과(실행한 명령 포함)와 다음 단계를 짧게 보고하고, 다음 단계는 승인을 받은 뒤 시작한다.
   - `3 auth`가 끝나면 `starter-web`을 다시 불러 스타터 웹에 Google 로그인을 연결한다.
