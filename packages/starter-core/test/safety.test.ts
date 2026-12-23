import { describe, expect, it } from 'vitest';
import { StarterGenerateError } from '../src/errors.ts';
import {
  assertSafeFiles,
  featurePathProblem,
  forbiddenReason,
  isDrizzleMigrationPath,
  pathProblem,
  prefixConflicts,
} from '../src/safety.ts';

describe('pathProblem', () => {
  it('정상 상대 경로 허용', () => {
    for (const p of ['package.json', 'src/lib/a.ts', '.env.example', '.wiax/starter.json', 'src/routes/[id]/+page.svelte']) {
      expect(pathProblem(p), p).toBeUndefined();
    }
  });

  it('경로 탈출·절대 경로 거부', () => {
    for (const p of ['', '../x', 'a/../b', 'a/..', '/etc/passwd', '\\x', 'a\\b', 'C:/x', 'c:x', '//server/share', 'a//b', './a', 'a/./b', 'a/', 'a\u0000b']) {
      expect(pathProblem(p), JSON.stringify(p)).toBeDefined();
    }
  });

  it('Windows 예약 장치 이름·끝의 점·공백·콜론·금지 문자 거부 (L4)', () => {
    for (const p of [
      'CON', 'con.txt', 'src/nul.ts', 'aux', 'PRN.md', 'COM1', 'com9.json', 'LPT1.txt', 'lpt3',
      'a.', 'src./a.ts', 'a ', 'dir /a', 'a:b', 'src/a:stream', 'a<b', 'a>b', 'a"b', 'a|b', 'a?b', 'a*b',
    ]) {
      expect(pathProblem(p), JSON.stringify(p)).toBeDefined();
    }
    for (const p of ['console.ts', 'src/connect.ts', 'auxiliary.md', 'com10.txt', 'a.b.c', 'a b.md']) {
      expect(pathProblem(p), p).toBeUndefined();
    }
  });

  it('CONIN$·CONOUT$·확장자 앞 공백 예약 이름 거부 (N4 재현)', () => {
    for (const p of ['CONIN$', 'conout$', 'CONIN$.txt', 'src/conout$.ts', 'con .txt', 'NUL  .md', 'src/aux .ts', 'com1 .json']) {
      expect(pathProblem(p), JSON.stringify(p)).toBeDefined();
    }
    expect(pathProblem('conin.txt')).toBeUndefined();
    expect(pathProblem('contest .txt')).toBeUndefined();
  });

  it('C1·양방향·폭 없는·줄 구분 문자 거부 (L4)', () => {
    for (const p of ['a\u0085b', 'a\u009bb', 'a\u202eb', 'a\u2066b', 'a\u200bb', 'a\u2028b', 'a\ufeffb', 'a\u061cb']) {
      expect(pathProblem(p), JSON.stringify(p)).toBeDefined();
    }
  });
});

describe('featurePathProblem (3단계 보안 L2)', () => {
  it('ASCII 허용 목록·SvelteKit 경로는 통과', () => {
    for (const p of ['src/routes/(app)/[id]/+page.svelte', '.gitlab/ci/db.yml', 'src/lib/@x/a+b_c-d.ts', 'drizzle/meta/_journal.json']) {
      expect(featurePathProblem(p), p).toBeUndefined();
    }
  });

  it('~숫자·비ASCII·허용 목록 밖 문자·pathProblem 위반은 거부', () => {
    for (const p of ['APP~1.HTM', 'src/PROGRA~2/x', 'src/한글.ts', 'src/a b.ts', 'src/a~b', 'src/a!b', 'src/a&b', '../x', 'src/./x', '/abs']) {
      expect(featurePathProblem(p), p).toBeDefined();
    }
    expect(featurePathProblem('src/APP~1.HTM')).toBe('8.3 짧은 이름 꼴(~숫자) 경로 조각');
  });
});

