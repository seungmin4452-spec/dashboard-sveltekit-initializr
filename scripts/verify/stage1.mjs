// 1단계 독립 검증. 사용: node scripts/verify/stage1.mjs [--docker] [--keep]
// 시스템 임시 폴더에서만 작업하고 끝나면 지운다. 레지스트리 대신 로컬 pnpm pack tgz 사용.
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const withDocker = process.argv.includes('--docker');
const keep = process.argv.includes('--keep');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wiax-v1-'));
const results = [];
const env = { ...process.env, NPM_TOKEN: 'dummy-token-value', CI: 'true' };
const isWin = process.platform === 'win32';

function rec(name, ok, note = '') {
  results.push({ name, ok, note });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  -- ' + note : ''}`);
}
function run(cmd, args, cwd, extraEnv = {}) {
  const q = (a) => (isWin && /\s/.test(a) ? `"${a}"` : a);
  const r = spawnSync(cmd, args.map(q), { cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', shell: isWin, maxBuffer: 1 << 28 });
  return { code: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') };
}
const tail = (s, n = 15) => s.trim().split('\n').slice(-n).join('\n');
function walk(dir, base = dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.svelte-kit' || e.name === 'build') continue;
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
    if (f === '.wiax/starter.json') {
      const j = JSON.parse(buf.toString('utf8'));
      delete j.generatedAt;
      buf = Buffer.from(JSON.stringify(j));
    }
    m[f] = createHash('sha256').update(buf).digest('hex');
  }
  return m;
}

// --- 1. 워크스페이스 전체 (--skip-workspace 로 생략)
if (!process.argv.includes('--skip-workspace')) {
  for (const s of [['install', '--frozen-lockfile'], ['build:packages'], ['-r', 'check'], ['-r', 'test']]) {
    const r = run('pnpm', s, root);
    rec('workspace: pnpm ' + s.join(' '), r.code === 0, r.code ? tail(r.out, 25) : '');
  }
}

// --- tgz 준비
const tgzDir = path.join(tmp, 'tgz');
fs.mkdirSync(tgzDir);
const pkgs = { core: 'packages/core', ui: 'packages/ui', starter: 'packages/starter-core', cli: 'packages/create-dashboard' };
const tgz = {};
for (const [k, p] of Object.entries(pkgs)) {
  const r = run('pnpm', ['pack', '--pack-destination', tgzDir], path.join(root, p));
  rec(`pnpm pack ${p}`, r.code === 0, r.code ? tail(r.out) : '');
}
for (const f of fs.readdirSync(tgzDir)) {
  if (f.includes('dashboard-core')) tgz.core = path.join(tgzDir, f);
  else if (f.includes('dashboard-ui')) tgz.ui = path.join(tgzDir, f);
  else if (f.includes('starter-core')) tgz.starter = path.join(tgzDir, f);
  else if (f.includes('create-dashboard')) tgz.cli = path.join(tgzDir, f);
}
const fileUrl = (p) => 'file:' + p.split(path.sep).join('/');

// 7. starter-core tgz 내용
{
  const x = path.join(tmp, 'sc-extract');
  fs.mkdirSync(x);
  run('tar', ['-xzf', path.basename(tgz.starter), '-C', '../sc-extract'], tgzDir);
  const bundlePath = path.join(x, 'package/dist/templates.json');
  const ok = fs.existsSync(bundlePath);
  let missing = ['.npmrc', '.gitignore', '.dockerignore', '.env.example', '.gitlab-ci.yml'];
  if (ok) {
    const txt = fs.readFileSync(bundlePath, 'utf8');
    const paths = new Set(JSON.parse(txt).base.map((f) => f.path)); missing = missing.filter((n) => !paths.has(n));
  }
  rec('starter-core tgz: dist/templates.json 에 점 파일 5종 포함', ok && missing.length === 0, ok ? `누락: ${missing.join(',') || '없음'}` : 'templates.json 없음');
}

// --- 배포 형태 CLI 설치
const cliDir = path.join(tmp, 'cli');
fs.mkdirSync(cliDir);
fs.writeFileSync(path.join(cliDir, 'package.json'), JSON.stringify({
  name: 'cli-host', private: true, version: '0.0.0',
  dependencies: { '@wiax/create-dashboard': fileUrl(tgz.cli), '@wiax/starter-core': fileUrl(tgz.starter) },
  pnpm: { overrides: { '@wiax/starter-core': fileUrl(tgz.starter) } },
}, null, 2));
{
  const r = run('pnpm', ['install'], cliDir);
  rec('CLI tgz 설치(배포 형태)', r.code === 0, r.code ? tail(r.out) : '');
}
const cliBin = path.join(cliDir, 'node_modules/@wiax/create-dashboard/dist/bin.js');
const cli = (args, cwd = tmp) => run('node', [cliBin, ...args], cwd);

function addOverrides(dir, extra = {}) {
  const pj = path.join(dir, 'package.json');
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  j.pnpm = { ...(j.pnpm ?? {}), overrides: { '@wiax/dashboard-core': fileUrl(tgz.core), '@wiax/dashboard-ui': fileUrl(tgz.ui), ...extra } };
  fs.writeFileSync(pj, JSON.stringify(j, null, 2));
}
function buildSteps(label, dir) {
  let ok = true;
  for (const s of [['install'], ['check'], ['build'], ['test']]) {
    const r = run('pnpm', s, dir);
    rec(`${label}: pnpm ${s.join(' ')}`, r.code === 0, r.code ? tail(r.out) : '');
    if (r.code) { ok = false; break; }
  }
  return ok;
}
async function get(url) {
  // Vite 는 Windows 에서 ::1 만 열 수 있어 localhost / [::1] / 127.0.0.1 을 차례로 시도한다
  let last = { status: 0, body: '' };
  for (const host of ['localhost', '[::1]', '127.0.0.1']) {
    try { const r = await fetch(url.replace('localhost', host), { signal: AbortSignal.timeout(20000) }); return { status: r.status, body: await r.text() }; } catch (e) { last = { status: 0, body: String(e) }; }
  }
  return last;
}
async function waitFor(url, ms = 60000) {
  const t = Date.now();
  while (Date.now() - t < ms) { const r = await get(url); if (r.status) return r; await new Promise((r2) => setTimeout(r2, 500)); }
  return { status: 0, body: 'timeout' };
}

// --- 2. 생성 + install/check/build/test + dev
const slug = 'kpi-demo';
const gen1 = path.join(tmp, 'gen1', slug);
fs.mkdirSync(path.dirname(gen1));
{
  const r = cli([slug, '--name', '실적 KPI', '--org-db', 'kpi_demo', '--yes'], path.dirname(gen1));
  rec('CLI 생성(base)', r.code === 0 && fs.existsSync(path.join(gen1, 'package.json')), r.code ? tail(r.out) : '');
  rec('CLI: .env.example → .env 복사 안내 출력', /\.env/.test(r.out) && /pnpm install/.test(r.out));
}
if (fs.existsSync(gen1)) {
  // 6. 점검
  const files = walk(gen1);
  let leftovers = [], bad = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(gen1, f));
    const t = buf.toString('utf8');
    if (/__DASH_(NAME|SLUG)__|__ORG_DB__|__STARTER_VERSION__/.test(t)) leftovers.push(f);
    if (f === 'package.json' && (/"latest"|workspace:/.test(t))) bad.push(f + ':range');
    if (/^\.env(\..*)?$/.test(path.basename(f)) && path.basename(f) !== '.env.example') bad.push(f);
    if (/\.(csv|tsv|xlsx?|parquet|sqlite|db|pem|key|p12|pfx)$/i.test(f) || /^data\//.test(f)) bad.push(f);
    if (/(glpat-|ghp_|AIza|BEGIN PRIVATE KEY|"private_key"|chat\.googleapis\.com\/v1\/spaces)/.test(t)) bad.push(f + ':secret');
  }
  rec('생성 결과: 남은 토큰 0', leftovers.length === 0, leftovers.join(','));
  rec('생성 결과: latest/workspace 없음, .env·데이터·비밀 없음', bad.length === 0, bad.join(','));
  rec('생성 결과: 점 파일 존재', ['.npmrc', '.gitignore', '.dockerignore', '.env.example', '.gitlab-ci.yml', '.wiax/starter.json'].every((f) => files.includes(f)));

  const pristine = fs.cpSync(gen1, path.join(tmp, 'gen1-pristine'), { recursive: true });
  addOverrides(gen1);
  if (buildSteps('생성앱', gen1)) {
    // dev
    const port = 5199;
    const child = spawn('pnpm', ['exec', 'vite', 'dev', '--port', String(port), '--strictPort'], { cwd: gen1, env, shell: isWin, stdio: 'ignore' });
    const page = await waitFor(`http://localhost:${port}/${slug}/`);
    const api = await get(`http://localhost:${port}/${slug}/api/datasets/sample`);
    const health = await get(`http://localhost:${port}/${slug}/health`);
    rec('dev: /<slug>/ 200', page.status === 200, `status ${page.status}`);
    rec('dev: /<slug>/api/datasets/sample 200', api.status === 200, `status ${api.status} ${api.status !== 200 ? api.body.slice(0, 200) : ''}`);
    rec('dev: /<slug>/health 200', health.status === 200, `status ${health.status}`);
    if (isWin) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); else child.kill();
  }

  // 4. 결정성
  const a = path.join(tmp, 'det-a', slug), b = path.join(tmp, 'det-b', slug);
  fs.mkdirSync(path.dirname(a)); fs.mkdirSync(path.dirname(b));
  const args = [slug, '--name', '실적 KPI', '--org-db', 'kpi_demo', '--yes'];
  cli(args, path.dirname(a)); cli(args, path.dirname(b));
  const ha = hashes(a), hb = hashes(b);
  rec('결정성: 두 번 생성 해시 동일(generatedAt 제외)', JSON.stringify(ha) === JSON.stringify(hb), `${Object.keys(ha).length} files`);

  // Docker
  if (withDocker) await dockerChecks();
}

