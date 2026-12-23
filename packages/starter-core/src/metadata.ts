import type { StarterMetadata } from './types.ts';
import { STARTER_VERSION } from './version.ts';

/**
 * 기본 메타데이터. 기능 순서가 곧 조각을 더하는 순서이자 README "켜진 기능" 절·.env.example 키의 순서다.
 * 조각은 새 파일만 더하므로(base 덮어쓰기 금지) 순서가 파일 내용을 바꾸지는 않는다.
 * 패키지·조각이 준비되면 해당 기능을 `available: true`로 연다(3단계).
 */
export const defaultMetadata: StarterMetadata = {
  starterVersion: STARTER_VERSION,
  packages: {
    '@wiax/dashboard-core': '^0.2.0',
    '@wiax/dashboard-ui': '^0.2.0',
    '@wiax/dashboard-log': '^0.1.0',
    '@wiax/dashboard-auth': '^0.1.0',
    '@wiax/dashboard-db': '^0.1.0',
    '@wiax/dashboard-grid': '^0.1.0',
    '@wiax/dashboard-batch': '^0.1.0',
  },
  features: [
    {
      id: 'log',
      name: '로그·알림',
      description: '팀 로그 표준을 연결합니다. 날짜별 로그 파일(14일 보관)과 Chat 웹훅 오류 알림(10분 중복 억제)을 넣습니다.',
      default: false,
      available: true,
    },
    {
      id: 'auth',
      name: '로그인',
      description: '회사 Google Workspace 계정 로그인과 Postgres 세션, /login·/logout·/admin(관리자 전용) 화면을 넣습니다. DB가 함께 켜집니다.',
      default: false,
      // 세션·역할 테이블은 db 조각의 Drizzle `auth` 스키마·마이그레이션에 둔다(마이그레이션 경로를 하나로).
      requires: ['db'],
      available: true,
    },
    {
      id: 'db',
      name: 'DB',
      description: 'Postgres 원천 어댑터, Drizzle 스키마(staging·mart·app·auth·audit)와 첫 마이그레이션을 넣습니다.',
      default: false,
      available: true,
    },
    {
      id: 'crud',
      name: '입력 폼',
      description: '저장 예시 폼 1개와 트랜잭션·버전 확인·감사 기록 예시를 넣습니다. 로그인과 DB가 함께 켜집니다.',
      default: false,
      requires: ['auth', 'db'],
      available: true,
    },
    {
      id: 'grid',
      name: '표',
      description: 'TanStack Table로 만든 예시 표 컴포넌트를 넣습니다.',
      default: false,
      available: true,
    },
    {
      id: 'batch-bigquery',
      name: 'BigQuery 배치',
      description: 'BigQuery에서 추출해 검증 후 staging·mart에 적재하는 배치 뼈대를 넣습니다. DB가 함께 켜집니다.',
      default: false,
      // staging·mart·audit 테이블과 DB 연결은 db 조각의 것을 쓴다(새 마이그레이션 없음).
      requires: ['db'],
      available: true,
    },
    {
      id: 'batch-sheets',
      name: 'Google Sheets 배치',
      description: 'Google Sheets에서 추출해 검증 후 staging·mart에 적재하는 배치 뼈대를 넣습니다. DB가 함께 켜집니다.',
      default: false,
      // staging·mart·audit 테이블과 DB 연결은 db 조각의 것을 쓴다(새 마이그레이션 없음).
      requires: ['db'],
      available: true,
    },
  ],
};

/** 기본 선택: `default: true`이면서 `available: true`인 기능만. */
export function defaultFeatures(meta: StarterMetadata): string[] {
  return meta.features.filter((f) => f.default && f.available).map((f) => f.id);
}
