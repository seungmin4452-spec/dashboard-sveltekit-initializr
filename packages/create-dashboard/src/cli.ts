import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import {
  StarterGenerateError,
  StarterValidationError,
  checkRequest,
  defaultFeatures,
  defaultMetadata,
  generate,
  nameSchema,
  orgDbSchema,
  resolveFeatures,
  slugSchema,
  type StarterIssue,
  type StarterMetadata,
  type StarterRequest,
  type TemplateSet,
} from '@wiax/starter-core';

export interface Prompter {
  text(opts: { message: string; initialValue?: string; validate: (v: string) => string | undefined }): Promise<string>;
  multiselect(opts: {
    message: string;
    options: { value: string; label: string; hint?: string }[];
    initialValues: string[];
  }): Promise<string[]>;
  intro(message: string): void;
}

export interface RunIO {
  cwd: string;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  /** 질문형일 때 쓰는 입력. 주지 않으면 @clack/prompts. */
  prompter?: Prompter;
  /** 시험용: 묶인 템플릿 대신 */
  templates?: TemplateSet;
  /** 시험용: 메타데이터 */
  metadata?: StarterMetadata;
  /** 시험용: 생성 시각 */
  now?: Date;
}

export class CliError extends Error {}

/** 질문 중 취소(Ctrl+C) */
export class CancelledError extends Error {}

const HELP = `사용법: create-dashboard [폴더] [옵션]

  pnpm create @wiax/dashboard                       질문형
  pnpm create @wiax/dashboard feed --name 사료영업본부 --features auth,log --yes

옵션
  --name <이름>        대시보드 이름 (1~40자)
  --slug <슬러그>      경로·패키지 이름 (기본값: 폴더 이름)
  --org-db <이름>      조직 DB 이름 (기본값: 슬러그의 - 를 _ 로)
  --features <a,b>     켤 기능 (쉼표 구분, 기본값: 기본 선택 기능)
  -y, --yes            질문 없이 기본값으로 진행
  --force              비어 있지 않은 폴더에도 쓰기 (같은 경로의 파일을 덮어씀)
  -h, --help           도움말
  -v, --version        버전`;

function cliVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}

function issueText(issues: StarterIssue[]): string {
  return issues.map((i) => `  - ${i.path.length > 0 ? `${i.path.join('.')}: ` : ''}${i.message}`).join('\n');
}

function zodCheck(schema: { safeParse(v: unknown): { success: boolean; error?: { issues: { message: string }[] } } }) {
  return (v: string): string | undefined => {
    const r = schema.safeParse(v);
    return r.success ? undefined : r.error?.issues[0]?.message;
  };
}

function parseFeatureList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** 폴더가 없거나 비어 있으면 통과. 비어 있지 않으면 --force 없이는 CliError. */
function checkTarget(target: string, force: boolean): 'new' | 'empty' | 'forced' {
  if (!existsSync(target)) return 'new';
  if (!statSync(target).isDirectory()) throw new CliError(`같은 이름의 파일이 있습니다: ${target}`);
  if (readdirSync(target).length === 0) return 'empty';
  if (!force) {
    throw new CliError(`대상 폴더가 비어 있지 않습니다: ${target}\n덮어쓰려면 --force를 붙이세요 (같은 경로의 파일을 덮어씁니다).`);
  }
  return 'forced';
}

/**
 * 쓰기 전에 모든 경로를 먼저 검사한다(하나라도 문제면 아무것도 쓰지 않음).
 * 대상 폴더 아래의 이미 있는 조상 폴더·파일이 심볼릭 링크·정션이면 거부한다(--force로 폴더 밖에 쓰는 것 방지).
 * 하드 링크(링크 수 2 이상)인 기존 파일도 덮어쓰지 않는다.
 */
