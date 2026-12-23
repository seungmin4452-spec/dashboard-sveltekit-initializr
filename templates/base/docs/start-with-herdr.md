# herdr에서 __DASH_NAME__ 대시보드 작업 시작하기

스타터에서 받은 프로젝트를 [herdr](https://herdr.dev)(터미널에서 여러 코딩 에이전트를 함께 돌리는 도구) 안에서 Claude Code와 함께 개발하는 순서다.
일반적인 설정(레지스트리 토큰, 환경 변수, 배포)은 [README](../README.md), 팀 규칙은 [AGENTS.md](../AGENTS.md)를 기준으로 한다.

> herdr 명령과 단축키는 herdr 0.9.x 문서 기준이다. 버전이 바뀌면 `prefix+?`(단축키 목록)와 <https://herdr.dev/docs/>를 확인한다.

## 1. 한 번만 준비

| 준비물 | 확인 |
|---|---|
| Node 22, pnpm 10 | `node -v`, `corepack enable` 후 `pnpm -v` |
| `@wiax` 레지스트리 읽기 토큰 | GitLab 개인 액세스 토큰(`read_api`). 파일에 적지 않는다 |
| Claude Code | `claude --version` |
| herdr | 아래 설치 후 `herdr --version` |

herdr 설치(공식 설치 스크립트):

```sh
# macOS / Linux
curl -fsSL https://herdr.dev/install.sh | sh        # 또는 brew install herdr

# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -c "irm https://herdr.dev/install.ps1 | iex"
```

회사 PC 보안 정책상 설치 스크립트가 막히면 IT 담당자에게 설치 허용을 요청한다.

## 2. 프로젝트 받기

스타터 화면에서 이름·슬러그·조직 DB·기능을 고른 뒤

- **생성**으로 zip을 받아 작업 폴더에 풀거나,
- **공유… → CLI 명령**을 복사해 작업 폴더의 상위 폴더에서 실행한다.

그다음 git 저장소로 만들고 GitLab에 올린다(README "시작하기" 3번).

```sh
cd __DASH_SLUG__-dashboard
git init -b main
git add .
git commit -m "대시보드 스타터로 생성"
git remote add origin <dicconnex 가 알려 준 저장소 주소>
git push -u origin main
```

## 3. herdr 열기

프로젝트 폴더에서 herdr를 시작한다. 워크스페이스가 없으면 이 폴더로 하나가 자동으로 열린다.

```sh
cd __DASH_SLUG__-dashboard
herdr
```

- 워크스페이스 이름을 `__DASH_SLUG__`로 바꿔 두면 여러 프로젝트를 오갈 때 찾기 쉽다: `prefix+shift+w`.
- 기본 `prefix`는 `ctrl+b`다(먼저 `ctrl+b`를 눌렀다 떼고 다음 키를 누른다).

## 4. 권장 화면 배치 (패널 3개)

```
┌────────────────────────────┬──────────────────────┐
│ ① 에이전트: claude          │ ② 개발 서버: pnpm dev │
│                            ├──────────────────────┤
│                            │ ③ 확인: check / test │
└────────────────────────────┴──────────────────────┘
```

1. **처음 패널(①)** 에서 레지스트리 토큰을 넣고 의존성을 설치한 뒤 Claude Code를 연다.
   ```sh
   export NPM_TOKEN=<토큰>          # PowerShell: $env:NPM_TOKEN = '<토큰>'
   pnpm install                     # 처음 한 번. 생긴 pnpm-lock.yaml 은 커밋한다
   claude
   ```
   herdr가 에이전트를 자동으로 알아보고 옆 목록에 상태(`working` 일하는 중, `blocked` 입력·승인 기다림, `done` 끝남)를 보여 준다.
2. **`prefix+v`** 로 오른쪽에 패널(②)을 나눠 개발 서버를 띄운다.
   ```sh
   pnpm dev                         # http://localhost:5173/__DASH_SLUG__/
   ```
3. **`prefix+minus`** 로 아래에 패널(③)을 나눈다. 에이전트가 끝냈다고 하면 여기서 직접 확인한다.
   ```sh
   pnpm check && pnpm test && pnpm build
   ```

`NPM_TOKEN`은 그 패널의 셸에만 있다. 새 패널에서 `pnpm install`을 다시 할 때는 그 패널에도 넣는다.

> **사내 레지스트리가 아직 없을 때(개인 시험)**: 대시보드 스타터 저장소에서 `pnpm local:packages <이 앱 폴더>`를 실행하면 `@wiax` 패키지가 이 앱의 `vendor/`에 들어가고 `package.json`에 `pnpm.overrides`가 붙는다. 그러면 토큰 없이 `pnpm install`이 된다. 레지스트리가 생기면 `pnpm local:packages <이 앱 폴더> --remove`로 걷어 내고, `vendor/`와 overrides는 GitLab에 올리지 않는다.

## 5. 첫 업무: 예시 화면을 우리 업무로 바꾸기

생성된 앱에는 예시 화면 "실적 KPI"(데이터셋 `sample`)가 들어 있다. Claude Code는 저장소의 `CLAUDE.md`(= `AGENTS.md`) 규칙을 자동으로 읽는다. 처음 요청은 이렇게 시작하면 된다.

```text
README와 AGENTS.md를 읽고, 예시 데이터셋 sample을 우리 업무 데이터셋 <이름>으로 바꾸고 싶어.
컬럼은 <컬럼 목록>이야. 가상 데이터로 먼저 만들고, 계산은 model.ts 순수 함수와 시험으로,
끝나면 pnpm check / test / build 결과를 알려줘.
```

에이전트가 따르는 순서(README "구조"와 같음):

1. `src/lib/contracts.ts` — 데이터 계약(Zod 스키마)
2. `src/lib/server/fixture.ts` — 가상 데이터(실제 거래처·사람 이름 금지)
3. `src/lib/server/dashboard.ts` — 데이터셋 등록
4. `src/lib/model.ts` + `model.test.ts` — 계산 규칙과 시험
5. `src/routes/+page.*` — 화면(계산된 값을 표시만)

일하는 동안 ② 패널의 브라우저 화면이 바로 바뀐다. 에이전트가 `blocked`가 되면(옆 목록 표시) ① 패널로 가서 승인하거나 답한다.

## 6. 마무리와 올리기

```sh
pnpm check && pnpm test && pnpm build     # ③ 패널
git switch -c feat/<작업 이름>
git add -A && git commit -m "<무엇을 바꿨는지>"
git push -u origin feat/<작업 이름>        # GitLab 에서 MR → CI 통과 후 병합
```

`main`에 병합되면 GitLab CI가 install → check → test → build → docker 순서로 돈다(README "배포").

## 7. 나갔다가 다시 들어오기

- **나가기**: `prefix+q` 또는 터미널 창을 닫는다. 백그라운드 서버가 패널과 에이전트를 계속 돌린다.
- **다시 들어오기**: 아무 터미널에서 `herdr`.
- **모두 끄기**: `herdr server stop`. 다시 켜면 패널은 같은 폴더의 셸로 돌아오고, 지원되는 에이전트 세션은 이어서 열린다. PC를 다시 켜면 실행 중이던 `pnpm dev`는 다시 띄워야 한다.

## 8. 자주 쓰는 단축키 (`prefix` = `ctrl+b`)

| 하는 일 | 키 |
|---|---|
| 오른쪽 / 아래로 나누기 | `prefix+v` / `prefix+minus` |
| 패널 옮겨 다니기 | `prefix+h` `j` `k` `l` (마우스 클릭도 됨) |
| 패널 크게 보기 / 닫기 | `prefix+z` / `prefix+x` |
| 새 탭 / 다음·이전 탭 | `prefix+c` / `prefix+n`·`prefix+p` |
| 워크스페이스 목록 / 새 워크스페이스 | `prefix+w` / `prefix+shift+n` |
| 옆 목록 숨기기 | `prefix+b` |
| 나가기(detach) | `prefix+q` |
| 단축키 전체 보기 | `prefix+?` |

## 9. Windows에서 알아 둘 것

- 기본 셸은 `pwsh.exe`(없으면 Windows PowerShell 5.1)다. 위 명령의 PowerShell 표기(`$env:NPM_TOKEN = '...'`)를 쓴다.
- Windows Terminal에서 붙여넣기는 `ctrl+shift+v`.
- 한글 입력: 입력기 후보 창 위치가 어긋날 수 있다. prefix 키가 한글 상태에서 먹지 않으면 herdr 설정(`%APPDATA%\herdr\config.toml`)에 다음을 넣고 `herdr server reload-config`.
  ```toml
  [experimental]
  switch_ascii_input_source_in_prefix = true
  ```
- PowerShell에서 `cd`로 옮긴 폴더를 herdr가 바로 따라가지 못할 수 있다. 패널은 프로젝트 폴더에서 연다.

## 10. 지키는 것

- `.env`, 토큰, 웹훅 주소, 서비스 계정 JSON을 에이전트에게 열어 보게 하거나 대화에 붙여 넣지 않는다. 값은 사람이 셸이나 `.env`에 직접 넣는다.
- 실제 업무 데이터 파일을 저장소에 넣지 않는다(`data/`는 커밋되지 않는다).
- 여러 에이전트를 한 저장소에서 동시에 돌릴 때는 같은 파일을 고치지 않게 일을 나누거나, 브랜치·worktree를 따로 쓴다.
