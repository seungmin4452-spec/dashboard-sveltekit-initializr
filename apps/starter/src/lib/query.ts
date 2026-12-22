/**
 * 요청 쿼리(공유 링크·API 공통): name, slug, orgDb, features(쉼표 구분).
 * 화면(브라우저)과 서버가 함께 쓴다. 기능 목록 나누기는 CLI와 같은 starter-core 공용 함수, 값 검증도 starter-core가 한다.
 */
import { parseFeatureList } from '@wiax/starter-core/pure';

export { parseFeatureList };

export const QUERY_KEYS = ['name', 'slug', 'orgDb', 'features'] as const;
export type QueryKey = (typeof QUERY_KEYS)[number];

/** 쿼리 값 하나의 최대 길이. 넘으면 검증 전에 400. */
export const MAX_QUERY_VALUE = 200;

export interface QueryIssue {
  path: (string | number)[];
  message: string;
}

export interface StarterQuery {
  name: string;
  slug: string;
  orgDb: string;
  /** null = `features` 쿼리가 없음(기본 기능), [] = 있지만 비었음(기능 없음) */
  features: string[] | null;
}

export interface StarterRequestValues {
  name: string;
  slug: string;
  orgDb: string;
  features: string[];
}

/** 쿼리 값을 읽는다. 값 하나라도 너무 길면(`extraKeys` 포함) 이슈를 돌려준다. */
export function readQuery(
  params: URLSearchParams,
  extraKeys: readonly string[] = [],
): { ok: true; query: StarterQuery } | { ok: false; issues: QueryIssue[] } {
  const issues: QueryIssue[] = [];
  for (const key of [...QUERY_KEYS, ...extraKeys]) {
    for (const value of params.getAll(key)) {
      if (value.length > MAX_QUERY_VALUE) {
        issues.push({ path: [key], message: `${MAX_QUERY_VALUE}자 이하로 입력하세요.` });
        break;
      }
    }
  }
  if (issues.length > 0) return { ok: false, issues };

  const features = params.get('features');
  return {
    ok: true,
    query: {
      name: params.get('name') ?? '',
      slug: params.get('slug') ?? '',
      orgDb: params.get('orgDb') ?? '',
      features: features === null ? null : parseFeatureList(features),
    },
  };
}

/** 쿼리를 요청으로. `features`가 없으면 기본 기능(`defaultFeatures(meta)`, CLI와 같음). */
export function toRequest(query: StarterQuery, defaults: readonly string[]): StarterRequestValues {
  return {
    name: query.name,
    slug: query.slug,
    orgDb: query.orgDb,
    features: query.features ?? [...defaults],
  };
}

/** 요청을 쿼리 문자열로(앞의 `?` 없음). `features`는 비어 있어도 항상 넣는다(링크로 열면 그대로 복원). */
export function toSearch(req: StarterRequestValues): string {
  const params = new URLSearchParams();
  params.set('name', req.name);
  params.set('slug', req.slug);
  params.set('orgDb', req.orgDb);
  params.set('features', req.features.join(','));
  return params.toString();
}