function writeFiles(target: string, files: readonly { path: string; content: string | Uint8Array }[]): void {
  mkdirSync(target, { recursive: true });
  const root = realpathSync(target);
  const checked = new Set<string>();
  const plan: { abs: string; content: string | Uint8Array }[] = [];

  for (const file of files) {
    const segments = file.path.split('/');
    if (segments.some((s) => s === '' || s === '.' || s === '..') || file.path.includes('\\') || isAbsolute(file.path)) {
      throw new CliError(`대상 폴더 밖으로 쓰려는 경로가 있습니다: ${file.path}`);
    }
    let cur = root;
    segments.forEach((seg, i) => {
      cur = resolve(cur, seg);
      const last = i === segments.length - 1;
      if (!last && checked.has(cur)) return;
      const st = lstatSync(cur, { throwIfNoEntry: false });
      if (st) {
        if (st.isSymbolicLink()) {
          throw new CliError(`대상 폴더 안에 심볼릭 링크·정션이 있어 쓰지 않습니다: ${relative(root, cur)}`);
        }
        if (!last && !st.isDirectory()) throw new CliError(`폴더 자리에 파일이 있습니다: ${relative(root, cur)}`);
        if (last && !st.isFile()) throw new CliError(`파일 자리에 파일이 아닌 것이 있습니다: ${relative(root, cur)}`);
        if (last && st.nlink > 1) throw new CliError(`하드 링크된 파일은 덮어쓰지 않습니다: ${relative(root, cur)}`);
      }
      if (!last) checked.add(cur);
    });
    const rel = relative(root, cur);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
      throw new CliError(`대상 폴더 밖으로 쓰려는 경로가 있습니다: ${file.path}`);
    }
    plan.push({ abs: cur, content: file.content });
  }

  for (const { abs, content } of plan) {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}

async function defaultPrompter(): Promise<Prompter> {
  const p = await import('@clack/prompts');
  function unwrap<T>(v: T | symbol): T {
    if (typeof v === 'symbol' || p.isCancel(v)) {
      p.cancel('취소했습니다.');
      throw new CancelledError('취소했습니다.');
    }
    return v;
  }
  return {
    intro: (m) => p.intro(m),
    text: async (o) =>
      unwrap<string>(await p.text({ message: o.message, initialValue: o.initialValue, validate: (v) => o.validate(v ?? '') })),
    multiselect: async (o) =>
      unwrap<string[]>(
        await p.multiselect({
          message: o.message,
          options: o.options,
          initialValues: o.initialValues,
          required: false,
        }),
      ),
  };
}

function nextSteps(dirArg: string, slug: string): string[] {
  return [
    '',
    '다음 할 일',
    `  1. cd ${dirArg}`,
    '  2. pnpm install',
    `  3. pnpm dev               예시 화면과 /api/datasets/sample 확인 (배포 경로는 /${slug}/)`,
    '  4. Google Chat 스페이스를 만들고 웹훅을 만든다 (웹훅 주소는 파일·저장소에 넣지 않는다)',
    '  5. dicconnex에서 저장소를 만들고 이 폴더를 올린다',
    '  6. GitLab CI 변수 CHAT_WEBHOOK_URL 등록 (Masked, 값은 4에서 만든 웹훅 주소)',
    '',
    '로컬 설정이 필요하면 .env.example을 .env로 복사해 값을 채운다 (.env는 커밋하지 않는다).',
  ];
}

/**
 * CLI 본체. 종료 코드를 돌려준다(0 성공, 1 실패, 130 취소).
 * 파일만 쓰고 `pnpm install`은 하지 않는다.
 */
export async function run(argv: string[], io: RunIO): Promise<number> {
  try {
    return await runInner(argv, io);
  } catch (e) {
    if (e instanceof CancelledError) return 130;
    if (e instanceof CliError) {
      io.stderr(e.message);
      return 1;
    }
    if (e instanceof StarterValidationError) {
      io.stderr(`입력이 올바르지 않습니다.\n${issueText(e.issues)}`);
      return 1;
    }
    if (e instanceof StarterGenerateError) {
      io.stderr(`프로젝트를 만들 수 없습니다.\n${e.message}`);
      return 1;
    }
    throw e;
  }
}

