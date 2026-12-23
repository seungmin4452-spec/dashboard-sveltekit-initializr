import { createHash } from 'node:crypto';

/** advisory lock 첫 번째 키: 'WIAX' (다른 프로그램의 잠금과 겹치지 않게 이름 공간으로 쓴다) */
export const LOCK_NAMESPACE = 0x57494158;

/**
 * 잠금 이름 → pg_try_advisory_lock(int4, int4) 의 두 키.
 * 두 번째 키는 이름의 sha256 앞 4바이트(부호 있는 32비트).
 */
export function lockKeys(name: string): [number, number] {
  const digest = createHash('sha256').update(name, 'utf8').digest();
  return [LOCK_NAMESPACE, digest.readInt32BE(0)];
}
