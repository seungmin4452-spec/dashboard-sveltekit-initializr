import {
  FEATURE_ID_PATTERN,
  NAME_ALLOWED_PATTERN,
  NAME_MAX_LENGTH,
  ORG_DB_PATTERN,
  SLUG_PATTERN,
} from '@wiax/starter-core/pure';
import type { StarterRequestValues } from './query.ts';

/**
 * 같은 결과를 만드는 CLI 명령(공유 계약 형식, 보안 M1·L5 반영).
 *
 *   pnpm create @wiax/dashboard <slug> --name "<name>" --slug <slug> --org-db <orgDb> --features=<a,b> --yes
 *
 * - name은 큰따옴표로 감싼다. 작은따옴표는 cmd.exe에서 따옴표가 아니라 `&`로 명령 주입이 된다.
 *   name 허용 목록에 `$`·백틱·`\`·`!`·`"`·`%`가 없어 bash·PowerShell·cmd 모두 안전하다.
 * - 기능은 언제나 `--features=` 꼴(빈 목록은 `--features=`). PowerShell이 빈 인자 `''`를 버리기 때문.
 * - starter-core 패턴으로 다시 검사하고, 맞지 않으면 명령을 만들지 않는다(이중 방어).
 */
export function cliCommand(req: StarterRequestValues): string {
  const nameOk =
    NAME_ALLOWED_PATTERN.test(req.name) &&
    [...req.name].length <= NAME_MAX_LENGTH &&
    req.name.trim() === req.name;
  if (!nameOk) throw new Error('이름을 명령으로 옮길 수 없습니다.');
  if (!SLUG_PATTERN.test(req.slug)) throw new Error('슬러그를 명령으로 옮길 수 없습니다.');
  if (!ORG_DB_PATTERN.test(req.orgDb)) throw new Error('조직 DB 이름을 명령으로 옮길 수 없습니다.');
  if (!req.features.every((id) => FEATURE_ID_PATTERN.test(id))) throw new Error('기능 id를 명령으로 옮길 수 없습니다.');
  return [
    'pnpm create @wiax/dashboard',
    req.slug,
    `--name "${req.name}"`,
    `--slug ${req.slug}`,
    `--org-db ${req.orgDb}`,
    `--features=${req.features.join(',')}`,
    '--yes',
  ].join(' ');
}