async function runInner(argv: string[], io: RunIO): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        name: { type: 'string' },
        slug: { type: 'string' },
        'org-db': { type: 'string' },
        features: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        force: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (e) {
    throw new CliError(`${(e as Error).message}\n\n${HELP}`);
  }
  const { values, positionals } = parsed;

  if (values.help) {
    io.stdout(HELP);
    return 0;
  }
  if (values.version) {
    io.stdout(cliVersion());
    return 0;
  }
  if (positionals.length > 1) throw new CliError(`폴더는 하나만 줄 수 있습니다: ${positionals.join(' ')}`);

  const meta = io.metadata ?? defaultMetadata;
  const yes = values.yes === true;
  const force = values.force === true;
  const dirArg = positionals[0];

  // 폴더를 줬으면 질문 전에 먼저 확인한다.
  if (dirArg !== undefined) checkTarget(resolve(io.cwd, dirArg), force);

  const dirSlug = dirArg !== undefined ? basename(resolve(io.cwd, dirArg)) : undefined;
  const prompter = yes ? undefined : (io.prompter ?? (await defaultPrompter()));
  prompter?.intro('대시보드 스타터');

  // 1. 이름
  let name = values.name;
  if (name === undefined) {
    if (prompter) {
      name = await prompter.text({ message: '대시보드 이름 (예: 사료영업본부)', validate: zodCheck(nameSchema) });
    } else {
      name = values.slug ?? dirSlug;
      if (name === undefined) throw new CliError('--yes로 진행하려면 폴더 이름이나 --name·--slug가 필요합니다.');
    }
  }

  // 2. 슬러그
  let slug = values.slug;
  if (slug === undefined) {
    if (prompter) {
      slug = await prompter.text({
        message: '슬러그 (경로·패키지 이름, 영문 소문자·숫자·-)',
        initialValue: dirSlug,
        validate: zodCheck(slugSchema),
      });
    } else {
      slug = dirSlug;
      if (slug === undefined) throw new CliError('--yes로 진행하려면 폴더 이름이나 --slug가 필요합니다.');
    }
  }

  // 3. 조직 DB
  let orgDb = values['org-db'];
  if (orgDb === undefined) {
    const fallback = slug.replaceAll('-', '_');
    orgDb = prompter
      ? await prompter.text({
          message: '조직 DB 이름 (영문 소문자·숫자·_)',
          initialValue: fallback,
          validate: zodCheck(orgDbSchema),
        })
      : fallback;
  }

  // 4. 기능
  let features: string[];
  if (values.features !== undefined) {
    features = parseFeatureList(values.features);
  } else {
    const available = meta.features.filter((f) => f.available);
    if (prompter && available.length > 0) {
      features = await prompter.multiselect({
        message: '켤 기능 (스페이스로 선택)',
        options: available.map((f) => ({
          value: f.id,
          label: f.name,
          hint: f.requires?.length ? `${f.description} (함께 켜짐: ${f.requires.join(', ')})` : f.description,
        })),
        initialValues: defaultFeatures(meta),
      });
    } else {
      features = defaultFeatures(meta);
    }
  }
  const pending = meta.features.filter((f) => !f.available).map((f) => f.id);

  const request: StarterRequest = { name, slug, orgDb, features };
  const checked = checkRequest(request, meta);
  if (!checked.ok) {
    io.stderr(`입력이 올바르지 않습니다.\n${issueText(checked.issues)}`);
    return 1;
  }

  const finalDir = dirArg ?? slug;
  const target = resolve(io.cwd, finalDir);
  const state = checkTarget(target, force);

  const { features: resolved, notices } = resolveFeatures(checked.request, meta);
  const files = generate(checked.request, meta, { templates: io.templates, now: io.now });

  writeFiles(target, files);

  for (const n of notices) io.stdout(`알림: ${n}`);
  if (state === 'forced') io.stdout('알림: --force로 비어 있지 않은 폴더에 썼습니다.');
  io.stdout(`${target} 에 ${files.length}개 파일을 만들었습니다.`);
  io.stdout(`  이름 ${name} · 슬러그 ${slug} · 조직 DB ${orgDb} · 기능 ${resolved.length > 0 ? resolved.join(', ') : '없음'}`);
  if (pending.length > 0) io.stdout(`  준비 중인 기능: ${pending.join(', ')}`);
  for (const line of nextSteps(finalDir, slug)) io.stdout(line);
  return 0;
}
