#!/usr/bin/env node
// 사내 @wiax 레지스트리 없이 생성된 부서 앱을 개인 PC에서 시험하기 위한 도구.
// 이 워크스페이스의 @wiax 패키지를 빌드·pack 해서 <앱>/vendor/*.tgz 로 넣고,
// 앱 package.json 의 pnpm.overrides 를 file:./vendor/... 로 맞춘다(scripts/verify 와 같은 방식).
//
//   pnpm local:packages <앱 폴더>          빌드 + pack + overrides
//   pnpm local:packages <앱 폴더> --remove  vendor/ 와 overrides 를 걷어 낸다(레지스트리가 생긴 뒤)
//
// 앱의 .npmrc 는 건드리지 않는다(나중에 GitLab 레지스트리에 그대로 쓴다). 토큰은 필요 없다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** 부서 앱이 쓰는 런타임 패키지(스타터 도구 starter-core·create-dashboard 제외) */
const PACKAGES = ['core', 'ui', 'auth', 'batch', 'db', 'grid', 'log'];

const args = process.argv.slice(2);
const remove = args.includes('--remove');
const target = args.find((a) => !a.startsWith('--'));
if (!target) {
  console.error('사용법: pnpm local:packages <앱 폴더> [--remove]');
  process.exit(2);
}
const app = path.resolve(process.env.INIT_CWD ?? process.cwd(), target);
const pjPath = path.join(app, 'package.json');
if (!fs.existsSync(pjPath)) fail(`${app} 에 package.json 이 없습니다.`);
if (!fs.existsSync(path.join(app, '.wiax', 'starter.json'))) fail(`${app} 는 대시보드 스타터로 만든 앱이 아닙니다(.wiax/starter.json 없음).`);
if (path.relative(root, app) === '' || !path.relative(root, app).startsWith('..')) fail('스타터 워크스페이스 안의 폴더는 대상으로 쓸 수 없습니다.');

const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
const vendor = path.join(app, 'vendor');

if (remove) {
  if (pj.pnpm?.overrides) {
    for (const k of Object.keys(pj.pnpm.overrides)) if (k.startsWith('@wiax/')) delete pj.pnpm.overrides[k];
    if (Object.keys(pj.pnpm.overrides).length === 0) delete pj.pnpm.overrides;
    if (Object.keys(pj.pnpm).length === 0) delete pj.pnpm;
  }
  writeJson(pjPath, pj);
  fs.rmSync(vendor, { recursive: true, force: true });
  console.log('vendor/ 와 @wiax overrides 를 지웠습니다. 레지스트리 토큰(NPM_TOKEN)을 넣고 pnpm install 을 다시 하세요.');
  process.exit(0);
}

run('pnpm', ['build:packages'], root, '@wiax 패키지 빌드');
fs.mkdirSync(vendor, { recursive: true });
for (const f of fs.readdirSync(vendor)) if (/^wiax-.*\.tgz$/.test(f)) fs.rmSync(path.join(vendor, f));

const overrides = {};
for (const dir of PACKAGES) {
  const pkgDir = path.join(root, 'packages', dir);
  const { name, version } = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  run('pnpm', ['pack', '--pack-destination', vendor], pkgDir, `pack ${name}`);
  const file = `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`;
  if (!fs.existsSync(path.join(vendor, file))) fail(`${file} 이 만들어지지 않았습니다.`);
  overrides[name] = `file:./vendor/${file}`;
}
pj.pnpm = { ...(pj.pnpm ?? {}), overrides: { ...(pj.pnpm?.overrides ?? {}), ...overrides } };
writeJson(pjPath, pj);

console.log(`\n${path.relative(process.cwd(), app) || '.'} 준비 완료: vendor/ 에 ${PACKAGES.length}개 tgz, package.json pnpm.overrides 갱신.`);
console.log('다음: 앱 폴더에서 pnpm install → pnpm dev  (토큰 필요 없음)');
console.log('주의: 개인 시험용이다. GitLab 레지스트리가 생기면 --remove 로 걷어 내고, vendor/·overrides 를 GitLab 에 올리지 않는다.');
console.log('      @wiax 패키지를 고쳤으면 이 명령을 다시 실행하고 앱에서 pnpm install 을 다시 한다.');

function run(cmd, argv, cwd, label) {
  const r = spawnSync(cmd, argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) fail(`${label} 실패\n${(r.stdout ?? '') + (r.stderr ?? '')}`.trim());
  console.log(`✓ ${label}`);
}
function writeJson(p, j) {
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
}
function fail(msg) {
  console.error(msg);
  process.exit(1);
}
