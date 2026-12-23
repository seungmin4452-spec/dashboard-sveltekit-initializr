// 3단계 독립 검증(지시서 5장 생성 행렬 + 3단계 완료 기준). 스타터 CI(.github/workflows/starter-ci.yml)도 이 스크립트를 쓴다.
// 사용: node scripts/verify/stage3.mjs [--keep] [--skip-workspace] [--skip-matrix] [--skip-docker] [--skip-regression]
//        [--skip-determinism] [--skip-base] [--ci-only] [--only=<조합,...>]
// 조합 이름: default, log, db, auth, crud, grid, batch-bigquery, batch-sheets, full (모르는 이름은 오류 종료 2).
// GITHUB_ACTIONS 환경이면 실패 항목을 ::error:: 주석과 $GITHUB_STEP_SUMMARY 표로도 남긴다.
// 시스템 임시 폴더에서만 작업하고 끝나면 지운다(실패 시 경로를 남긴다). 레지스트리 대신 로컬 pnpm pack tgz 사용.
// Docker(Postgres 컨테이너)가 필요하다. 실제 Google·BigQuery·Sheets·Chat 호출은 하지 않는다(가짜 값).
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const keep = has('--keep');
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const isWin = process.platform === 'win32';
const inGha = process.env.GITHUB_ACTIONS === 'true';
const KNOWN = ['default', 'log', 'db', 'auth', 'crud', 'grid', 'batch-bigquery', 'batch-sheets', 'full'];
const badOnly = only.filter((o) => !KNOWN.includes(o));
if (badOnly.length) { console.error(`알 수 없는 조합: ${badOnly.join(',')} (가능: ${KNOWN.join(',')})`); process.exit(2); }
const T0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wiax-v3-'));
const results = [];
const baseEnv = { ...process.env, NPM_TOKEN: 'dummy-token-value', CI: 'true' };

// 가짜 비밀값: 어떤 출력·로그·파일에도 나오면 안 된다
const FAKE = {
  dbPw: 'fakepw-Zk3q9xV7',
  clientSecret: 'fake-oauth-secret-Qw8r2mT5',
  clientId: 'fake-client-id-123.apps.googleusercontent.com',
};

function rec(name, ok, note = '') {
  results.push({ name, ok: ok === null ? null : !!ok, note });
  const tag = ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL';
  console.log(`${tag}  ${name}${note ? '  -- ' + note : ''}`);
}
function run(cmd, a, cwd, extraEnv = {}, timeoutMs = 20 * 60 * 1000) {
  const q = (s) => (isWin && /[\s&()]/.test(s) ? `"${s}"` : s);
  const r = spawnSync(cmd, a.map(q), { cwd, env: { ...baseEnv, ...extraEnv }, encoding: 'utf8', shell: isWin, maxBuffer: 1 << 28, timeout: timeoutMs });
  return { code: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? ''), timedOut: r.error?.code === 'ETIMEDOUT' };
}
const tail = (s, n = 15) => s.trim().split('\n').slice(-n).join('\n');
const eqJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const NL = String.fromCharCode(10);
const CR_END = new RegExp(String.fromCharCode(13) + '$');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fileUrl = (p) => 'file:' + p.split(path.sep).join('/');
const SKIP_DIRS = new Set(['node_modules', '.svelte-kit', 'build', 'logs']);

function walk(dir, base = dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, acc);
    else acc.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return acc.sort();
}
function hashes(dir) {
  const m = {};
  for (const f of walk(dir)) {
    let buf = fs.readFileSync(path.join(dir, f));
    if (f === '.wiax/starter.json') { const j = JSON.parse(buf.toString('utf8')); delete j.generatedAt; buf = Buffer.from(JSON.stringify(j)); }
    m[f] = sha(buf);
  }
  return m;
}
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
  });
}

// ---------- 프로세스·컨테이너 정리
const servers = new Set();
const containers = new Set();
const images = new Set();
function killProc(p) {
  if (!p || p.exitCode !== null) return;
  if (isWin) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']); else p.kill('SIGKILL');
}
function cleanupRuntime() {
  for (const p of servers) killProc(p);
  servers.clear();
  for (const c of containers) spawnSync('docker', ['rm', '-f', c], { encoding: 'utf8' });
  containers.clear();
  for (const i of images) spawnSync('docker', ['rmi', '-f', i], { encoding: 'utf8' });
  images.clear();
}
process.on('exit', cleanupRuntime);
process.on('SIGINT', () => { cleanupRuntime(); process.exit(130); });

function startServer(cwd, extraEnv, argv = ['build'], drop = []) {
  const env = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', ...extraEnv };
  for (const k of drop) delete env[k];
  const p = spawn(process.execPath, argv, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const h = { p, out: '', err: '' };
  p.stdout.on('data', (d) => { h.out += d; });
  p.stderr.on('data', (d) => { h.err += d; });
  servers.add(p);
  return h;
}
async function waitUp(h, url, tries = 80) {
  for (let i = 0; i < tries && h.p.exitCode === null; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: 'manual' }); if (r.status) return true; } catch { /* 아직 */ }
    await sleep(500);
  }
  return false;
}
async function http(url, opts = {}) {
  const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000), ...opts });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, buf, text: buf.toString('utf8') };
}
const secHeaders = (r) => r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && r.headers.get('referrer-policy') === 'same-origin';
const secNote = (r) => `${r.headers.get('x-content-type-options')}|${r.headers.get('x-frame-options')}|${r.headers.get('referrer-policy')}`;
function leaks(text, extra = []) {
  return [FAKE.dbPw, FAKE.clientSecret, ...extra].filter((s) => text.includes(s));
}

// ---------- YAML
function loadYaml() {
  const pnpmDir = path.join(root, 'node_modules/.pnpm');
  const d = fs.readdirSync(pnpmDir).filter((n) => /^yaml@2\./.test(n)).sort().pop();
  if (!d) throw new Error('yaml 패키지를 node_modules/.pnpm 에서 못 찾음');
  return createRequire(path.join(pnpmDir, d, 'node_modules', 'x.js'))('yaml');
}
let YAML = null;
try { YAML = loadYaml(); } catch (e) { console.log('YAML 로더 실패:', e.message); }

