import { describe, expect, it } from 'vitest';
import { StarterGenerateError } from '../src/errors.ts';
import { assertSafeFiles, forbiddenReason, pathProblem } from '../src/safety.ts';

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

  it('대소문자만 다른 경로는 겹침으로 본다', () => {
    expect(() => assertSafeFiles([{ path: 'README.md', content: '' }, { path: 'readme.md', content: '' }])).toThrow(
      StarterGenerateError,
    );
  });
});
