/**
 * 가상 데이터 (화면 검토·개발용). 실제 데이터는 저장소에 넣지 않는다.
 * 값은 모두 지어낸 것이며, 같은 seed 면 항상 같은 결과가 나온다.
 */
import type { Tables } from '@wiax/dashboard-core';

function random(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2026-01 부터 months 개월의 목표·실적 */
export function generateFixture(seed = 20260101, months = 12): Tables {
  const rnd = random(seed);
  const sample = Array.from({ length: months }, (_, i) => {
    const month = new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 7);
    const target = 1000 + i * 20;
    const actual = Math.round(target * (0.85 + rnd() * 0.25));
    return { month, target, actual };
  });
  return { sample };
}