// 3. 템플릿 자체
{
  const t = path.join(tmp, 'tpl-raw');
  fs.cpSync(path.join(root, 'templates/base'), t, { recursive: true, filter: (s) => !/node_modules|\.svelte-kit|[\\/]build$/.test(s) });
  addOverrides(t);
  buildSteps('templates/base 토큰 그대로', t);
}

// 5. CLI 동작
{
  const w = path.join(tmp, 'cli-cases');
  fs.mkdirSync(w);
  const ne = path.join(w, 'nonempty');
  fs.mkdirSync(ne);
  fs.writeFileSync(path.join(ne, 'keep.txt'), 'x');
  let r = cli([ne, '--slug', 'nonempty', '--yes'], w);
  rec('CLI: 비어 있지 않은 폴더 거부(exit≠0, 파일 안 씀)', r.code !== 0 && fs.readdirSync(ne).join() === 'keep.txt', `exit ${r.code}`);
  r = cli([ne, '--slug', 'nonempty', '--yes', '--force'], w);
  rec('CLI: --force 로 생성', r.code === 0 && fs.existsSync(path.join(ne, 'package.json')) && fs.existsSync(path.join(ne, 'keep.txt')), `exit ${r.code} ${r.code ? tail(r.out, 5) : ''}`);
  for (const bad of ['admin', 'A-b', '../x', 'api', 'starter', 'a']) {
    const d = path.join(w, 'bad-' + bad.replace(/[^a-z]/gi, '_'));
    const before = fs.readdirSync(w).length;
    r = cli([d, '--slug', bad, '--yes'], w);
    const wrote = fs.existsSync(d) || fs.readdirSync(w).length !== before;
    rec(`CLI: slug '${bad}' 거부`, r.code !== 0 && !wrote, `exit ${r.code}`);
  }
  for (const bad of ['A', 'a-b', '1abc', '../x', 'x']) {
    const d = path.join(w, 'orgbad-' + bad.replace(/[^a-z0-9]/gi, '_'));
    r = cli([d, '--slug', 'okslug', '--org-db', bad, '--yes'], w);
    rec(`CLI: orgDb '${bad}' 거부`, r.code !== 0 && !fs.existsSync(d), `exit ${r.code}`);
  }
  const d = path.join(w, 'feat');
  r = cli([d, '--slug', 'featapp', '--features', 'auth', '--yes'], w);
  rec('CLI: 준비 중 기능(--features auth) 거부', r.code !== 0 && !fs.existsSync(d), `exit ${r.code}`);
  {
    const dm = path.join(w, 'evil-name');
    r = cli([dm, '--slug', 'evilname', '--name', 'x */ process.exit(7) /*', '--yes'], w);
    rec('CLI: 악성 name 거부', r.code !== 0 && !fs.existsSync(dm), 'exit ' + r.code);
  }
  r = cli(['--help'], w);
  rec('CLI: --help exit 0', r.code === 0);
}

