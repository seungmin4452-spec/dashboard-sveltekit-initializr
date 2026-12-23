import { z } from 'zod';

export const SLUG_PATTERN = /^[a-z][a-z0-9-]{1,30}$/;
export const ORG_DB_PATTERN = /^[a-z][a-z0-9_]{1,30}$/;
export const FEATURE_ID_PATTERN = /^[a-z][a-z0-9-]{0,40}$/;
/** 객체 키로 쓰면 프로토타입을 건드리는 이름. 기능 id로 쓸 수 없다. */
export const RESERVED_OBJECT_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

/** 기능 id 형식 검사 (형식 + 예약 키) */
export function isFeatureId(id: string): boolean {
  return FEATURE_ID_PATTERN.test(id) && !RESERVED_OBJECT_KEYS.includes(id);
}

export const featureIdSchema = z.string().refine(isFeatureId, { message: '기능 id 형식이 잘못되었습니다.' });
export const RESERVED_SLUGS: readonly string[] = ['admin', 'api', 'health', 'starter'];
export const NAME_MAX_LENGTH = 40;

/**
 * 이름은 파일 내용(HTML·Svelte·JSON·Markdown·YAML)에 그대로 들어간다.
 * 허용 목록 방식: 한글 완성형(가-힣), 영문, 숫자, 공백(U+0020), `- _ . ( ) · &`만.
 * 줄 구분 문자(U+2028/2029/0085), C0·C1 제어 문자, 양방향·폭 없는 문자, `* /` 등은 모두 거부된다.
 */
export const NAME_ALLOWED_PATTERN = /^[가-힣A-Za-z0-9 \-_.()·&]+$/u;
export const NAME_ALLOWED_DESCRIPTION = '한글, 영문, 숫자, 공백, - _ . ( ) · &';

/** 글자 수는 코드 포인트 기준(한글 한 글자 = 1). */
export function nameLength(name: string): number {
  return [...name].length;
}

export const nameSchema = z
  .string({ error: '이름은 문자열이어야 합니다.' })
  .refine((v) => nameLength(v) >= 1, { message: '이름을 입력하세요 (1~40자).' })
  .refine((v) => nameLength(v) <= NAME_MAX_LENGTH, { message: '이름은 40자 이하여야 합니다.' })
  .refine((v) => v.trim() === v, { message: '이름 앞뒤에 공백을 둘 수 없습니다.' })
  .refine((v) => v.length === 0 || NAME_ALLOWED_PATTERN.test(v), {
    message: `이름에는 ${NAME_ALLOWED_DESCRIPTION}만 쓸 수 있습니다.`,
  });

export const slugSchema = z
  .string({ error: '슬러그는 문자열이어야 합니다.' })
  .regex(SLUG_PATTERN, {
    message: '슬러그는 영문 소문자로 시작하고 영문 소문자·숫자·-만 쓸 수 있습니다 (2~31자).',
  })
  .refine((v) => !RESERVED_SLUGS.includes(v), {
    message: `슬러그로 예약어(${RESERVED_SLUGS.join(', ')})를 쓸 수 없습니다.`,
  });

export const orgDbSchema = z
  .string({ error: '조직 DB 이름은 문자열이어야 합니다.' })
  .regex(ORG_DB_PATTERN, {
    message: '조직 DB 이름은 영문 소문자로 시작하고 영문 소문자·숫자·_만 쓸 수 있습니다 (2~31자).',
  });

/** 요청 모양만 검사한다. 기능 id가 메타데이터에 있는지는 `validateRequest`가 본다. */
export const starterRequestSchema = z.strictObject({
  name: nameSchema,
  slug: slugSchema,
  orgDb: orgDbSchema,
  features: z.array(z.string({ error: '기능 id는 문자열이어야 합니다.' }), {
    error: 'features는 문자열 배열이어야 합니다.',
  }),
});

/**
 * 기능 조각·메타데이터의 버전 범위는 `^x.y.z`, `~x.y.z`, 정확한 버전(`x.y.z`)만 허용한다.
 * 프리릴리스(`-beta.1`)는 허용한다. `>=`, `||`, `*`, `x`, 태그, `file:`·`git+`·`http(s)://`·`workspace:`·`npm:`은 모두 거부된다.
 */
export const VERSION_RANGE_PATTERN =
  /^[~^]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

export const versionRangeSchema = z.string().regex(VERSION_RANGE_PATTERN, {
  message: '버전은 ^x.y.z, ~x.y.z, 정확한 x.y.z만 쓸 수 있습니다.',
});

/** npm 패키지 이름 (범위 포함, 소문자) */
export const PACKAGE_NAME_PATTERN = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