describe('forbiddenReason', () => {
  const f = (path: string, content: string | Uint8Array = '') => forbiddenReason({ path, content });

  it('.env 계열 거부, .env.example 허용', () => {
    expect(f('.env')).toBeDefined();
    expect(f('.env.local')).toBeDefined();
    expect(f('.env.production')).toBeDefined();
    expect(f('sub/.env')).toBeDefined();
    expect(f('.ENV')).toBeDefined();
    expect(f('.Env.Local')).toBeDefined();
    expect(f('a.ENV')).toBeDefined();
    expect(f('prod.env')).toBeDefined();
    expect(f('.envrc')).toBeDefined();
    expect(f('.ENV.EXAMPLE')).toBeDefined();
    expect(f('.env.example')).toBeUndefined();
    expect(f('sub/.env.example')).toBeUndefined();
  });

  it('data/·logs/ 아래 모든 파일 거부 (L2)', () => {
    for (const p of ['data/readme.md', 'data/x.ts', 'src/data/a.txt', 'logs/app.txt', 'Logs/x.md', 'DATA/x']) {
      expect(f(p), p).toBeDefined();
    }
  });

  it('덤프·백업·로그·줄 단위 JSON·압축 파일 거부 (L2)', () => {
    for (const p of ['init.sql', 'db.dump', 'x.bak', 'rows.jsonl', 'rows.ndjson', 'app.log', 'a.zip', 'a.gz', 'a.tgz', 'a.tar', 'a.7z']) {
      expect(f(p), p).toBeDefined();
    }
  });

  it('토큰·웹훅 형태의 내용 거부 (L2, 가짜 값은 조립해서 만든다)', () => {
    const fakes = [
      'glpat-' + 'x'.repeat(20),
      'ghp_' + 'a1'.repeat(15),
      'github_pat_' + 'B2'.repeat(15),
      'AIza' + 'c'.repeat(35),
      'xoxb-' + '1'.repeat(12),
      'xoxp-' + '2'.repeat(12),
      'https://hooks.slack.com/services/' + 'T0/B0/x',
    ];
    for (const v of fakes) expect(f('src/a.ts', `const v = '${v}';`), v).toBeDefined();
  });

  it('.npmrc 인증 값: ${VAR}·$VAR 참조만 허용 (L2)', () => {
    expect(f('.npmrc', '//gitlab.example.com/api/v4/projects/0/packages/npm/:_authToken=${NPM_TOKEN}\n')).toBeUndefined();
    expect(f('Dockerfile', 'RUN echo "//r/:_authToken=$NPM_TOKEN" > .npmrc\n')).toBeUndefined();
    expect(f('.npmrc', '//r/:_authToken=abc123\n')).toBeDefined();
    expect(f('.npmrc', '//r/:_auth=dXNlcjpwYXNz\n')).toBeDefined();
    expect(f('.npmrc', '//r/:_authToken=${NPM_TOKEN}extra\n')).toBeDefined();
  });

  it('토큰 접두사만 언급한 문서는 허용', () => {
    expect(f('README.md', 'GitLab 토큰(glpat-...)은 저장소에 넣지 않는다.')).toBeUndefined();
  });

  it('npm 인증 값: 따옴표·콜론 구분자·대소문자 무관하게 잡는다 (N1 재현)', () => {
    const tok = 'npm_' + 'A1b2'.repeat(9);
    expect(f('.npmrc', `//r/:_authToken="${tok}"\n`)).toBeDefined();
    expect(f('.npmrc', `//r/:_authToken='abc123'\n`)).toBeDefined();
    expect(f('.npmrc', '//r/:_authToken="abc123"\n')).toBeDefined();
    expect(f('.npmrc', '_authToken : abc\n')).toBeDefined();
    expect(f('.npmrc', '_AUTHTOKEN=abc\n')).toBeDefined();
    expect(f('config.json', '{ "_authToken": "abc" }')).toBeDefined();
    // npm 토큰 형태 자체도 잡는다
    expect(f('src/a.ts', `const t = '${tok}';`)).toBeDefined();
    // 변수 참조는 통과
    expect(f('.npmrc', '//r/:_authToken=${NPM_TOKEN}\n')).toBeUndefined();
    expect(f('.npmrc', '//r/:_authToken="${NPM_TOKEN}"\n')).toBeUndefined();
    expect(f('.npmrc', '//r/:_authToken : ${NPM_TOKEN}\n')).toBeUndefined();
  });

  it('Chat 웹훅 정규식은 이차 시간이 걸리지 않는다 (N3 재현)', () => {
    const inputs = [
      'chat.googleapis.com/v1/spaces/' + '?'.repeat(20000),
      'chat.googleapis.com/v1/spaces/' + 'a'.repeat(20000),
      'chat.googleapis.com/v1/spaces/A?' + 'k'.repeat(20000),
      ('chat.googleapis.com/v1/spaces/' + 'a?').repeat(2000),
    ];
    for (const text of inputs) {
      const t0 = performance.now();
      expect(f('src/a.ts', text)).toBeUndefined();
      expect(performance.now() - t0, text.slice(0, 40)).toBeLessThan(50);
    }
  });

  it('서비스 계정·자격 증명 JSON 거부 (이름)', () => {
    for (const p of ['service-account.json', 'gcp_service_account.json', 'keys/serviceaccount.json', 'credentials.json', 'client_secret_123.json', 'token.json']) {
      expect(f(p), p).toBeDefined();
    }
  });

  it('서비스 계정 키 형태의 내용 거부', () => {
    expect(f('config/gcp.json', '{ "type": "service_account", "project_id": "x" }')).toBeDefined();
    expect(f('src/x.ts', 'const k = { "private_key": "..." }')).toBeDefined();
    expect(f('src/key.txt', '-----BEGIN PRIVATE KEY-----\nabc')).toBeDefined();
  });

  it('Chat 웹훅 주소 거부', () => {
    expect(f('src/a.ts', "const u = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t';")).toBeDefined();
    expect(f('README.md', 'Chat 스페이스에서 웹훅을 만들고 CI 변수 CHAT_WEBHOOK_URL에 등록하세요.')).toBeUndefined();
  });

  it('데이터 파일 거부', () => {
    for (const p of ['data/sales.csv', 'sales.CSV', 'a.tsv', 'report.xlsx', 'old.xls', 'x.parquet', 'local.sqlite', 'data/sample.json', 'src/data/x.json', 'snapshot.json', 'sales-snapshot-2026.json', 'cert.pem', 'server.key']) {
      expect(f(p), p).toBeDefined();
    }
  });

  it('일반 파일 허용', () => {
    for (const p of ['package.json', 'tsconfig.json', '.wiax/starter.json', 'src/lib/server/fixture.ts', 'static/logo.png', 'src/lib/data.ts', 'database.md']) {
      expect(f(p), p).toBeUndefined();
    }
  });

  it('바이너리 내용은 내용 검사를 하지 않는다', () => {
    expect(f('static/a.png', new TextEncoder().encode('"type": "service_account"'))).toBeUndefined();
  });
});

