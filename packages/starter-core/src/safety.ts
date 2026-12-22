import { StarterGenerateError } from './errors.ts';
import type { GeneratedFile } from './types.ts';

/** C0·DEL·C1 제어 문자, 줄 구분, 양방향 제어, 폭 없는 문자, BOM */
// eslint-disable-next-line no-control-regex
const UNSAFE_PATH_CHARS = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;
/** Windows에서 파일 이름에 쓸 수 없는 문자 (`\`·`/`는 따로 본다) */
const WINDOWS_INVALID_CHARS = /[<>:"|?*]/;
/** Windows 예약 장치 이름 (확장자와 무관하게 예약됨) */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/**
 * 상대 경로 검사. 문제가 있으면 이유를, 없으면 undefined.
 *
 * - '/' 구분, 빈 조각·'.'·'..' 금지, 절대 경로(/, \, C:, //) 금지, 역슬래시 금지
 * - 제어 문자(C0·C1), 줄 구분, 양방향·폭 없는 문자 금지
 * - Windows에서 만들 수 없는 경로: `< > : " | ? *`, 예약 장치 이름(CON, NUL, COM1 …), 끝의 점·공백
 */
export function pathProblem(path: string): string | undefined {
  if (path.length === 0) return '빈 경로';
  if (UNSAFE_PATH_CHARS.test(path)) return '제어·양방향·폭 없는 문자가 들어 있음';
  if (path.includes('\\')) return '역슬래시(\\) 경로';
  if (path.startsWith('/')) return '절대 경로';
  if (/^[A-Za-z]:/.test(path)) return '드라이브 경로';
  if (WINDOWS_INVALID_CHARS.test(path)) return 'Windows에서 쓸 수 없는 문자(< > : " | ? *)';
  const segments = path.split('/');
  if (segments.some((s) => s === '')) return '빈 경로 조각';
  if (segments.some((s) => s === '..')) return "'..' 경로 탈출";
  if (segments.some((s) => s === '.')) return "'.' 경로 조각";
  if (segments.some((s) => s.endsWith('.') || s.endsWith(' '))) return '끝이 점·공백인 경로 조각';
  // Windows는 확장자 앞 공백도 무시한다('con .txt' = CON).
  if (segments.some((s) => WINDOWS_RESERVED.test((s.split('.')[0] ?? '').trimEnd()))) return 'Windows 예약 장치 이름';
  return undefined;
}

const DATA_EXTENSIONS = new Set([
  'csv', 'tsv', 'xls', 'xlsx', 'xlsm', 'parquet', 'sqlite', 'sqlite3', 'db',
  'sql', 'dump', 'bak', 'jsonl', 'ndjson', 'log',
]);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'bz2', 'xz']);
const SECRET_EXTENSIONS = new Set(['pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'env']);
const SECRET_JSON_NAMES = [/service[-_.]?account/i, /^credentials?\.json$/i, /^client[-_]?secret/i, /^token\.json$/i];
/** 이 폴더 아래에는 어떤 파일도 두지 않는다 */
const FORBIDDEN_DIRS = new Set(['data', 'logs']);

function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

function extension(name: string): string {
  const i = name.lastIndexOf('.');
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase();
}

/**
 * `.npmrc`류의 인증 값. 구분자 `=`·`:`, 대소문자 무시, 값이 따옴표로 싸여 있으면 벗겨서 본다.
 * `${VAR}`·`$VAR` 참조만 허용한다.
 */
const NPMRC_AUTH = /(?:_authToken|_auth|_password)["'`]?[ \t]*[=:][ \t]*("[^"\n]*"|'[^'\n]*'|`[^`\n]*`|[^\s"'`]*)/gi;
const ENV_REFERENCE = /^\$(\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)$/;

function unquote(value: string): string {
  const q = value[0];
  return value.length >= 2 && (q === '"' || q === "'" || q === '`') && value.endsWith(q) ? value.slice(1, -1) : value;
}

const SECRET_PATTERNS: [RegExp, string][] = [
  [/"type"\s*:\s*"service_account"/, '서비스 계정 키 형태의 내용'],
  [/"private_key"\s*:/, '서비스 계정 키 형태의 내용'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '개인 키 내용'],
  // 첫 문자 클래스에서 ?를 빼고 길이 상한을 둬 이차 시간 역추적을 막는다.
  [/chat\.googleapis\.com\/v1\/spaces\/[^\s"'`?]{1,200}\?[^\s"'`]{0,500}?key=/i, 'Chat 웹훅 주소'],
  [/\bnpm_[0-9A-Za-z]{36}\b/, 'npm 토큰'],
  [/hooks\.slack\.com\/[A-Za-z0-9]/i, 'Slack 웹훅 주소'],
  [/\bglpat-[0-9A-Za-z_-]{10,}/, 'GitLab 토큰'],
  [/\bghp_[0-9A-Za-z]{20,}/, 'GitHub 토큰'],
  [/\bgithub_pat_[0-9A-Za-z_]{20,}/, 'GitHub 토큰'],
  [/\bAIza[0-9A-Za-z_-]{30,}/, 'Google API 키'],
  [/\bxox[bap]-[0-9A-Za-z-]{10,}/, 'Slack 토큰'],
];

/** 비밀값 형태가 내용에 있으면 이유를 돌려준다. */
function contentProblem(file: GeneratedFile): string | undefined {
  if (typeof file.content !== 'string') return undefined;
  const text = file.content;
  for (const [re, reason] of SECRET_PATTERNS) if (re.test(text)) return reason;
  for (const m of text.matchAll(NPMRC_AUTH)) {
    const value = unquote(m[1] ?? '').trim();
    if (value !== '' && !ENV_REFERENCE.test(value)) return '레지스트리 인증 값(환경 변수 참조가 아님)';
  }
  return undefined;
}

/**
 * 생성 결과에 넣으면 안 되는 파일인지 본다. 문제가 있으면 이유를, 없으면 undefined.
 *
 * - `.env`, `.env.*`, `*.env`, `.envrc` (대소문자 무시, 정확히 `.env.example`만 허용)
 * - 서비스 계정·자격 증명 JSON(이름 또는 내용), 키·인증서 파일
 * - `data/`·`logs/` 아래의 모든 파일
 * - 데이터 파일: csv·tsv·xls(x)·parquet·sqlite·db·sql·dump·bak·jsonl·ndjson·log, 이름에 snapshot이 든 json
 * - 압축 파일: zip·gz·tgz·tar·7z·rar 등
 * - 내용에 서비스 계정 키·개인 키·웹훅 주소·토큰, `.npmrc` 인증 값(`${VAR}` 참조 제외)
 */
export function forbiddenReason(file: GeneratedFile): string | undefined {
  const name = basename(file.path);
  const lower = name.toLowerCase();
  const ext = extension(lower);
  const dirs = file.path.toLowerCase().split('/').slice(0, -1);

  if (name !== '.env.example' && (lower === '.env' || lower.startsWith('.env.') || lower === '.envrc')) {
    return '.env 파일';
  }
  if (dirs.some((d) => FORBIDDEN_DIRS.has(d))) return 'data/·logs/ 아래 파일';
  if (SECRET_EXTENSIONS.has(ext)) return '키·인증서·env 파일';
  if (DATA_EXTENSIONS.has(ext)) return '데이터 파일';
  if (ARCHIVE_EXTENSIONS.has(ext)) return '압축 파일';
  if (ext === 'json') {
    if (SECRET_JSON_NAMES.some((re) => re.test(name))) return '자격 증명 JSON';
    if (lower.includes('snapshot')) return 'JSON 스냅샷';
  }
  return contentProblem(file);
}

/** 경로·금지 파일을 한꺼번에 검사하고, 하나라도 있으면 `StarterGenerateError`를 던진다. */
export function assertSafeFiles(files: readonly GeneratedFile[]): void {
  const badPaths: string[] = [];
  const forbidden: string[] = [];
  const seen = new Map<string, string>();
  for (const file of files) {
    // Windows·macOS는 대소문자를 구분하지 않으므로 대소문자만 다른 경로도 겹침으로 본다.
    const folded = file.path.toLowerCase();
    const prev = seen.get(folded);
    if (prev !== undefined) badPaths.push(`${JSON.stringify(file.path)}: ${JSON.stringify(prev)}와(과) 겹치는 경로`);
    seen.set(folded, file.path);
    const p = pathProblem(file.path);
    if (p) {
      badPaths.push(`${JSON.stringify(file.path)}: ${p}`);
      continue;
    }
    const f = forbiddenReason(file);
    if (f) forbidden.push(`${file.path}: ${f}`);
  }
  if (badPaths.length > 0) {
    throw new StarterGenerateError('invalid-path', '생성 결과에 허용되지 않는 경로가 있습니다.', badPaths);
  }
  if (forbidden.length > 0) {
    throw new StarterGenerateError('forbidden-file', '생성 결과에 넣으면 안 되는 파일이 있습니다.', forbidden);
  }
}