// ---------- 1. 워크스페이스
if (!has('--skip-workspace')) {
  for (const s of [['build:packages'], ['-r', 'check'], ['-r', 'test']]) {
    const t = Date.now();
    const r = run('pnpm', s, root);
    rec('workspace: pnpm ' + s.join(' '), r.code === 0, r.code ? tail(r.out, 30) : `${Math.round((Date.now() - t) / 1000)}s`);
  }
  const r = run('pnpm', ['--filter', 'starter', 'build'], root);
  rec('workspace: pnpm --filter starter build', r.code === 0, r.code ? tail(r.out, 25) : '');
}

// ---------- 2. tgz
const PKG_DIRS = { core: 'core', ui: 'ui', log: 'log', db: 'db', auth: 'auth', grid: 'grid', batch: 'batch' };
const tgzDir = path.join(tmp, 'tgz');
fs.mkdirSync(tgzDir);
const tgz = {};
for (const [k, d] of Object.entries(PKG_DIRS)) {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'packages', d, 'package.json'), 'utf8'));
  const before = new Set(fs.readdirSync(tgzDir));
  const r = run('pnpm', ['pack', '--pack-destination', tgzDir], path.join(root, 'packages', d));
  const made = fs.readdirSync(tgzDir).find((f) => !before.has(f));
  if (made) tgz[pkgJson.name] = path.join(tgzDir, made);
  let note = r.code ? tail(r.out) : '';
  let ok = r.code === 0 && !!made;
  if (ok) {
    const l = run('tar', ['-tzf', made], tgzDir);
    const entries = l.out.split(/\r?\n/).map((s) => s.trim().replace(/^\.\//, '')).filter((s) => s && !s.endsWith('/'));
    const extra = entries.filter((e) => !(e === 'package/package.json' || e.startsWith('package/dist/') || /^package\/(README|LICENSE|CHANGELOG)(\.[a-z]+)?$/i.test(e)));
    const docs = entries.filter((e) => /^package\/(README|LICENSE|CHANGELOG)/i.test(e));
    ok = extra.length === 0 && entries.includes('package/package.json') && entries.some((e) => e.startsWith('package/dist/'));
    note = extra.length ? `dist·package.json 외: ${extra.slice(0, 8).join(',')}` : `${entries.length}개 항목${docs.length ? ' (문서 ' + docs.map((x) => x.replace('package/', '')).join(',') + ')' : ''}`;
  }
  rec(`pack ${pkgJson.name}@${pkgJson.version}: dist·package.json 뿐`, ok, note);
}
const overrideMap = Object.fromEntries(Object.entries(tgz).map(([n, p]) => [n, fileUrl(p)]));

// ---------- CLI / starter-core
const cliBin = path.join(root, 'packages/create-dashboard/dist/bin.js');
const pure = await import(pathToFileURL(path.join(root, 'packages/starter-core/dist/pure.js')).href);
const ALL = ['log', 'db', 'auth', 'crud', 'grid', 'batch-bigquery', 'batch-sheets'];
function cli(cliArgs, cwd) {
  const r = spawnSync(process.execPath, [cliBin, ...cliArgs], { cwd, encoding: 'utf8' });
  return { code: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') };
}
const SLUG = 'demo-app';
function gen(features, parent, name = '검증 앱', slug = SLUG, orgDb = 'demo_app') {
  fs.mkdirSync(parent, { recursive: true });
  const r = cli([slug, '--name', name, '--slug', slug, '--org-db', orgDb, `--features=${features.join(',')}`, '--yes'], parent);
  return { ...r, dir: path.join(parent, slug) };
}

// ---------- 정적 점검(생성 결과)
function staticChecks(label, dir) {
  const files = walk(dir);
  const leftovers = [], bad = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    const t = buf.toString('utf8');
    if (/__DASH_(NAME|SLUG)__|__ORG_DB__|__STARTER_VERSION__/.test(t)) leftovers.push(f);
    if (f === 'package.json' && /"latest"|workspace:|"file:/.test(t)) bad.push(f + ':range');
    if (/(^|\/)\.env(\..*)?$/.test(f) && path.basename(f) !== '.env.example') bad.push(f);
    if (/\.(csv|tsv|xlsx?|parquet|sqlite|db|pem|key|p12|pfx|log|jsonl|ndjson)$/i.test(f) || /(^|\/)(data|logs)\//.test(f)) bad.push(f);
    if (/\.sql$/i.test(f) && !/^drizzle\/[^/]+\.sql$/.test(f)) bad.push(f + ':sql');
    if (/(glpat-|ghp_|github_pat_|AIza|BEGIN PRIVATE KEY|"private_key"|"type"\s*:\s*"service_account"|chat\.googleapis\.com\/v1\/spaces|hooks\.slack\.com)/.test(t)) bad.push(f + ':secret');
    if (f === '.npmrc' && /_authToken\s*=\s*(?!\$\{)\S/.test(t)) bad.push('.npmrc:literal-token');
  }
  rec(`[${label}] 생성 결과: 남은 토큰 0`, leftovers.length === 0, leftovers.join(','));
  rec(`[${label}] 생성 결과: latest/workspace·.env·데이터·비밀 문자열 없음`, bad.length === 0, bad.join(','));
  return files;
}

// ---------- CI YAML 점검
function ciChecks(label, dir, features) {
  if (!YAML) { rec(`[${label}] CI YAML 점검`, false, 'yaml 로더 없음'); return; }
  let resolvedF = features;
  try { resolvedF = JSON.parse(fs.readFileSync(path.join(dir, '.wiax/starter.json'), 'utf8')).features ?? features; } catch { /* 요청값 사용 */ }
  const wantDb = resolvedF.includes('db');
  const problems = [];
  let main;
  try { main = YAML.parse(fs.readFileSync(path.join(dir, '.gitlab-ci.yml'), 'utf8')); } catch (e) { rec(`[${label}] .gitlab-ci.yml 파싱`, false, String(e.message).slice(0, 200)); return; }
  const ciDir = path.join(dir, '.gitlab/ci');
  const ciFiles = fs.existsSync(ciDir) ? fs.readdirSync(ciDir).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
  const inc = (Array.isArray(main.include) ? main.include : main.include ? [main.include] : []).map((i) => (typeof i === 'string' ? { local: i } : i));
  const locals = inc.map((i) => i.local).filter(Boolean);
  if (!locals.includes('.gitlab/ci/*.yml')) problems.push('include local .gitlab/ci/*.yml 없음');
  if (inc.some((i) => !i.local)) problems.push('local 이 아닌 include 있음');
  if (ciFiles.length === 0) problems.push('include 와일드카드가 0개 매칭');
  const merged = {};
  const reserved = new Set(['stages', 'include', 'variables', 'default', 'workflow']);
  for (const [k, v] of Object.entries(main)) if (!reserved.has(k)) merged[k] = v;
  const parsed = [];
  for (const f of ciFiles) {
    try {
      const y = YAML.parse(fs.readFileSync(path.join(ciDir, f), 'utf8')) ?? {};
      parsed.push(f);
      for (const [k, v] of Object.entries(y)) {
        if (reserved.has(k)) { problems.push(`${f}: 예약 키 ${k}`); continue; }
        if (k in merged) problems.push(`${f}: 작업 ${k} 중복 정의`);
        merged[k] = v;
      }
    } catch (e) { problems.push(`${f} 파싱 실패: ${String(e.message).slice(0, 100)}`); }
  }
  const stages = main.stages ?? [];
  if (!ciFiles.includes('00-common.yml') || !merged['.pnpm']) problems.push('00-common.yml / .pnpm 없음');
  const jobs = Object.entries(merged).filter(([k]) => !k.startsWith('.'));
  for (const [k, v] of jobs) {
    if (!stages.includes(v.stage)) problems.push(`${k}: stage ${v.stage} 가 stages 에 없음`);
    for (const e of [].concat(v.extends ?? [])) if (!(e in merged)) problems.push(`${k}: extends ${e} 없음`);
    for (const n of v.needs ?? []) { const nn = typeof n === 'string' ? n : n.job; if (!merged[nn] || nn.startsWith('.')) problems.push(`${k}: needs ${nn} 없음`); }
  }
  const mig = merged.migrate;
  if (wantDb) {
    if (!mig) problems.push('migrate 작업 없음');
    else {
      const env = typeof mig.environment === 'string' ? mig.environment : mig.environment?.name;
      if (env !== 'production') problems.push(`migrate environment=${env}`);
      if (!(mig.needs ?? []).some((n) => (typeof n === 'string' ? n : n.job) === 'docker')) problems.push('migrate needs 에 docker 없음');
      if (mig.stage !== 'migrate') problems.push('migrate stage');
      if (!JSON.stringify(mig.script ?? []).includes('db:migrate')) problems.push('migrate script 에 db:migrate 없음');
    }
  } else if (mig) problems.push('db 없는데 migrate 작업이 있음');
  rec(`[${label}] CI: .gitlab-ci.yml·.gitlab/ci/*.yml 파싱, include·extends·needs·stage 해석${wantDb ? ', migrate(environment production, needs docker)' : ''}`, problems.length === 0, problems.join('; ') || `파일 ${['.gitlab-ci.yml', ...ciFiles].join(',')}; 작업 ${jobs.map(([k]) => k).join(',')}`);
}

// ---------- 설치·검사
function buildSteps(label, dir, steps = [['install'], ['check'], ['build'], ['test']]) {
  let ok = true;
  for (const s of steps) {
    const t = Date.now();
    const r = run('pnpm', s, dir);
    rec(`[${label}] pnpm ${s.join(' ')}`, r.code === 0, r.code ? (r.timedOut ? '시간 초과; ' : '') + tail(r.out, 25) : `${Math.round((Date.now() - t) / 1000)}s`);
    if (r.code) { ok = false; break; }
  }
  return ok;
}
function prepareInstall(dir) {
  try { fs.rmSync(path.join(dir, '.npmrc')); } catch { /* 없음 */ }
  const pj = path.join(dir, 'package.json');
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  j.pnpm = { ...(j.pnpm ?? {}), overrides: { ...(j.pnpm?.overrides ?? {}), ...overrideMap } };
  fs.writeFileSync(pj, JSON.stringify(j, null, 2));
}

// ---------- Docker Postgres
function dockerOk() { return spawnSync('docker', ['info'], { encoding: 'utf8', timeout: 30000 }).status === 0; }
const PG = { name: 'wiax-verify-pg-' + randomBytes(3).toString('hex'), port: 0, db: 'demo_app' };
async function startPg() {
  PG.port = await freePort();
  let r = run('docker', ['run', '-d', '--name', PG.name, '-p', `127.0.0.1:${PG.port}:5432`, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', `POSTGRES_DB=${PG.db}`, 'postgres:17-alpine'], root);
  if (r.code) return `docker run 실패: ${tail(r.out, 5)}`;
  containers.add(PG.name);
  for (let i = 0; i < 60; i++) {
    r = run('docker', ['exec', PG.name, 'psql', '-U', 'postgres', '-d', PG.db, '-tAc', 'select 1'], root);
    if (r.code === 0 && r.out.trim() === '1') return null;
    await sleep(1000);
  }
  return 'Postgres 준비 시간 초과';
}
function psql(sql) {
  const r = spawnSync('docker', ['exec', '-i', PG.name, 'psql', '-U', 'postgres', '-d', PG.db, '-v', 'ON_ERROR_STOP=1', '-tA'], { input: sql, encoding: 'utf8' });
  return { code: r.status ?? 1, out: ((r.stdout ?? '') + (r.stderr ?? '')).trim() };
}
const dbUrl = () => `postgres://postgres:${FAKE.dbPw}@127.0.0.1:${PG.port}/${PG.db}`;

// ---------- 실행 점검: 기본 조합
async function runtimeDefault(dir) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}/${SLUG}`;
  const h = startServer(dir, { PORT: String(port), ORIGIN: `http://127.0.0.1:${port}` });
  const up = await waitUp(h, base + '/health');
  rec('[default] 실행: node build 기동·/health', up, up ? '' : tail(h.err || h.out));
  if (up) {
    const hr = await http(base + '/health');
    rec('[default] 실행: /health 200 + 보안 헤더 3종', hr.status === 200 && secHeaders(hr), `${hr.status} ${secNote(hr)}`);
    const pg = await http(base + '/');
    rec('[default] 실행: / 200 + 보안 헤더 3종', pg.status === 200 && secHeaders(pg), `${pg.status} ${secNote(pg)}`);
  }
  killProc(h.p); servers.delete(h.p);
}

// ---------- 실행 점검: 전체 조합
async function runtimeFull(dir) {
  const L = '[full]';
  const err = await startPg();
  rec(`${L} 실행: Docker Postgres 컨테이너 기동`, !err, err ?? `port ${PG.port}`);
  if (err) return;
  const env = { DATABASE_URL: dbUrl() };
  let outAll = '';

  // db:migrate 1·2회차
  let m1 = run('pnpm', ['db:migrate'], dir, env);
  const cnt = () => psql('select count(*) from drizzle.__drizzle_migrations').out;
  const c1 = cnt();
  rec(`${L} 실행: pnpm db:migrate 1회차 (exit 0, 마이그레이션 기록 생성)`, m1.code === 0 && Number(c1) >= 1, `exit ${m1.code}, 기록 ${c1}; ${tail(m1.out, 4).replace(/\n/g, ' | ')}`);
  const tables = psql("select string_agg(table_schema||'.'||table_name, ',' order by 1) from information_schema.tables where table_schema in ('auth','audit','staging','mart','app')").out;
  rec(`${L} 실행: 마이그레이션 뒤 테이블(auth.users·auth.sessions·audit.events·staging/mart.sample·app.kpi_targets)`, ['auth.users', 'auth.sessions', 'audit.events', 'staging.sample', 'mart.sample', 'app.kpi_targets'].every((t) => tables.includes(t)), tables);
  const m2 = run('pnpm', ['db:migrate'], dir, env);
  const c2 = cnt();
  rec(`${L} 실행: pnpm db:migrate 2회차 (exit 0, 새로 적용 없음)`, m2.code === 0 && c2 === c1, `exit ${m2.code}, 기록 ${c2}; ${tail(m2.out, 4).replace(/\n/g, ' | ')}`);
  outAll += m1.out + m2.out;
  rec(`${L} 실행: db:migrate 출력에 연결 정보·비밀번호 없음`, leaks(m1.out + m2.out, [`127.0.0.1:${PG.port}`]).length === 0, leaks(m1.out + m2.out, [`127.0.0.1:${PG.port}`]).join(','));

  // 서버
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const base = `${origin}/${SLUG}`;
  const srvEnv = {
    PORT: String(port), ORIGIN: origin, DATABASE_URL: dbUrl(),
    GOOGLE_CLIENT_ID: FAKE.clientId, GOOGLE_CLIENT_SECRET: FAKE.clientSecret,
    ALLOWED_DOMAIN: 'example.com', ADMIN_EMAILS: 'admin@example.com',
  };
  const h = startServer(dir, srvEnv);
  const up = await waitUp(h, base + '/health');
  rec(`${L} 실행: node build 기동·/health`, up, up ? `port ${port}` : tail(h.err || h.out));
  if (!up) return;

  const hr = await http(base + '/health');
  rec(`${L} 실행: /health 200 + 보안 헤더 3종`, hr.status === 200 && secHeaders(hr), `${hr.status} ${secNote(hr)}`);
  const root0 = await http(base + '/');
  rec(`${L} 실행: 비로그인 / → 302 /login`, root0.status === 302 && /\/login/.test(root0.headers.get('location') ?? ''), `${root0.status} ${root0.headers.get('location')}`);
  rec(`${L} 실행: 302 응답에도 보안 헤더 3종`, secHeaders(root0), secNote(root0));
  const api0 = await http(base + '/api/datasets/sample');
  rec(`${L} 실행: 비로그인 /api/datasets/sample → 401`, api0.status === 401, `${api0.status} ${api0.text.slice(0, 80)}`);
  for (const p of ['/%61dmin', '/%61dmin/', '/%41dmin'.replace('A', 'a')]) {
    let r = await http(base + p);
    let via = '';
    if (r.status === 308 || r.status === 301) { via = `${r.status}→`; r = await http(new URL(r.headers.get('location'), base + p).href); }
    rec(`${L} 실행: 비로그인 ${p} 차단(302/401/404, 200·403 아님)`, [302, 401, 404].includes(r.status), `${via}${r.status} ${r.headers.get('location') ?? ''}`);
  }
  {
    const r = await http(`${origin}/${SLUG}/%2561dmin`);
    rec(`${L} 실행: 비로그인 이중 인코딩 %2561dmin 200 아님`, r.status !== 200, String(r.status));
  }
  const ce = await http(base + '/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'x' }) });
  rec(`${L} 실행: /api/client-errors Origin 없는 POST → 403`, ce.status === 403, `${ce.status} ${ce.text.slice(0, 80)}`);
  const lg = await http(base + '/login/google');
  const loc = lg.headers.get('location') ?? '';
  rec(`${L} 실행: /login/google → 302 Google(S256)`, lg.status === 302 && /accounts\.google\.com/.test(loc) && /code_challenge_method=S256/.test(loc) && /code_challenge=/.test(loc) && /state=/.test(loc) && !loc.includes(FAKE.clientSecret), `${lg.status} ${loc.slice(0, 100)}`);
  rec(`${L} 실행: /login 화면 200 (비로그인)`, (await http(base + '/login')).status === 200);

  // 세션 직접 삽입
  const tokUser = randomBytes(32).toString('base64url'), tokAdmin = randomBytes(32).toString('base64url');
  const ins = psql(`
insert into auth.users(email,name,role,google_sub) values ('user@example.com','일반 사용자','user','sub-user'),('admin@example.com','관리자','admin','sub-admin');
insert into auth.sessions(id,user_id,expires_at) select '${sha(tokUser)}', id, now()+interval '1 day' from auth.users where email='user@example.com';
insert into auth.sessions(id,user_id,expires_at) select '${sha(tokAdmin)}', id, now()+interval '1 day' from auth.users where email='admin@example.com';
`);
  rec(`${L} 실행: DB 에 user/admin 세션 삽입(sha256 해시)`, ins.code === 0, ins.out.slice(0, 150));
  const ck = (t) => ({ headers: { cookie: `${SLUG}-session=${t}` } });
  const adminU = await http(base + '/admin', ck(tokUser));
  const adminA = await http(base + '/admin', ck(tokAdmin));
  rec(`${L} 실행: /admin user 쿠키 → 403`, adminU.status === 403, String(adminU.status));
  rec(`${L} 실행: /admin admin 쿠키 → 200`, adminA.status === 200, String(adminA.status));
  const pctU = await http(base + '/%61dmin', ck(tokUser));
  rec(`${L} 실행: /%61dmin user 쿠키 → 403 (인코딩 우회 불가)`, pctU.status === 403, String(pctU.status));
  const tg = await http(base + '/targets', ck(tokUser));
  rec(`${L} 실행: /targets user 쿠키 → 200`, tg.status === 200, String(tg.status));
  const home = await http(base + '/', ck(tokUser));
  rec(`${L} 실행: / user 쿠키 → 200`, home.status === 200, String(home.status));
  const gr = await http(base + '/grid', ck(tokUser));
  rec(`${L} 실행: /grid user 쿠키 → 200`, gr.status === 200, String(gr.status));
  const badTok = await http(base + '/admin', ck('x'.repeat(43)));
  rec(`${L} 실행: 모르는 세션 쿠키 → 로그인으로(302/401)`, [302, 401].includes(badTok.status), String(badTok.status));

  // log: 서버 오류 → logs/ 파일 한 줄 (원천을 없는 snapshot 파일로 바꾼 두 번째 서버)
  await sleep(300);
  const all = h.out + h.err;
  rec(`${L} 실행: 서버 stdout/stderr 에 비밀·세션 토큰 없음`, leaks(all, [tokUser, tokAdmin, `127.0.0.1:${PG.port}`]).length === 0, leaks(all, [tokUser, tokAdmin, `127.0.0.1:${PG.port}`]).join(',') || `${all.split(NL).filter(Boolean).length}줄`);
  killProc(h.p); servers.delete(h.p);
  const MARK = 'MARKER_SNAP_DIR';
  const port2 = await freePort();
  const base2 = `http://127.0.0.1:${port2}/${SLUG}`;
  const h2 = startServer(dir, { ...srvEnv, PORT: String(port2), ORIGIN: `http://127.0.0.1:${port2}`, DASHBOARD_SOURCE: 'snapshot', SNAPSHOT_PATH: path.join(tmp, MARK, 'snapshot.json') });
  const up2 = await waitUp(h2, base2 + '/health');
  rec(`${L} 실행: 오류 시험용 서버(DASHBOARD_SOURCE=snapshot, 없는 파일) 기동`, up2, up2 ? '' : tail(h2.err || h2.out));
  if (up2) {
    const sample = await http(base2 + '/api/datasets/sample', ck(tokUser));
    await sleep(1500);
    const logDir = path.join(dir, 'logs');
    const logFiles = fs.existsSync(logDir) ? fs.readdirSync(logDir) : [];
    const logText = logFiles.map((f) => fs.readFileSync(path.join(logDir, f), 'utf8')).join(NL);
    const lines = logText.split(NL).map((x) => x.replace(CR_END, '')).filter(Boolean);
    const errLines = lines.filter((l) => /\b(ERROR|WARN)\b/.test(l));
    rec(`${L} 실행: 서버 오류 응답 ${sample.status}(502/503), 본문에 서버 경로 없음`, [502, 503].includes(sample.status) && !sample.text.includes(MARK) && !/[A-Za-z]:[\\/]|\/Users\/|\/home\/|node_modules/.test(sample.text), `${sample.status} ${sample.text.slice(0, 100)}`);
    rec(`${L} 실행: logs/ 파일에 오류 한 줄 이상(log 조각, 팀 한 줄 텍스트)`, errLines.length >= 1, `파일 ${logFiles.join(',') || '없음'}, ${lines.length}줄 중 오류 ${errLines.length}; ${(errLines[0] ?? lines[0] ?? '').slice(0, 260)}`);
    rec(`${L} 실행: cause(서버 경로)는 로그 파일에만, 응답에는 없음`, logText.includes(MARK) && !sample.text.includes(MARK), logText.includes(MARK) ? '로그에 있음' : '로그에 cause 없음');
    const sec = leaks(logText + h2.out + h2.err, ['user@example.com', 'admin@example.com', tokUser, tokAdmin, `127.0.0.1:${PG.port}`]);
    rec(`${L} 실행: logs/·서버 출력에 이메일·세션 토큰·비밀 없음`, sec.length === 0, sec.join(','));
  }
  killProc(h2.p); servers.delete(h2.p);

  // 배치: 원천 env 없이
  const bport = await freePort();
  const benv = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(bport), ORIGIN: origin, DATABASE_URL: dbUrl(), GOOGLE_CLIENT_SECRET: FAKE.clientSecret, GOOGLE_CLIENT_ID: FAKE.clientId };
  for (const k of ['GOOGLE_APPLICATION_CREDENTIALS', 'BIGQUERY_PROJECT_ID', 'BIGQUERY_LOCATION', 'BIGQUERY_SAMPLE_TABLE', 'SHEETS_SPREADSHEET_ID', 'SHEETS_SAMPLE_SPREADSHEET_ID', 'SHEETS_SAMPLE_RANGE', 'CHAT_WEBHOOK_URL']) delete benv[k];
  const b = spawnSync(process.execPath, ['build', '--batch'], { cwd: dir, env: benv, encoding: 'utf8', timeout: 120000 });
  const bout = (b.stdout ?? '') + (b.stderr ?? '');
  const blines = bout.split(/\r?\n/).filter((l) => l.trim());
  rec(`${L} 실행: node build --batch (원천 env 없음) 종료 코드 1`, b.status === 1, `exit ${b.status}${b.error ? ' ' + b.error.code : ''}`);
  rec(`${L} 실행: --batch 출력이 한 줄 이상이고 비밀·연결 정보 없음`, blines.length >= 1 && leaks(bout, [`127.0.0.1:${PG.port}`]).length === 0, `${blines.length}줄: ${blines.map((l) => l.slice(0, 200)).join(' | ').slice(0, 400)}`);
  rec(`${L} 실행: --batch 가 웹 서버를 열지 않음(포트 미사용)`, await (async () => { try { await fetch(`http://127.0.0.1:${bport}/${SLUG}/health`, { signal: AbortSignal.timeout(1500) }); return false; } catch { return true; } })());
  // 같은 DB 에 대한 audit 확인(실패는 audit 로 남을 수도 있음) — 정보성
  const au = psql("select count(*) from audit.events where action like 'batch.%'");
  console.log(`INFO  audit.events batch.* 건수: ${au.out}`);
}

// ---------- 6. 생성 행렬
const matrix = [['default', []], ...ALL.map((f) => [f, [f]]), ['full', ALL]];
const matrixResults = {};
const pristineFull = path.join(tmp, 'pristine-full');
if (!has('--skip-matrix')) {
  for (const [label, features] of matrix) {
    if (only.length && !only.includes(label)) continue;
    const t = Date.now();
    const before = results.length;
    const dir = path.join(tmp, 'm', label, SLUG);
    const g = gen(features, path.dirname(dir));
    rec(`[${label}] CLI 생성 (--features=${features.join(',')})`, g.code === 0 && fs.existsSync(path.join(dir, 'package.json')), g.code ? tail(g.out, 8) : `${walk(dir).length}개 파일`);
    if (!fs.existsSync(dir)) { matrixResults[label] = 'FAIL'; continue; }
    // requires 자동 포함 확인
    try {
      const sj = JSON.parse(fs.readFileSync(path.join(dir, '.wiax/starter.json'), 'utf8'));
      const want = new Set(features);
      const meta = pure.defaultMetadata ?? null;
      const resolved = sj.features ?? [];
      const miss = [...want].filter((f) => !resolved.includes(f));
      const needExtra = { crud: ['auth', 'db'], auth: ['db'], 'batch-bigquery': ['db'], 'batch-sheets': ['db'] };
      const req = features.flatMap((f) => needExtra[f] ?? []).filter((f) => !resolved.includes(f));
      rec(`[${label}] starter.json features 해석(요청+requires 포함)`, miss.length === 0 && req.length === 0, `해석 후: ${resolved.join(',') || '(없음)'}${miss.length ? ' 누락 ' + miss : ''}${req.length ? ' requires 누락 ' + req : ''}`);
    } catch (e) { rec(`[${label}] starter.json 읽기`, false, String(e.message)); }
    staticChecks(label, dir);
    ciChecks(label, dir, features);
    if (has('--ci-only')) { matrixResults[label] = results.slice(before).some((x) => x.ok === false) ? 'FAIL' : 'PASS'; continue; }
    if (label === 'full' && !has('--skip-docker')) fs.cpSync(dir, pristineFull, { recursive: true });
    prepareInstall(dir);
    const ok = buildSteps(label, dir);
    if (ok && label === 'default') await runtimeDefault(dir);
    if (ok && label === 'full') {
      if (!dockerOk()) rec('[full] 실행 점검', false, 'Docker 데몬에 연결 못 함');
      else await runtimeFull(dir);
    } else if (!ok && label === 'full') rec('[full] 실행 점검', null, '설치·빌드 실패로 미실행');
    matrixResults[label] = results.slice(before).some((x) => x.ok === false) ? 'FAIL' : 'PASS';
    console.log(`--- ${label} 조합 ${Math.round((Date.now() - t) / 1000)}s ---`);
    if (!keep && matrixResults[label] === 'PASS') { try { fs.rmSync(path.join(tmp, 'm', label), { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch { /* 나중 */ } }
    if (label === 'full') { cleanupRuntime(); }
  }
}

// ---------- 8. 결정성 + 웹 zip = CLI
function parseZip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('EOCD 없음');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28);
    const raw = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
    entries.push({ name, crc, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw), raw });
    p += 46 + nl + el + cl;
  }
  return entries;
}
function readTree(dir, rel = '', acc = new Map()) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) readTree(dir, r, acc); else acc.set(r, fs.readFileSync(path.join(dir, r)));
  }
  return acc;
}
function compareTrees(zip, dirFiles) {
  const diffs = [];
  for (const f of zip.keys()) if (!dirFiles.has(f)) diffs.push('CLI에 없음:' + f);
  for (const f of dirFiles.keys()) if (!zip.has(f)) diffs.push('zip에 없음:' + f);
  for (const [f, x] of zip) {
    const y = dirFiles.get(f);
    if (!y) continue;
    if (f === '.wiax/starter.json') {
      const jx = JSON.parse(x.toString('utf8')), jy = JSON.parse(y.toString('utf8'));
      delete jx.generatedAt; delete jy.generatedAt;
      if (!eqJson(jx, jy)) diffs.push('starter.json 내용 다름');
    } else if (!x.equals(y)) diffs.push('내용 다름:' + f);
  }
  return diffs;
}