describe('assertSafeFiles', () => {
  it('경로 문제는 invalid-path', () => {
    expect(() => assertSafeFiles([{ path: '../evil', content: '' }])).toThrow(
      expect.objectContaining({ code: 'invalid-path' }),
    );
  });

  it('금지 파일은 forbidden-file', () => {
    expect(() => assertSafeFiles([{ path: '.env', content: 'X=1' }])).toThrow(
      expect.objectContaining({ code: 'forbidden-file' }),
    );
  });

  it('파일↔폴더 접두사 충돌은 invalid-path (대소문자 무시, 3단계 보안 L2)', () => {
    for (const files of [
      ['src/lib/extensions.ts', 'src/lib/extensions.ts/evil.ts'],
      ['src', 'src/app.html'],
      ['Src', 'src/app.html'],
      ['a/b', 'A/B/c/d.ts'],
    ]) {
      expect(() => assertSafeFiles(files.map((path) => ({ path, content: '' }))), files.join(',')).toThrow(
        expect.objectContaining({ code: 'invalid-path' }),
      );
    }
    expect(prefixConflicts(['src/lib/extensions.ts', 'src/lib/extensions.ts/evil.ts'])).toEqual([
      '"src/lib/extensions.ts/evil.ts": "src/lib/extensions.ts"이(가) 파일인데 폴더로 쓰임',
    ]);
    expect(prefixConflicts(['src/a.ts', 'src/lib/b.ts', 'srcx', 'src.ts'])).toEqual([]);
  });

  it('대소문자만 다른 경로는 겹침으로 본다', () => {
    expect(() => assertSafeFiles([{ path: 'README.md', content: '' }, { path: 'readme.md', content: '' }])).toThrow(
      StarterGenerateError,
    );
  });
});

