/**
 * 화면 상태와 사용자 동작. 계산은 model.ts, 표시는 components/*.svelte 가 맡는다.
 * 화면 이동(스크롤)은 DOM 이 필요하므로 +page.svelte 가 navTo 를 넣어 준다.
 */
import { getDatasets } from '@wiax/dashboard-core/client';
import { datePlus } from '@wiax/dashboard-ui/format';
import type { Snapshot } from './contracts';
import { LATER_TABLES } from './tables';
import { activityRows, buildModel, dRows, D_LABELS, type ActivityRow, type Customer, type Model, type WeeklyRow } from './model';

export type Topic = 'criteria' | 'basis' | 'rules' | 'actRules' | 'compare' | 'newAccounts';

export type ModalState =
  | { kind: 'customers'; title: string; rows: Customer[] }
  | { kind: 'detail'; title: string; id: number }
  | { kind: 'reps'; title: string; rows: ActivityRow[] }
  | { kind: 'repDetail'; title: string; rep: ActivityRow }
  | { kind: 'weekly'; title: string; rows: WeeklyRow[] }
  | { kind: 'chart'; title: string; points: [string, number][] }
  | { kind: 'text'; title: string; topic: Topic };

const TOPIC_TITLES: Record<Topic, string> = {
  criteria: '마감 등급 기준',
  basis: '매출 집계 기준',
  rules: '채권 경보 기준',
  actRules: '활동 관리 기준',
  compare: '전월·당월 비교',
  newAccounts: '신규 영입',
};

type Screens = typeof import('./components/menus');

export class Dash {
  /** 처음에는 첫 화면 데이터만 담고, ready() 가 끝나면 전체 데이터로 바뀐다 */
  m = $state.raw<Model>()!;
  readonly origin: string;
  /** 메뉴·팝업 화면 (ready() 가 불러온다). 없으면 아직 준비 중 */
  screens = $state.raw<Screens>();
  loadError = $state('');
  #pending?: Promise<void>;

  /** −1 D등급 현황, 0 이익, 1 채권, 2 매출, 3 활동 */
  focused = $state(-1);
  /** 메뉴 안의 단계: 0 중점 현황, 1 현황, 2 목록 */
  stage = $state(0);
  /** 주간 보기 */
  sw = $state(false);

  /* 이익·채권 목록 */
  filters = $state([-1, -1]);
  sort = $state('op');
  dir = $state(1);
  gradeFilter = $state(-1);
  query = $state('');
  warningFilter = $state(0);
  cg = $state('');
  ag = $state('');
  dq = $state('');

  /* 매출·활동 */
  level = $state(0);
  scope = $state(['', '', '']);
  sCase = $state(0);
  sQuery = $state('');
  aStep = $state(-1);
  aQ = $state('');

  modal = $state<ModalState | null>(null);
  modalOpen = $state(false);

  activity = $derived.by(() => activityRows(this.m, this.sw));

  period = $derived.by(() => {
    const { month, latest } = this.m;
    if (this.focused < 2 || !this.sw) return this.focused === 3 ? `${month} 종료 주차 합계` : `${month} 월 마감`;
    return `${latest} ~ ${datePlus(latest, 6).slice(5)}`;
  });

  /** +page.svelte 가 넣어 주는 화면 이동 함수 */
  navTo: (k: number, n: number) => void = () => {};

  constructor(snapshot: Snapshot, origin: string) {
    this.m = buildModel(snapshot);
    this.origin = origin;
  }

