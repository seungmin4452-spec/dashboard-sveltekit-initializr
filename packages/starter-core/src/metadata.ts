import type { StarterMetadata } from './types.ts';
import { STARTER_VERSION } from './version.ts';

/**
 * 기본 메타데이터. 기능 순서가 곧 조각을 덮어쓰는 순서다.
 * 패키지·조각이 준비되면 해당 기능을 `available: true`로 연다(3단계).
 */
export const defaultMetadata: StarterMetadata = {
  starterVersion: STARTER_VERSION,
  packages: {
    '@wiax/dashboard-core': '^0.2.0',
    '@wiax/dashboard-ui': '^0.2.0',
  },
  features: [
    {
      id: 'log',
      name: '로그·알림',
      description: '팀 로그 표준을 연결합니다. 날짜별 로그 파일(14일 보관)과 Chat 웹훅 오류 알림(10분 중복 억제)을 넣습니다.',
      default: false,
      available: false,
    },
    {
      id: 'auth',
      name: '로그인',
      description: '회사 Google Workspace 계정 로그인과 Postgres 세션, /login·/logout·/admin(관리자 전용) 화면을 넣습니다.',
      default: false,
      available: false,
    },
    {
      id: 'db',
      name: 'DB',
      description: 'Postgres 원천 어댑터, Drizzle 스키마(staging·mart·app·auth·audit)와 첫 마이그레이션을 넣습니다.',
      default: false,
      available: false,
    },
    {
      id: 'crud',
      name: '입력 폼',
      description: '저장 예시 폼 1개와 트랜잭션·버전 확인·감사 기록 예시를 넣습니다. 로그인과 DB가 함께 켜집니다.',
      default: false,
      requires: ['auth', 'db'],
      available: false,
    },
    {
      id: 'grid',
      name: '표',
      description: 'TanStack Table로 만든 예시 표 컴포넌트를 넣습니다.',
      default: false,
      available: false,
    },
    {
      id: 'batch-bigquery',
      name: 'BigQuery 배치',
      description: 'BigQuery에서 추출해 검증 후 staging·mart에 적재하는 배치 뼈대를 넣습니다.',
      default: false,
      available: false,
    },
    {
      id: 'batch-sheets',
      name: 'Google Sheets 배치',
      description: 'Google Sheets에서 추출해 검증 후 staging·mart에 적재하는 배치 뼈대를 넣습니다.',
      default: false,
      available: false,
    },
  ],
};

/** 기본 선택: `default: true`이면서 `available: true`인 기능만. */
export function defaultFeatures(meta: StarterMetadata): string[] {
  return meta.features.filter((f) => f.default && f.available).map((f) => f.id);
}
