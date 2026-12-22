/**
 * 데이터셋 이름 목록. 화면(브라우저) 코드가 쓰므로 Zod 를 가져오는 contracts.ts 에 두지 않는다.
 * (contracts.ts 를 값으로 import 하면 Zod 약 50KB 가 첫 화면 JS 에 들어간다)
 * 계약 스키마 키와 같은지는 contracts.ts 의 타입 검사와 model.test.ts 가 확인한다.
 */
import type { Snapshot } from './contracts';

export const TABLES = ['meta', 'cust', 'cust_prev', 'mgr', 'newacc', 'det_status', 'det_plan', 'hist'] as const;
export type TableName = (typeof TABLES)[number];

/** 첫 화면(D등급 현황)이 쓰는 데이터셋. 서버가 페이지와 함께 보낸다 */
export const FIRST_TABLES = ['meta', 'cust'] as const satisfies readonly TableName[];

/** 메뉴·팝업을 열 때 받는 데이터셋 (Dash.ready) */
export const LATER_TABLES: TableName[] = TABLES.filter((id) => !(FIRST_TABLES as readonly string[]).includes(id));

/** 모든 테이블이 빈 스냅샷 (일부만 받은 상태의 시작점) */
export const emptySnapshot = (): Snapshot => Object.fromEntries(TABLES.map((id) => [id, []])) as unknown as Snapshot;