  /** 나머지 데이터셋과 메뉴 화면을 한 번만 불러온다. 메뉴·팝업을 열거나 포인터가 올라오면 시작한다 */
  ready = () =>
    (this.#pending ??= (async () => {
      try {
        const [sets, screens] = await Promise.all([getDatasets(fetch, LATER_TABLES), import('./components/menus')]);
        const rest = Object.fromEntries(LATER_TABLES.map((id) => [id, sets[id].rows]));
        this.m = buildModel({ ...this.m.raw, ...rest } as Snapshot);
        this.screens = screens;
        this.loadError = '';
      } catch (cause) {
        this.#pending = undefined;
        this.loadError = cause instanceof Error ? cause.message : '데이터를 불러오지 못했습니다.';
      }
    })());

  /** 메뉴 전환 (필터 초기화). 이미 그 메뉴면 아무것도 하지 않는다 */
  ensure = (k: number) => {
    if (this.focused === k) return;
    this.focused = k;
    this.stage = 0;
    this.resetFilters();
  };

  resetFilters = () => {
    this.filters = [-1, -1];
    this.sort = this.focused === 1 ? 'od' : 'op';
    this.dir = this.focused === 1 ? -1 : 1;
    this.level = 0;
    this.scope = ['', '', ''];
    this.sCase = 0;
    this.query = this.dq = this.cg = this.ag = this.sQuery = this.aQ = '';
    this.gradeFilter = -1;
    this.aStep = -1;
    this.warningFilter = 0;
  };

  homeD = () => {
    this.focused = -1;
  };

  periodSet = (weekly: boolean) => {
    if (this.sw !== weekly && this.focused === 2) this.scope = ['', '', ''];
    this.sw = weekly;
  };

  show = (modal: ModalState) => {
    void this.ready();
    this.modal = modal;
    this.modalOpen = true;
  };
  text = (topic: Topic) => this.show({ kind: 'text', title: TOPIC_TITLES[topic], topic });
  customers = (title: string, rows: Customer[]) => this.show({ kind: 'customers', title: `${title} · ${rows.length.toLocaleString()}개소`, rows });
  detail = (id: number) => this.show({ kind: 'detail', title: `${this.m.cust[id].name} · ${this.m.cust[id].code}`, id });
  reps = (title: string, rows: ActivityRow[]) => this.show({ kind: 'reps', title: `${title} · ${this.period}`, rows });
  repDetail = (rep: ActivityRow) => this.show({ kind: 'repDetail', title: `${rep.name} · 주차별 실적`, rep });
  weekly = (title: string, rows: WeeklyRow[]) => this.show({ kind: 'weekly', title, rows });
  chart = (title: string, points: [string, number][]) => this.show({ kind: 'chart', title, points });

  dOpen = (k: number, b = -1) => {
    const label = k < 0 ? ['D등급', '복수 항목 D', '세 항목 D'][-k - 1] : `${D_LABELS[k]} D등급`;
    this.customers(label + (b < 0 ? '' : ` · ${this.m.bu[b]}`), dRows(this.m, k, b));
  };

  plans = () => {
    const ids = new Set(this.m.raw.det_plan.filter((r) => r.a.includes('이익')).map((r) => r.code));
    this.customers('이익 개선계획', this.m.cust.filter((r) => ids.has(r.code)));
  };

  /** 이익 목록으로 이동. g: 0~3 D~A, 4 기타(미평가), −1 전체 */
  clients = (g = -1) => {
    this.modalOpen = false;
    this.ensure(0);
    this.resetFilters();
    this.gradeFilter = g;
    this.navTo(0, 2);
  };

  panelList = (key: 'bu' | 'spg', name: string) =>
    this.customers(`${name || '전체'} · 당월`, this.m.cust.filter((r) => !name || r[key] === name));

  choose = (k: number, i: number) => {
    this.filters[k] = this.filters[k] === i ? -1 : i;
  };

  order = (key: string) => {
    this.dir = this.sort === key ? -this.dir : 1;
    this.sort = key;
  };

  /** 채권 목록으로 이동. index: RISK 인덱스, b: BU 인덱스 */
  drill = (index = 0, b = -1) => {
    this.ensure(1);
    this.resetFilters();
    this.filters[0] = b;
    this.warningFilter = index;
    this.navTo(1, 2);
  };

  setScope = (i: number, value: string) => {
    this.scope = this.scope.map((s, j) => (j < i ? s : j === i ? value : ''));
  };

  /** 활동 목록으로 이동. i: −1 전체, 0 목표 방문, 1 목표 미방문 … */
  aList = (i: number) => {
    this.ensure(3);
    this.aStep = i;
    this.navTo(3, 2);
  };
}
