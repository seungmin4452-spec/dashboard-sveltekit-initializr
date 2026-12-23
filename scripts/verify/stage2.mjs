// 2단계 독립 검증. 사용: node scripts/verify/stage2.mjs [--skip-build] [--skip-workspace] [--keep]
// (3단계 이후) 모든 기능이 열려 "준비 중 기능" 시험은 존재하지 않는 기능 id(nofeature)로 대체했다.
// 빌드된 스타터 웹(node build)을 띄워 API·zip·보안 헤더·생성 로그를 확인하고,
// 웹 zip 과 빌드된 CLI 결과를 파일 단위로 비교한다(완료 기준). 임시 폴더는 시스템 임시 폴더만 쓴다.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Set(process.argv.slice(2));
const keep = args.has('--keep');
const isWin = process.platform === 'win32';
const t0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wiax-v2-'));
const results = [];

function rec(name, ok, note = '') {
  results.push({ name, ok: !!ok, note });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  -- ' + note : ''}`);
}
function run(cmd, a, cwd, extraEnv = {}) {
  const q = (s) => (isWin && /[\s&()]/.test(s) ? `"${s}"` : s);
  const r = spawnSync(cmd, a.map(q), { cwd, env: { ...process.env, CI: 'true', ...extraEnv }, encoding: 'utf8', shell: isWin, maxBuffer: 1 << 28 });
  return { code: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') };
}
const tail = (s, n = 15) => s.trim().split('\n').slice(-n).join('\n');
const eqJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- 1. 빌드
if (!args.has('--skip-build')) {
  let r = run('pnpm', ['build:packages'], root);
  rec('build: pnpm build:packages', r.code === 0, r.code ? tail(r.out, 25) : '');
  r = run('pnpm', ['--filter', 'starter', 'build'], root);
  rec('build: pnpm --filter starter build', r.code === 0, r.code ? tail(r.out, 25) : '');
}

// ---------- starter-core (빌드 산출물), 최소 zip 해석기
const pure = await import(pathToFileURL(path.join(root, 'packages/starter-core/dist/pure.js')).href);
const { validateMetadata, comparePaths, defaultFeatures } = pure;
const cliBin = path.join(root, 'packages/create-dashboard/dist/bin.js');

function parseZip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('EOCD 없음');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('중앙 디렉터리 서명 오류');
    const method = buf.readUInt16LE(p + 10);
    const time = buf.readUInt16LE(p + 12);
    const date = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const attr = buf.readUInt32LE(p + 38);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28);
    const raw = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
    const data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    entries.push({ name, method, time, date, crc, csize, usize, attr, data, raw });
    p += 46 + nl + el + cl;
  }
  return entries;
}

// ---------- 서버
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
  });
}
let server = null;
let serverOut = '';
let serverErr = '';
function killServer() {
  if (!server || server.killed || server.exitCode !== null) return;
  if (isWin) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill('SIGKILL');
}
process.on('exit', killServer);
process.on('SIGINT', () => { killServer(); process.exit(130); });

let base = '';
async function http(p, opts = {}) {
  const r = await fetch(base + p, { redirect: 'manual', signal: AbortSignal.timeout(30000), ...opts });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch { /* 본문이 JSON 아님 */ }
  return { status: r.status, headers: r.headers, buf, text: buf.toString('utf8'), json };
}
const qs = (o) => '?' + new URLSearchParams(o).toString();
const ct = (r) => r.headers.get('content-type') ?? '';

