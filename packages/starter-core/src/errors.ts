export interface StarterIssue {
  /** 문제가 난 입력 위치 (예: ['slug'], ['features', 0]) */
  path: (string | number)[];
  message: string;
}

/** 요청·메타데이터 검증 실패. 웹은 400 `{ error, issues }`로 돌려준다. */
export class StarterValidationError extends Error {
  readonly issues: StarterIssue[];

  constructor(message: string, issues: StarterIssue[]) {
    const lines = issues.map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message));
    super(lines.length > 0 ? `${message}\n- ${lines.join('\n- ')}` : message);
    this.name = 'StarterValidationError';
    this.issues = issues;
  }
}

export type StarterGenerateErrorCode =
  | 'dependency-conflict'
  | 'forbidden-file'
  | 'invalid-path'
  | 'missing-template'
  | 'invalid-template';

/** 템플릿 합치기·금지 검사 실패. 요청 잘못이 아니라 템플릿·메타데이터 문제다. */
export class StarterGenerateError extends Error {
  readonly code: StarterGenerateErrorCode;
  /** 서버 경로가 없는 요약. 웹 응답·사용자 화면에는 이것만 쓴다. */
  readonly summary: string;
  /** 상세(파일 경로, 서버 절대 경로가 들어갈 수 있음). 서버 로그·CLI용. */
  readonly details: string[];

  constructor(code: StarterGenerateErrorCode, summary: string, details: string[] = []) {
    super(details.length > 0 ? `${summary}\n- ${details.join('\n- ')}` : summary);
    this.name = 'StarterGenerateError';
    this.code = code;
    this.summary = summary;
    this.details = details;
  }
}