const packageMapSchema = z.record(
  z.string().regex(PACKAGE_NAME_PATTERN, { message: '패키지 이름 형식이 잘못되었습니다.' }),
  versionRangeSchema,
);

export const featureDefSchema = z.strictObject({
  id: featureIdSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  default: z.boolean(),
  requires: z.array(z.string()).optional(),
  conflicts: z.array(z.string()).optional(),
  available: z.boolean(),
});

export const starterMetadataSchema = z
  .strictObject({
    starterVersion: z.string().min(1),
    packages: packageMapSchema,
    features: z.array(featureDefSchema),
  })
  .superRefine((meta, ctx) => {
    const ids = new Set<string>();
    meta.features.forEach((f, i) => {
      if (ids.has(f.id)) {
        ctx.addIssue({ code: 'custom', path: ['features', i, 'id'], message: `기능 id가 중복됩니다: ${f.id}` });
      }
      ids.add(f.id);
    });
    meta.features.forEach((f, i) => {
      for (const key of ['requires', 'conflicts'] as const) {
        (f[key] ?? []).forEach((ref, j) => {
          if (ref === f.id) {
            ctx.addIssue({ code: 'custom', path: ['features', i, key, j], message: `${f.id}가 자기 자신을 가리킵니다.` });
          } else if (!ids.has(ref)) {
            ctx.addIssue({ code: 'custom', path: ['features', i, key, j], message: `알 수 없는 기능을 가리킵니다: ${ref}` });
          }
        });
      }
    });
  });

const envKeySchema = z.string().regex(/^[A-Z][A-Z0-9_]*$/, { message: '환경 변수 키는 대문자·숫자·_만 씁니다.' });

/**
 * feature.json `scripts`의 키(npm 스크립트 이름). 영문·숫자로 시작하고 영문·숫자·`: . _ -`만, 64자 이하.
 * 예: `db:migrate`, `batch:run`, `test.unit`. 객체 예약 키(`constructor` 등)는 거부.
 */
export const SCRIPT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/;

/**
 * npm이 `install`·`pack`·`publish` 때 저절로 실행하는 수명 주기 스크립트 이름. 조각이 더하면 설치만으로 명령이 돈다.
 * 여기에 더해 `pre`·`post`로 시작하는 모든 이름(대소문자 무시)도 거부한다(`isReservedScriptName`).
 */
export const RESERVED_SCRIPT_NAMES: readonly string[] = [
  'preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare',
  'prepack', 'postpack', 'dependencies',
];

/** 조각 scripts 키로 쓸 수 없는 이름인지(수명 주기 키, `pre*`·`post*`, 객체 예약 키). 대소문자 무시. */
export function isReservedScriptName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    RESERVED_SCRIPT_NAMES.includes(lower) ||
    lower.startsWith('pre') ||
    lower.startsWith('post') ||
    RESERVED_OBJECT_KEYS.includes(name)
  );
}

export const scriptNameSchema = z
  .string()
  .regex(SCRIPT_NAME_PATTERN, { message: '스크립트 이름은 영문·숫자로 시작하고 영문·숫자·: . _ -만 씁니다 (64자 이하).' })
  .refine((v) => !isReservedScriptName(v), {
    message: '스크립트 이름으로 쓸 수 없는 이름입니다(npm 수명 주기 키, pre·post로 시작하는 이름, 객체 예약 키).',
  });

/** 스크립트 명령: 공백만 있는 값 금지, 줄바꿈 금지, 그 밖의 제어 문자도 금지(탭 제외), 1000자 이하. */
export const scriptCommandSchema = z
  .string()
  .max(1000, { message: '스크립트 명령은 1000자 이하여야 합니다.' })
  .refine((v) => v.trim().length > 0, { message: '스크립트 명령이 비어 있습니다.' })
  .refine((v) => !/[\r\n\u2028\u2029\u0085]/.test(v), { message: '스크립트 명령은 한 줄이어야 합니다.' })
  // eslint-disable-next-line no-control-regex
  .refine((v) => !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(v), { message: '스크립트 명령에 제어 문자를 쓸 수 없습니다.' });

export const featureManifestSchema = z.strictObject({
  dependencies: packageMapSchema.optional(),
  devDependencies: packageMapSchema.optional(),
  scripts: z.record(scriptNameSchema, scriptCommandSchema).optional(),
  env: z
    .array(
      z.strictObject({
        key: envKeySchema,
        description: z
          .string()
          .min(1)
          .refine((v) => !/[\r\n]/.test(v), { message: '설명은 한 줄이어야 합니다.' }),
      }),
    )
    .optional(),
  readme: z.string().optional(),
});