if (!has('--skip-determinism')) {
  for (const [label, features] of [['full', ALL], ['log,crud,grid', ['log', 'crud', 'grid']]]) {
    const a = gen(features, path.join(tmp, 'det-a', label.replace(/,/g, '_')));
    await sleep(1100);
    const b = gen(features, path.join(tmp, 'det-b', label.replace(/,/g, '_')));
    if (a.code || b.code) { rec(`결정성(CLI): ${label} 두 번 생성`, false, tail(a.out + b.out, 5)); continue; }
    const ha = hashes(a.dir), hb = hashes(b.dir);
    const diff = Object.keys({ ...ha, ...hb }).filter((k) => ha[k] !== hb[k]);
    rec(`결정성(CLI): ${label} 두 번 생성 해시 동일(generatedAt 제외)`, diff.length === 0 && Object.keys(ha).length > 0, diff.length ? diff.slice(0, 5).join(',') : `${Object.keys(ha).length}개 파일`);
  }

  // 웹 zip
  const port = await freePort();
  const wbase = `http://127.0.0.1:${port}/starter`;
  const wenv = { PORT: String(port) };
  const wsrv = startServer(path.join(root, 'apps/starter'), { ...wenv }, ['build'], ['STARTER_REGISTRY_URL', 'STARTER_REGISTRY_TOKEN', 'STARTER_AUTH', 'BASE_PATH', 'ORIGIN']);
  const up = await waitUp(wsrv, wbase + '/health');
  rec('웹: apps/starter node build 기동', up, up ? '' : tail(wsrv.err || wsrv.out));
  if (up) {
    const q = (features) => '?' + new URLSearchParams({ name: '검증 앱', slug: SLUG, orgDb: 'demo_app', features: features.join(',') }).toString();
    for (const [label, features] of [['log,crud,grid', ['log', 'crud', 'grid']], ['전체 7개', ALL]]) {
      const z1 = await http(wbase + '/api/starter.zip' + q(features));
      await sleep(1100);
      const z2 = await http(wbase + '/api/starter.zip' + q(features));
      rec(`웹 zip: ${label} 200 application/zip`, z1.status === 200 && z2.status === 200 && z1.headers.get('content-type') === 'application/zip', `${z1.status}/${z2.status} ${z1.text.slice(0, 120).replace(/[^\x20-\x7e가-힣{}":,._-]/g, '')}`);
      if (z1.status !== 200 || z2.status !== 200) continue;
      const e1 = parseZip(z1.buf), e2 = parseZip(z2.buf);
      const norm = (es) => es.filter((e) => !e.name.endsWith('/.wiax/starter.json')).map((e) => e.name + ':' + e.crc + ':' + e.raw.toString('base64'));
      rec(`웹 zip 결정성: ${label} 두 번 받아 starter.json 제외 바이트 동일`, eqJson(e1.map((e) => e.name), e2.map((e) => e.name)) && eqJson(norm(e1), norm(e2)), `${e1.length}개 항목`);
      // CLI 와 비교: 웹이 보여 주는 명령 형식 그대로(셸 없이)
      const cwd = path.join(tmp, 'webcli', label.replace(/[^a-z0-9]/gi, '_'));
      fs.mkdirSync(cwd, { recursive: true });
      const r = cli([SLUG, '--name', '검증 앱', '--slug', SLUG, '--org-db', 'demo_app', `--features=${features.join(',')}`, '--yes'], cwd);
      const zip = new Map(e1.map((e) => [e.name.replace(/^[^/]+\//, ''), e.data]));
      const diffs = r.code === 0 ? compareTrees(zip, readTree(path.join(cwd, SLUG))) : ['CLI 실패 ' + tail(r.out, 3)];
      rec(`웹 zip == CLI: ${label}`, diffs.length === 0, diffs.slice(0, 4).join('; ') || `${zip.size}개 파일 동일`);
    }
  }
  killProc(wsrv.p); servers.delete(wsrv.p);
}

// ---------- 9. base 템플릿 그대로
if (!has('--skip-base')) {
  const t = path.join(tmp, 'tpl-raw');
  fs.cpSync(path.join(root, 'templates/base'), t, { recursive: true, filter: (s) => !/node_modules|\.svelte-kit|[\\/]build$/.test(s) });
  prepareInstall(t);
  buildSteps('templates/base 토큰 그대로', t, [['install'], ['check'], ['build'], ['test']]);
}

// ---------- 10. Docker 이미지(전체 조합 1개)
async function dockerImage() {
  if (!fs.existsSync(pristineFull)) { rec('docker: 전체 조합 이미지', null, '전체 조합 생성이 없어 미실행'); return; }
  if (!dockerOk()) { rec('docker: 전체 조합 이미지', null, 'Docker 데몬 없음'); return; }
  const ctx = path.join(tmp, 'docker-ctx');
  fs.cpSync(pristineFull, ctx, { recursive: true });
  const vendor = path.join(ctx, 'vendor');
  fs.mkdirSync(vendor);
  const ov = {};
  for (const [n, p] of Object.entries(tgz)) { fs.copyFileSync(p, path.join(vendor, path.basename(p))); ov[n] = 'file:./vendor/' + path.basename(p); }
  const pj = path.join(ctx, 'package.json');
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  j.pnpm = { ...(j.pnpm ?? {}), overrides: ov };
  fs.writeFileSync(pj, JSON.stringify(j, null, 2));
  let r = run('pnpm', ['install', '--lockfile-only'], ctx);
  rec('docker: 임시 복사본 lockfile 생성(vendor tgz)', r.code === 0, r.code ? tail(r.out) : '');
  if (r.code) return;
  let df = fs.readFileSync(path.join(ctx, 'Dockerfile'), 'utf8');
  const marker = 'COPY package.json pnpm-lock.yaml* .npmrc ./';
  if (!df.includes(marker)) { rec('docker: Dockerfile COPY 줄 조정', false, '예상 줄 없음(stage1 방식 적용 불가)'); return; }
  fs.writeFileSync(path.join(ctx, 'Dockerfile'), df.replace(marker, marker + '\nCOPY vendor ./vendor'));
  const tag = 'wiax-verify-demo-full:test';
  images.add(tag);
  const t = Date.now();
  r = run('docker', ['build', '--secret', 'id=npm_token,env=NPM_TOKEN', '-t', tag, ctx], root);
  rec('docker build(전체 조합, 복사본 Dockerfile에만 COPY vendor 추가)', r.code === 0, r.code ? tail(r.out, 25) : `${Math.round((Date.now() - t) / 1000)}s`);
  if (r.code) return;
  const cname = 'wiax-verify-app-' + randomBytes(3).toString('hex');
  const port = await freePort();
  r = run('docker', ['run', '-d', '--name', cname, '-p', `127.0.0.1:${port}:3000`, '-e', `ORIGIN=http://127.0.0.1:${port}`, '-e', 'ALLOWED_DOMAIN=example.com', '-e', `GOOGLE_CLIENT_SECRET=${FAKE.clientSecret}`, '-e', `GOOGLE_CLIENT_ID=${FAKE.clientId}`, tag], root);
  rec('docker run', r.code === 0, r.code ? tail(r.out) : '');
  if (r.code) return;
  containers.add(cname);
  const up = await waitUp({ p: { exitCode: null } }, `http://127.0.0.1:${port}/${SLUG}/health`, 60);
  const hr = up ? await http(`http://127.0.0.1:${port}/${SLUG}/health`) : { status: 0, headers: new Headers() };
  rec('docker: /<slug>/health 200 + 보안 헤더', hr.status === 200 && secHeaders(hr), `${hr.status}`);
  const uid = run('docker', ['exec', cname, 'id', '-u']);
  rec('docker: 비루트 실행', uid.code === 0 && uid.out.trim() !== '0', `uid ${uid.out.trim()}`);
  const w = run('docker', ['exec', cname, 'sh', '-c', 'test -w /app/logs && echo writable']);
  rec('docker: /app/logs 쓰기 가능(node 소유)', w.out.includes('writable'), w.out.trim());
  const b = run('docker', ['exec', cname, 'node', 'build', '--batch']);
  rec('docker: 컨테이너에서 node build --batch(원천 env 없음) 종료 코드 1, 비밀 없음', b.code === 1 && leaks(b.out).length === 0, `exit ${b.code}; ${tail(b.out, 2).slice(0, 200)}`);
  const npmrc = run('docker', ['exec', cname, 'sh', '-c', 'ls -a /app | grep -c "^\\.npmrc$" || true']);
  rec('docker: /app 에 .npmrc 없음', npmrc.out.trim() === '0', npmrc.out.trim());
  let hs = '';
  for (let i = 0; i < 12; i++) { hs = run('docker', ['inspect', '-f', '{{.State.Health.Status}}', cname]).out.trim(); if (hs === 'healthy') break; await sleep(5000); }
  rec('docker: HEALTHCHECK healthy', hs === 'healthy', hs);
  const hist = run('docker', ['history', '--no-trunc', tag]).out;
  rec('docker: history 에 토큰 값 없음', !hist.includes('dummy-token-value'));
  run('docker', ['rm', '-f', cname]); containers.delete(cname);
  run('docker', ['rmi', '-f', tag]); images.delete(tag);
}
if (!has('--skip-docker') && !has('--skip-matrix')) await dockerImage();

// ---------- 11. 회귀: stage2
if (!has('--skip-regression')) {
  const t = Date.now();
  const r = run('node', [path.join(root, 'scripts/verify/stage2.mjs'), '--skip-build', '--skip-workspace'], root);
  const m = r.out.match(/(\d+)\/(\d+) 통과/);
  const failedLines = r.out.split(/\r?\n/).filter((l) => /^FAIL\s/.test(l)).map((l) => l.slice(0, 140));
  if (r.code !== 0) console.log('--- stage2.mjs 출력 끝 40줄 ---\n' + tail(r.out, 40) + '\n---');
  rec('회귀: stage2.mjs --skip-build --skip-workspace', r.code === 0,`${m ? m[0] : '결과 줄 없음'}, ${Math.round((Date.now() - t) / 1000)}s${failedLines.length ? '; 실패: ' + failedLines.slice(0, 6).join(' || ') : ''}`);
}

// ---------- 표
cleanupRuntime();
console.log('\n=== 조합별 ===');
for (const [k, v] of Object.entries(matrixResults)) console.log(`${v} | ${k}`);
console.log('\n=== 결과 ===');
for (const x of results) console.log(`${x.ok === null ? 'SKIP' : x.ok ? 'PASS' : 'FAIL'} | ${x.name}`);
const failed = results.filter((x) => x.ok === false);
const skipped = results.filter((x) => x.ok === null);
console.log(`\n${results.filter((x) => x.ok).length}/${results.length} 통과, 실패 ${failed.length}, 미실행 ${skipped.length}, ${Math.round((Date.now() - T0) / 1000)}초`);
if (failed.length) { console.log('\n실패 항목:'); for (const x of failed) console.log(`- ${x.name}\n    ${x.note}`); }
if (inGha) {
  const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  for (const x of failed) console.log(`::error title=${esc('검증 실패')}::${esc(x.name + ' -- ' + x.note.slice(0, 1500))}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const lines = [`### stage3 ${args.join(' ')}`, '', `${results.filter((x) => x.ok).length}/${results.length} 통과, 실패 ${failed.length}, 미실행 ${skipped.length}`, ''];
    if (failed.length) { lines.push('| 실패 항목 | 내용 |', '|---|---|'); for (const x of failed) lines.push(`| ${cell(x.name)} | ${cell(x.note.slice(0, 400))} |`); }
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n'); } catch { /* 요약은 부가 기능 */ }
  }
}
if (keep || failed.length) console.log('임시 폴더 유지:', tmp);
else {
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { if (isWin) spawnSync('cmd', ['/c', 'rd', '/s', '/q', tmp]); }
  if (fs.existsSync(tmp)) console.log('임시 폴더 삭제 실패:', tmp);
}
process.exit(failed.length ? 1 : 0);
