/**
 * 배치 로그·알림 (주입식). 로그 기능(@wiax/dashboard-log)에 의존하지 않는다.
 * 앱에 로그 기능이 있으면 그 로거를 감싸 넘겨도 되고, 없으면 기본 콘솔 한 줄을 쓴다.
 */
import { redactSecrets } from './redact.ts';

export type BatchLevel = 'info' | 'warn' | 'error';

/** 로그 한 줄: event 는 batch.start · batch.success · batch.skip · batch.fail 등 */
export type BatchLogger = (level: BatchLevel, event: string, fields: Record<string, unknown>) => void;

/** 알림 한 건 (실패·건너뜀, 선택 시 성공) */
export interface BatchNotice {
  level: BatchLevel;
  job: string;
  status: 'success' | 'skipped' | 'failed';
  /** 사람이 읽는 한 줄 (비밀값을 가린 뒤) */
  text: string;
}

export type BatchNotifier = (notice: BatchNotice) => void | Promise<void>;

/**
 * 기본 로거: stdout/stderr 에 JSON 한 줄. 값은 JSON 문자열로 이스케이프되어 줄 위조가 안 된다.
 * cron·컨테이너 로그 수집기가 그대로 모을 수 있다.
 */
export function consoleLogger(options: { now?: () => Date } = {}): BatchLogger {
  const now = options.now ?? (() => new Date());
  return (level, event, fields) => {
    const line = JSON.stringify({ ts: now().toISOString(), level, event, ...fields });
    if (level === 'info') console.log(line);
    else console.error(line);
  };
}

export interface ChatNotifierOptions {
  /** Google Chat Space 웹훅 주소 (보통 process.env.CHAT_WEBHOOK_URL). 비면 알림을 보내지 않는다 */
  url?: string;
  /** 알림 제목에 붙는 서비스 이름 (예: sales-dashboard) */
  service?: string;
  /** 알림을 보내지 못했을 때 남길 로거 (주소·응답 본문은 넘기지 않는다) */
  log?: BatchLogger;
  /** 시험용 */
  fetch?: typeof fetch;
  /** 요청 제한 시간 ms (기본 5000) */
  timeoutMillis?: number;
}

/**
 * Google Chat 문법 무력화: Chat 은 `<users/all>`(전체 멘션)·`<https://…|문구>`(링크)를 해석한다.
 * `&`·`<`·`>` 를 HTML 개체로 바꿔 글자 그대로 보이게 한다.
 */
export function chatSafe(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Google Chat 웹훅 알림. 주소는 로그·오류에 나오지 않는다(실패하면 HTTP 상태나 오류 이름만 남긴다).
 * 주소가 없으면 아무것도 하지 않는 알림을 돌려준다.
 */
export function chatNotifier(options: ChatNotifierOptions): BatchNotifier {
  const url = (options.url ?? '').trim();
  if (!url) return () => {};
  const doFetch = options.fetch ?? fetch;
  const log = options.log ?? consoleLogger();
  const prefix = options.service ? `[${options.service}] ` : '';
  return async (notice) => {
    try {
      const response = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ text: chatSafe(redactSecrets(`${prefix}${notice.text}`, [url])) }),
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMillis ?? 5000),
      });
      if (!response.ok) log('warn', 'batch.notify', { job: notice.job, result: 'http', status: response.status });
      await response.body?.cancel().catch(() => {});
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      log('warn', 'batch.notify', { job: notice.job, result: name === 'TimeoutError' ? 'timeout' : 'network', error: name });
    }
  };
}