describe('Drizzle 마이그레이션 예외 (3-0)', () => {
  const ok = (path: string, content = '-- migration\nCREATE SCHEMA "app";\n') => forbiddenReason({ path, content });

  it('drizzle/*.sql, drizzle/meta/*.json은 허용 (snapshot 이름 포함)', () => {
    for (const p of ['drizzle/0000_init.sql', 'drizzle/0001_auth_tables.sql']) {
      expect(isDrizzleMigrationPath(p), p).toBe(true);
      expect(ok(p), p).toBeUndefined();
    }
    for (const p of ['drizzle/meta/_journal.json', 'drizzle/meta/0000_snapshot.json']) {
      expect(isDrizzleMigrationPath(p), p).toBe(true);
      expect(ok(p, '{"version":"7","dialect":"postgresql"}\n'), p).toBeUndefined();
    }
  });

  it('다른 위치·깊이·대소문자의 sql·snapshot json은 계속 금지', () => {
    for (const p of [
      'x.sql', 'init.sql', 'src/drizzle/x.sql', 'drizzle/sub/x.sql', 'drizzle/meta/x.sql', 'migrations/0000.sql',
      'Drizzle/x.sql', 'DRIZZLE/x.sql', 'drizzle/X.SQL', 'drizzle/x.Sql', 'drizzle/Meta/0000_snapshot.json',
      'drizzle/meta/sub/0000_snapshot.json', 'src/drizzle/meta/0000_snapshot.json', 'drizzle/0000_snapshot.json',
      'drizzle/meta/0000_snapshot.JSON',
    ]) {
      expect(isDrizzleMigrationPath(p), p).toBe(false);
      expect(ok(p), p).toBeDefined();
    }
  });

  it('예외는 데이터 검사만: 다른 확장자·자격 증명 이름·data/·내용 검사는 그대로', () => {
    expect(ok('drizzle/seed.csv')).toBe('데이터 파일');
    expect(ok('drizzle/dump.sql.gz')).toBe('압축 파일');
    expect(ok('drizzle/meta/credentials.json', '{}')).toBe('자격 증명 JSON');
    expect(ok('drizzle/meta/service-account.json', '{}')).toBe('자격 증명 JSON');
    expect(ok('data/drizzle/0000.sql')).toBeDefined();
    expect(ok('drizzle/0000.sql', `-- ${'-----BEGIN'} PRIVATE KEY-----\n`)).toBe('개인 키 내용');
    expect(ok('drizzle/meta/0000_snapshot.json', '{"type": "service_account"}')).toBe('서비스 계정 키 형태의 내용');
    const token = ['gl', 'pat-', 'abcdefghij1234567890'].join('');
    expect(ok('drizzle/0001.sql', `CREATE TABLE t (v text); -- '${token}'\n`)).toBe('GitLab 토큰');
  });

  it('drizzle .sql에 INSERT INTO·COPY … FROM이 있으면 데이터 덤프로 거부 (대소문자 무시, 3단계 보안 L4)', () => {
    const DUMP = '데이터 덤프(INSERT INTO·COPY … FROM)가 든 마이그레이션';
    for (const sql of [
      'INSERT INTO "mart"."sample" VALUES (1);\n',
      'insert into t (a) values (1);\n',
      'CREATE TABLE t (a int);\nInsert\n  Into t values (1);\n',
      'COPY public.t (a, b) FROM stdin;\n1\t2\n\\.\n',
      'copy t from \'/tmp/x.csv\' with csv;\n',
      'COPY "staging"."sample"\n  FROM STDIN;\n',
    ]) {
      expect(ok('drizzle/0001_seed.sql', sql), sql).toBe(DUMP);
    }
    expect(forbiddenReason({ path: 'drizzle/0001.sql', content: new TextEncoder().encode('INSERT INTO t VALUES (1);') })).toBe(DUMP);
    expect(() => assertSafeFiles([{ path: 'drizzle/0001.sql', content: 'INSERT INTO t VALUES (1);\n' }])).toThrow(
      expect.objectContaining({ code: 'forbidden-file' }),
    );
  });

  it('스키마 정의만 있는 마이그레이션은 통과 (INSERT·COPY 낱말 일부, 다른 문장)', () => {
    for (const sql of [
      'CREATE SCHEMA IF NOT EXISTS "auth";\nCREATE TABLE "auth"."users" ("id" uuid PRIMARY KEY);\n',
      'CREATE TABLE t ("inserted_at" timestamp, "copy_from" text);\n',
      'ALTER TABLE t ADD CONSTRAINT c FOREIGN KEY ("a") REFERENCES "b"("id");\n',
      'CREATE TABLE t (a int);\nCOPY;\nSELECT 1 FROM t;\n',
    ]) {
      expect(ok('drizzle/0000_init.sql', sql), sql).toBeUndefined();
    }
  });

  it('assertSafeFiles를 통과한다', () => {
    expect(() =>
      assertSafeFiles([
        { path: 'drizzle/0000_init.sql', content: 'CREATE SCHEMA "auth";\n' },
        { path: 'drizzle/meta/_journal.json', content: '{}\n' },
        { path: 'drizzle/meta/0000_snapshot.json', content: '{}\n' },
      ]),
    ).not.toThrow();
  });
});
