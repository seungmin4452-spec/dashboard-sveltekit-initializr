# Changesets: 변경 기록과 버전 정책

배포 대상 패키지(`packages/*`의 `@wiax/*`)는 [Changesets](https://github.com/changesets/changesets)로 버전과 `CHANGELOG.md`를 관리한다.
`apps/*`처럼 `"private": true`인 패키지는 버전을 올리지 않는다(`privatePackages.version: false`).

## 버전 정책

지금은 모든 패키지가 **0.x**다. 0.x 동안은 다음처럼 본다.

| 변경 | 올릴 자리 | 예 |
|---|---|---|
| **깨지는 변경** (이름·인자·반환 형태 변경, 제거, 가져오는 경로 변경, 필요한 peer 범위 상향) | **minor** | 0.1.3 → 0.2.0 |
| 기능 추가 (기존 코드는 그대로 동작) | patch | 0.1.3 → 0.1.4 |
| 버그 수정, 문서, 내부 정리 | patch | 0.1.3 → 0.1.4 |

- 0.x 동안 기능 추가와 버그 수정은 모두 patch다. "minor = 깨지는 변경" 하나만 기억하면 된다.
- 깨지는 변경의 changeset 본문에는 **옮기는 방법**(무엇을 어떻게 고치면 되는지)을 적는다.
- 1.0.0부터는 일반 semver(major = 깨지는 변경, minor = 기능 추가, patch = 수정)로 바꾼다. 1.0 전환은 팀이 정한다.

### 템플릿·부서 앱의 버전 범위

스타터가 만드는 부서 앱(`templates/base` 등)은 `@wiax/*`를 **`^0.x.0`** 범위로 고정한다.

```json
"@wiax/dashboard-core": "^0.2.0"
```

npm semver에서 `^0.2.0`은 `>=0.2.0 <0.3.0`이다. 즉 patch(기능 추가·수정)는 자동으로 받고, minor(깨지는 변경)는 받지 않는다.
패키지의 minor를 올리면 스타터 템플릿의 범위도 함께 올리고, 기존 부서 앱에는 옮기는 방법을 안내한다.

## 작업 순서

1. 패키지를 고친 브랜치에서 changeset을 추가한다.
   ```sh
   pnpm changeset          # 대화형: 패키지와 올릴 자리(patch/minor)를 고르고 요약을 쓴다
   ```
   `.changeset/<이름>.md`가 생긴다. 코드와 함께 커밋한다.
2. 배포할 때 버전을 올린다.
   ```sh
   pnpm changeset version  # package.json 버전을 올리고 CHANGELOG.md를 쓰고 changeset 파일을 지운다
   pnpm install            # 잠금 파일 갱신
   ```
3. 배포한다(GitLab CI에서, 토큰은 CI 변수로만 주입).
   ```sh
   pnpm changeset publish  # 각 패키지에서 prepack(build) → publish
   ```

## 레지스트리와 토큰

- 각 패키지의 `publishConfig.registry`가 GitLab npm 레지스트리 주소다. **지금은 자리 값**(`https://gitlab.example.com/api/v4/projects/0/packages/npm/`)이다. 레지스트리가 준비되면 실제 프로젝트 ID로 바꾼다.
- 토큰은 저장소의 어떤 파일에도 넣지 않는다. CI에서는 `CI_JOB_TOKEN` 또는 마스킹된 CI 변수로 `.npmrc`를 그 자리에서 만들어 쓴다.