// --- Docker (재사용 가능한 함수 선언은 호이스팅됨)
async function dockerChecks() {
  const ctx = path.join(tmp, 'docker-ctx');
  fs.cpSync(path.join(tmp, 'gen1-pristine'), ctx, { recursive: true });
  const vendor = path.join(ctx, 'vendor');
  fs.mkdirSync(vendor);
  fs.copyFileSync(tgz.core, path.join(vendor, path.basename(tgz.core)));
  fs.copyFileSync(tgz.ui, path.join(vendor, path.basename(tgz.ui)));
  const pj = path.join(ctx, 'package.json');
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  j.pnpm = { overrides: { '@wiax/dashboard-core': 'file:./vendor/' + path.basename(tgz.core), '@wiax/dashboard-ui': 'file:./vendor/' + path.basename(tgz.ui) } };
  fs.writeFileSync(pj, JSON.stringify(j, null, 2));
  let r = run('pnpm', ['install', '--lockfile-only'], ctx);
  rec('docker: 임시 복사본 lockfile 생성', r.code === 0, r.code ? tail(r.out) : '');
  // 임시 복사본에서만: vendor를 install 전에 복사(원본 Dockerfile은 COPY . . 가 install 뒤라 file: 해석 불가)
  let df = fs.readFileSync(path.join(ctx, 'Dockerfile'), 'utf8');
  df = df.replace('COPY package.json pnpm-lock.yaml* .npmrc ./', 'COPY package.json pnpm-lock.yaml* .npmrc ./\nCOPY vendor ./vendor');
  fs.writeFileSync(path.join(ctx, 'Dockerfile'), df);
  const adjusted = ['Dockerfile: COPY vendor 추가(복사본만)'];
  const tag = 'wiax-verify-kpi-demo:test';
  const t0 = Date.now();
  r = run('docker', ['build', '--secret', 'id=npm_token,env=NPM_TOKEN', '-t', tag, ctx]);
  rec('docker build', r.code === 0, r.code ? tail(r.out, 25) : `${Math.round((Date.now() - t0) / 1000)}s; 조정: ${adjusted.join('; ')}`);
  if (r.code) return;
  const cname = 'wiax-verify-kpi-demo';
  run('docker', ['rm', '-f', cname]);
  r = run('docker', ['run', '-d', '--name', cname, '-p', '3911:3000', tag]);
  rec('docker run', r.code === 0, r.code ? tail(r.out) : '');
  const page = await waitFor('http://localhost:3911/kpi-demo/health');
  const api = await get('http://localhost:3911/kpi-demo/api/datasets/sample');
  const home = await get('http://localhost:3911/kpi-demo/');
  rec('docker: /<slug>/health 200', page.status === 200, `status ${page.status}`);
  rec('docker: /<slug>/api/datasets/sample 200', api.status === 200, `status ${api.status} ${api.status !== 200 ? api.body.slice(0, 200) : ''}`);
  rec('docker: /<slug>/ 200', home.status === 200, `status ${home.status}`);
  r = run('docker', ['exec', cname, 'id', '-u']);
  rec('docker: 비루트 실행', r.code === 0 && r.out.trim() !== '0', `uid ${r.out.trim()}`);
  let health = '';
  for (let i = 0; i < 20; i++) {
    health = run('docker', ['inspect', '-f', '{{.State.Health.Status}}', cname]).out.trim();
    if (health === 'healthy') break;
    await new Promise((r2) => setTimeout(r2, 5000));
  }
  rec('docker: HEALTHCHECK healthy', health === 'healthy', health);
  const hist = run('docker', ['history', '--no-trunc', tag]).out;
  rec('docker: history 에 토큰 값 없음', !hist.includes('dummy-token-value'));
  const fsTar = path.join(tmp, 'image-fs.tar');
  run('docker', ['export', '-o', fsTar, cname]);
  const ex = path.join(tmp, 'image-fs');
  fs.mkdirSync(ex);
  run('tar', ['-xf', 'image-fs.tar', '-C', 'image-fs'], tmp);
  let hit = [];
  (function scan(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (['proc', 'sys', 'dev'].includes(e.name) && d === ex) continue;
      if (e.isDirectory()) scan(p);
      else if (e.isFile()) {
        if (e.name === '.npmrc' && !path.relative(ex, p).split(path.sep).join('/').startsWith('usr/local/lib/node_modules/npm/')) hit.push('file:' + path.relative(ex, p));
        try { if (fs.statSync(p).size < 5e6 && fs.readFileSync(p).includes('dummy-token-value')) hit.push(path.relative(ex, p)); } catch {}
      }
    }
  })(ex);
  rec('docker: 이미지 파일 시스템에 토큰·.npmrc 없음', hit.length === 0, hit.slice(0, 5).join(','));
  run('docker', ['rm', '-f', cname]);
  run('docker', ['rmi', '-f', tag]);
}

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (keep || failed.length) console.log('임시 폴더 유지:', tmp);
else { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { if (isWin) spawnSync('cmd', ['/c', 'rd', '/s', '/q', tmp]); } if (fs.existsSync(tmp)) console.log('임시 폴더 삭제 실패:', tmp); }
process.exit(failed.length ? 1 : 0);