async function main() {
  // ---------- 2. 서버 기동
  const port = await freePort();
  base = `http://127.0.0.1:${port}/starter`;
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production' };
  for (const k of ['STARTER_REGISTRY_URL', 'STARTER_REGISTRY_TOKEN', 'STARTER_AUTH', 'BASE_PATH', 'ORIGIN']) delete env[k];
  server = spawn(process.execPath, ['build'], { cwd: path.join(root, 'apps/starter'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { serverOut += d; });
  server.stderr.on('data', (d) => { serverErr += d; });
  let up = false;
  for (let i = 0; i < 80 && server.exitCode === null; i++) {
    try { const r = await fetch(base + '/health', { signal: AbortSignal.timeout(2000) }); if (r.status) { up = true; break; } } catch { /* 아직 */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  rec('server: node build 기동 후 /starter/health 응답', up, up ? `port ${port}` : tail(serverErr || serverOut));
  if (!up) return;

  // ---------- 3. API
  const names = []; // 생성 로그에 이름이 새지 않았는지 볼 이름들
  let zipOk = 0; // 200 으로 받은 zip 횟수
  async function zipGet(query) {
    const r = await http('/api/starter.zip' + qs(query));
    if (r.status === 200) zipOk++;
    if (query.name) names.push(query.name);
    return r;
  }

  const health = await http('/health');
  rec('API /health: 200 ok text/plain', health.status === 200 && health.text === 'ok' && /^text\/plain/.test(ct(health)), `${health.status} ${ct(health)} ${JSON.stringify(health.text)}`);

  const metaRes = await http('/api/metadata');
  let meta = null;
  let metaValid = false;
  try { meta = validateMetadata(metaRes.json); metaValid = true; } catch (e) { metaValid = false; }
  rec('API /api/metadata: 200 JSON, validateMetadata 통과', metaRes.status === 200 && /json/.test(ct(metaRes)) && metaValid, `${metaRes.status} ${ct(metaRes)}`);
  if (!meta) return;
  const defFeatures = defaultFeatures(meta);

  const baseQ = { name: '사료 KPI', slug: 'feed-kpi', orgDb: 'feed_kpi' };
  const pv = await http('/api/preview' + qs({ ...baseQ, features: defFeatures.join(',') }));
  const pvOk = pv.status === 200 && /json/.test(ct(pv)) && Array.isArray(pv.json?.files) && Array.isArray(pv.json?.features) && Array.isArray(pv.json?.notices);
  rec('API preview: 200 {files,features,notices} 형식', pvOk, `${pv.status} ${ct(pv)}`);
  const pvFiles = pv.json?.files ?? [];
  let sorted = true;
  for (let i = 1; i < pvFiles.length; i++) if (comparePaths(pvFiles[i - 1].path, pvFiles[i].path) >= 0) { sorted = false; break; }
  rec('API preview: files 가 comparePaths 순서, 비어 있지 않음', sorted && pvFiles.length > 0, `${pvFiles.length} files`);
  rec('API preview: files 항목은 {path,size}만, 중복 경로 없음', pvFiles.every((f) => Object.keys(f).sort().join() === 'path,size' && Number.isInteger(f.size)) && new Set(pvFiles.map((f) => f.path)).size === pvFiles.length);

  // 크기·내용: zip 의 실제 내용과 맞춰 본다
  const zr = await zipGet({ ...baseQ, features: defFeatures.join(',') });
  const zEntries = zr.status === 200 ? parseZip(zr.buf) : [];
  const zmap = new Map(zEntries.map((e) => [e.name.replace(/^[^/]+\//, ''), e]));
  const sizeBad = pvFiles.filter((f) => zmap.get(f.path)?.data.length !== f.size).map((f) => f.path);
  rec('API preview: size 가 실제 내용 바이트 수와 일치', zEntries.length > 0 && sizeBad.length === 0 && zmap.size === pvFiles.length, sizeBad.slice(0, 5).join(',') || `${pvFiles.length}개 확인`);

  // file= : 전체 파일 확인(텍스트는 내용 비교, 바이너리는 content null)
  let fileBad = [];
  let sawBinary = 0;
  for (const f of pvFiles) {
    const fr = await http('/api/preview' + qs({ ...baseQ, features: defFeatures.join(','), file: f.path }));
    const z = zmap.get(f.path);
    const j = fr.json;
    const shapeOk = fr.status === 200 && /^application\/json/.test(ct(fr)) && j && Object.keys(j).sort().join() === 'binary,content,path,size' && j.path === f.path && j.size === f.size;
    let contentOk = false;
    if (shapeOk) {
      if (j.binary) { sawBinary++; contentOk = j.content === null; }
      else if (typeof j.content !== 'string') contentOk = false;
      else if (f.path === '.wiax/starter.json') { const x = JSON.parse(j.content), y = JSON.parse(z.data.toString('utf8')); delete x.generatedAt; delete y.generatedAt; contentOk = eqJson(x, y); } // generatedAt 만 예외
      else contentOk = Buffer.from(j.content, 'utf8').equals(z.data);
    }
    if (!shapeOk || !contentOk) fileBad.push(f.path);
  }
  rec('API preview&file=: 모든 파일 {path,size,binary,content} JSON, 내용이 zip 과 같음', pvFiles.length > 0 && fileBad.length === 0, fileBad.slice(0, 5).join(',') || `${pvFiles.length}개, 바이너리 ${sawBinary}개`);

  for (const bad of ['no/such/file.txt', '../package.json', '../../etc/passwd', '..%2f..%2fpackage.json', '/etc/passwd', 'C:\\Windows\\win.ini']) {
    const r = await http('/api/preview' + qs({ ...baseQ, features: '' }) + '&file=' + (bad.includes('%') ? bad : encodeURIComponent(bad)));
    rec(`API preview&file=${bad}: 404 JSON {error}`, r.status === 404 && /^application\/json/.test(ct(r)) && typeof r.json?.error === 'string', `${r.status} ${ct(r)}`);
  }

  // 검증 실패 400
  const longName = 'a'.repeat(201);
  const badCases = [
    ['잘못된 slug(A-b)', { ...baseQ, slug: 'A-b', features: '' }],
    ['예약 slug(admin)', { ...baseQ, slug: 'admin', features: '' }],
    ['예약 slug(starter)', { ...baseQ, slug: 'starter', features: '' }],
    ['201자 name', { ...baseQ, name: longName, features: '' }],
    ['201자 slug', { ...baseQ, slug: 'a'.repeat(201), features: '' }],
    ['201자 orgDb', { ...baseQ, orgDb: 'a'.repeat(201), features: '' }],
    ['201자 features', { ...baseQ, features: 'a'.repeat(201) }],
    ['orgDb 누락', { name: baseQ.name, slug: baseQ.slug, features: '' }],
    ['악성 name(주석 탈출)', { ...baseQ, name: 'x */ process.exit(7) /*', features: '' }],
  ];
  for (const [label, q] of badCases) {
    for (const route of ['preview', 'starter.zip']) {
      const r = await http(`/api/${route}` + qs(q));
      rec(`API ${route} ${label}: 400 {error,issues}`, r.status === 400 && /^application\/json/.test(ct(r)) && typeof r.json?.error === 'string' && Array.isArray(r.json?.issues) && r.json.issues.length > 0, `${r.status} ${r.text.slice(0, 120)}`);
    }
  }
  const unavail = await http('/api/preview' + qs({ ...baseQ, features: 'nofeature' }));
  rec('API 없는 기능(nofeature) 요청: 400 {error,issues}', unavail.status === 400 && Array.isArray(unavail.json?.issues), `${unavail.status}`);
  const noLeak = badCases.length && (await http('/api/preview' + qs({ ...baseQ, slug: 'admin', features: '' })));
  rec('API 오류 본문에 서버 경로 없음', !/[A-Za-z]:\\|\/Users\/|node_modules|\bat .*\(/.test(noLeak.text), noLeak.text.slice(0, 80));

  // ---------- zip 형식
  const cd = zr.headers.get('content-disposition');
  rec('zip: 200, content-type application/zip', zr.status === 200 && ct(zr) === 'application/zip', `${zr.status} ${ct(zr)}`);
  rec('zip: Content-Disposition attachment; filename="<slug>-dashboard.zip"', cd === 'attachment; filename="feed-kpi-dashboard.zip"', String(cd));
  const tops = new Set(zEntries.map((e) => e.name.split('/')[0]));
  rec('zip: 최상위 폴더가 <slug>-dashboard/ 하나', tops.size === 1 && tops.has('feed-kpi-dashboard') && zEntries.every((e) => e.name.startsWith('feed-kpi-dashboard/')), [...tops].join(','));
  rec('zip: 모든 항목 DOS 시각 1980-01-01 00:00:00', zEntries.length > 0 && zEntries.every((e) => e.time === 0 && e.date === 0x21), `${zEntries.filter((e) => e.time !== 0 || e.date !== 0x21).length}개 불일치`);
  rec('zip: 항목 순서가 comparePaths, 파일 항목만(폴더 항목 없음)', zEntries.every((e, i) => !e.name.endsWith('/') && (i === 0 || comparePaths(zEntries[i - 1].name, e.name) < 0)));
  rec('zip: 항목 CRC 가 내용과 일치', typeof zlib.crc32 !== 'function' || zEntries.every((e) => zlib.crc32(e.data) === e.crc));
  rec('zip: 권한 비트 고정(0100644)', zEntries.every((e) => e.attr >>> 16 === 0o100644), `${zEntries.filter((e) => e.attr >>> 16 !== 0o100644).length}개 불일치`);
  rec('zip: 목록이 preview 와 같음', eqJson([...zmap.keys()], pvFiles.map((f) => f.path)));

  // ---------- 보안 헤더
  const page = await http('/');
  const hdr = (r, k) => r.headers.get(k);
  rec('page /starter/: 200 text/html', page.status === 200 && /^text\/html/.test(ct(page)), `${page.status} ${ct(page)}`);
  for (const [label, r] of [['page', page], ['health', health], ['metadata', metaRes], ['preview', pv], ['zip', zr]]) {
    const ok = hdr(r, 'x-content-type-options') === 'nosniff' && hdr(r, 'x-frame-options') === 'DENY' && hdr(r, 'referrer-policy') === 'same-origin';
    rec(`headers ${label}: nosniff, X-Frame-Options DENY, Referrer-Policy same-origin`, ok, `${hdr(r, 'x-content-type-options')}|${hdr(r, 'x-frame-options')}|${hdr(r, 'referrer-policy')}`);
  }
  const csp = hdr(page, 'content-security-policy') ?? '';
  const want = ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"];
  rec('headers page: Content-Security-Policy 에 default-src/object-src/base-uri/frame-ancestors', want.every((w) => csp.includes(w)), csp.slice(0, 200) || '헤더 없음');
  rec('headers page: CSP 에 외부 출처·unsafe-inline/eval 없음', csp.length > 0 && !/https?:|unsafe-inline|unsafe-eval|\*/.test(csp));
  rec('API: 응답 cache-control no-store', hdr(pv, 'cache-control') === 'no-store' && hdr(zr, 'cache-control') === 'no-store');

  // ---------- 4. 완료 기준: 웹 zip == CLI
  const cases = [
    ['a 기본(features 쿼리 없음)', { name: '사료 KPI', slug: 'feed-kpi', orgDb: 'feed_kpi' }, null],
    ['b features= 비어 있음', { name: 'Empty Features', slug: 'empty-feat', orgDb: 'empty_feat', features: '' }, null],
    ['c 한글 이름', { name: '사료영업본부', slug: 'feed-sales', orgDb: 'feed_sales', features: '' }, null],
    ['d 특수문자 이름', { name: 'Sales & Ops (KR)·영업.팀_1', slug: 'sales-ops', orgDb: 'sales_ops', features: '' }, null],
  ];
  const cmdFor = (q, features) => [
    'pnpm create @wiax/dashboard', q.slug, `--name "${q.name}"`, `--slug ${q.slug}`, `--org-db ${q.orgDb}`, `--features=${features.join(',')}`, '--yes',
  ].join(' ');
  // 웹이 보여 줄 명령 문자열을 공백·큰따옴표 기준으로 인자 배열로 옮긴다(셸 없음)
  function tokenize(cmd) {
    const out = [];
    const re = /"([^"]*)"|(\S+)/g;
    let m;
    while ((m = re.exec(cmd))) out.push(m[1] !== undefined ? m[1] : m[2]);
    // --name "x" 는 이전 토큰 '--name' 과 값 'x' 로 분리돼 있어 그대로 쓰면 된다
    return out;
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
    const a = [...zip.keys()].sort(), b = [...dirFiles.keys()].sort();
    for (const f of a) if (!dirFiles.has(f)) diffs.push('CLI에 없음:' + f);
    for (const f of b) if (!zip.has(f)) diffs.push('zip에 없음:' + f);
    for (const f of a) {
      if (!dirFiles.has(f)) continue;
      let x = zip.get(f), y = dirFiles.get(f);
      if (f === '.wiax/starter.json') {
        const jx = JSON.parse(x.toString('utf8')), jy = JSON.parse(y.toString('utf8'));
        const gx = jx.generatedAt, gy = jy.generatedAt;
        delete jx.generatedAt; delete jy.generatedAt;
        if (typeof gx !== 'string' || typeof gy !== 'string') diffs.push('generatedAt 없음');
        if (JSON.stringify(jx) !== JSON.stringify(jy)) diffs.push('starter.json 내용 다름');
        continue;
      }
      if (!x.equals(y)) diffs.push('내용 다름:' + f);
    }
    return diffs;
  }
  let caseNo = 0;
  for (const [label, q, _] of cases) {
    caseNo++;
    const query = { ...q };
    const web = await zipGet(query);
    const defaultsUsed = q.features === undefined ? defFeatures : (q.features === '' ? [] : q.features.split(','));
    const cmd = cmdFor(q, defaultsUsed);
    const toks = tokenize(cmd).slice(3); // 'pnpm create @wiax/dashboard' 제외
    const cwd = path.join(tmp, `cli-${caseNo}`);
    fs.mkdirSync(cwd);
    const r = spawnSync(process.execPath, [cliBin, ...toks], { cwd, encoding: 'utf8' });
    const outDir = path.join(cwd, q.slug);
    const generated = r.status === 0 && fs.existsSync(outDir);
    let diffs = ['비교 못 함'];
    if (web.status === 200 && generated) {
      const zip = new Map(parseZip(web.buf).map((e) => [e.name.replace(/^[^/]+\//, ''), e.data]));
      diffs = compareTrees(zip, readTree(outDir));
    }
    rec(`web zip == CLI: ${label}`, web.status === 200 && generated && diffs.length === 0, `web ${web.status}, cli exit ${r.status}, ${diffs.slice(0, 4).join('; ') || (generated ? readTree(outDir).size + '개 파일 동일' : (r.stderr || r.stdout || '').slice(0, 150))}`);
    rec(`CLI 명령 문자열: ${label} 의 --features 형식`, /--features=\S*( |$)/.test(cmd) && cmd.endsWith('--yes'), cmd);

    if (caseNo === 1) {
      // 보너스: --features 를 아예 안 쓴 CLI(기본 기능)와도 같아야 한다(웹 쿼리에 features 없음 == CLI 기본)
      const cwd2 = path.join(tmp, 'cli-1b');
      fs.mkdirSync(cwd2);
      const r2 = spawnSync(process.execPath, [cliBin, q.slug, '--name', q.name, '--slug', q.slug, '--org-db', q.orgDb, '--yes'], { cwd: cwd2, encoding: 'utf8' });
      let d2 = ['비교 못 함'];
      if (web.status === 200 && r2.status === 0) d2 = compareTrees(new Map(parseZip(web.buf).map((e) => [e.name.replace(/^[^/]+\//, ''), e.data])), readTree(path.join(cwd2, q.slug)));
      rec('web zip(features 없음) == CLI(--features 생략)', d2.length === 0, d2.slice(0, 3).join('; '));
    }
  }
  {
    // (e) 준비 중 기능: 웹 400, CLI 비정상 종료·아무것도 쓰지 않음
    const q = { name: '사료 KPI', slug: 'feed-kpi', orgDb: 'feed_kpi', features: ' nofeature , nofeature ' };
    const web = await zipGet(q);
    const webPv = await http('/api/preview' + qs(q));
    rec('(e) features=" nofeature , nofeature ": 웹 zip 400 {error,issues}', web.status === 400 && Array.isArray(web.json?.issues), `${web.status} ${web.text.slice(0, 100)}`);
    rec('(e) features=" nofeature , nofeature ": 웹 preview 400', webPv.status === 400, String(webPv.status));
    const cwd = path.join(tmp, 'cli-e');
    fs.mkdirSync(cwd);
    const cmd = cmdFor(q, ['nofeature']);
    const r = spawnSync(process.execPath, [cliBin, ...tokenize(cmd).slice(3)], { cwd, encoding: 'utf8' });
    rec('(e) CLI: 비정상 종료, 폴더 안 만듦', r.status !== 0 && r.status !== null && fs.readdirSync(cwd).length === 0, `exit ${r.status} ${(r.stderr || '').trim().slice(0, 100)}`);
    // 공백·중복이 있는 기능 목록 정규화: features=,, (빈 항목만) 는 기능 없음과 같아야 한다
    const w1 = await zipGet({ name: '사료 KPI', slug: 'feed-kpi', orgDb: 'feed_kpi', features: ' , ,' });
    const w2 = await zipGet({ name: '사료 KPI', slug: 'feed-kpi', orgDb: 'feed_kpi', features: '' });
    const strip = (r) => parseZip(r.buf).filter((e) => !e.name.endsWith('.wiax/starter.json')).map((e) => e.name + e.crc);
    rec('features=" , ," 는 features= 와 같은 결과(빈 항목 제거)', w1.status === 200 && w2.status === 200 && eqJson(strip(w1), strip(w2)), `${w1.status}/${w2.status}`);
  }

  // ---------- 5. 결정성
  {
    const q = { name: 'Sales & Ops (KR)·영업.팀_1', slug: 'sales-ops', orgDb: 'sales_ops', features: '' };
    const a = await zipGet(q);
    await new Promise((r) => setTimeout(r, 1200)); // generatedAt 이 달라질 시간
    const b = await zipGet(q);
    const ea = parseZip(a.buf), eb = parseZip(b.buf);
    const order = eqJson(ea.map((e) => e.name), eb.map((e) => e.name));
    const norm = (es) => es.filter((e) => !e.name.endsWith('/.wiax/starter.json')).map((e) => ({ n: e.name, c: e.crc, t: e.time, d: e.date, at: e.attr, z: e.raw.toString('base64') }));
    rec('결정성: 같은 요청 zip 두 번, 항목 순서 동일', order && ea.length > 0, `${ea.length}/${eb.length} 항목`);
    rec('결정성: starter.json 제외 항목의 CRC·시각·권한·압축 바이트 동일', eqJson(norm(ea), norm(eb)));
    const sa = ea.find((e) => e.name.endsWith('/.wiax/starter.json')), sb = eb.find((e) => e.name.endsWith('/.wiax/starter.json'));
    const ja = JSON.parse(sa.data.toString('utf8')), jb = JSON.parse(sb.data.toString('utf8'));
    const ga = ja.generatedAt, gb = jb.generatedAt;
    delete ja.generatedAt; delete jb.generatedAt;
    rec('결정성: starter.json 은 generatedAt 만 다를 수 있음', eqJson(ja, jb) && typeof ga === 'string' && typeof gb === 'string', `${ga} / ${gb}`);
  }

  // ---------- 6. 생성 로그
  {
    await new Promise((r) => setTimeout(r, 500));
    const lines = serverOut.split(/\r?\n/).filter((l) => l.trim());
    const gen = [];
    const badJson = [];
    for (const l of lines) {
      if (!l.includes('starter.generate')) continue;
      try { gen.push(JSON.parse(l)); } catch { badJson.push(l); }
    }
    rec('log: zip 200 한 번당 starter.generate 한 줄(정확히)', gen.length === zipOk && badJson.length === 0, `줄 ${gen.length}, 200 응답 ${zipOk}, 깨진 줄 ${badJson.length}`);
    const keyOk = gen.every((g) => Object.keys(g).join() === 'ts,event,slug,features' && g.event === 'starter.generate' && typeof g.slug === 'string' && Array.isArray(g.features) && !Number.isNaN(Date.parse(g.ts)));
    rec('log: 키가 정확히 {ts,event,slug,features}', gen.length > 0 && keyOk, gen[0] ? JSON.stringify(gen[0]) : '줄 없음');
    const leaked = names.filter((n) => serverOut.includes(n) || serverErr.includes(n));
    rec('log: 서버 stdout/stderr 에 이름·IP 없음', leaked.length === 0 && !serverOut.split(/\r?\n/).some((l) => l.includes('starter.generate') && /\d+\.\d+\.\d+\.\d+|::1/.test(l)), leaked.join(','));
    rec('log: 400 요청과 preview 는 기록하지 않음', gen.every((g) => ['feed-kpi', 'empty-feat', 'feed-sales', 'sales-ops'].includes(g.slug)) && !gen.some((g) => g.features.includes('nofeature')));
    rec('server: stderr 에 오류 없음', serverErr.trim() === '', serverErr.trim().slice(0, 200));
  }
}

try {
  await main();
} catch (e) {
  rec('검증 스크립트 예외', false, String(e?.stack ?? e).slice(0, 400));
} finally {
  killServer();
}

// ---------- 7. 워크스페이스
if (!args.has('--skip-workspace')) {
  for (const s of [['check'], ['test']]) {
    const r = run('pnpm', s, root);
    rec('workspace: pnpm ' + s.join(' '), r.code === 0, r.code ? tail(r.out, 25) : '');
  }
}

// ---------- 8. 표
const failed = results.filter((x) => !x.ok);
console.log('\n=== 결과 ===');
for (const x of results) console.log(`${x.ok ? 'PASS' : 'FAIL'} | ${x.name}`);
console.log(`\n${results.length - failed.length}/${results.length} 통과, ${Math.round((Date.now() - t0) / 1000)}초`);
if (failed.length) { console.log('\n실패 항목:'); for (const x of failed) console.log(`- ${x.name}\n    ${x.note}`); }
if (keep || failed.length) console.log('임시 폴더 유지:', tmp);
else {
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { if (isWin) spawnSync('cmd', ['/c', 'rd', '/s', '/q', tmp]); }
  if (fs.existsSync(tmp)) console.log('임시 폴더 삭제 실패:', tmp);
}
process.exit(failed.length ? 1 : 0);
