/**
 * 쉼표로 구분한 기능 목록 문자열을 배열로 바꾼다(웹 쿼리·CLI `--features` 공통).
 *
 * - `,`로 나누고 각 값의 앞뒤 공백을 지운다.
 * - 빈 값은 버린다.
 * - 중복은 처음 나온 것만 남긴다(순서 유지).
 *
 * 값 자체(알 수 없는 기능·준비 중 기능)는 검사하지 않는다. 검사는 `checkRequest`가 한다.
 */
export function parseFeatureList(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value.split(',')) {
    const id = raw.trim();
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}
