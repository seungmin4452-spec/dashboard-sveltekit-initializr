// 빌드 마지막 단계: 저장소 templates/를 읽어 dist/templates.json으로 묶는다.
// 로더 제외 목록이 적용되고, 묶기 전에 경로·금지 파일 검사를 한다.
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assertSafeFiles, loadTemplates, serializeTemplates } from '../dist/index.js';

const templatesDir = fileURLToPath(new URL('../../../templates/', import.meta.url));
const outFile = fileURLToPath(new URL('../dist/templates.json', import.meta.url));

rmSync(outFile, { force: true });

if (!existsSync(`${templatesDir}base`)) {
  console.warn(`[starter-core] 템플릿이 없어 묶지 않았습니다: ${templatesDir}base`);
  console.warn('[starter-core] 이 빌드로는 generate()의 기본 템플릿을 쓸 수 없습니다.');
  process.exit(0);
}

const set = loadTemplates(templatesDir);
assertSafeFiles(set.base);
for (const [id, f] of Object.entries(set.features)) {
  try {
    assertSafeFiles(f.files);
  } catch (e) {
    throw new Error(`templates/features/${id}: ${e.message}`);
  }
}
writeFileSync(outFile, serializeTemplates(set));
const featureIds = Object.keys(set.features);
console.log(
  `[starter-core] 템플릿을 묶었습니다: base ${set.base.length}개 파일, 기능 조각 ${featureIds.length}개${featureIds.length ? ` (${featureIds.join(', ')})` : ''}`,
);
