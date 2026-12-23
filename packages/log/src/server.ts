/**
 * @wiax/dashboard-log/server (서버 전용: node:fs 를 쓴다. 브라우저 코드는 /client 만 가져온다)
 *
 *   import { createLogger, createHandle, createHandleError, createClientErrorEndpoint } from '@wiax/dashboard-log/server';
 *   export const logger = createLogger({ service: 'feed-dashboard' });
 *   logger.error('data', '원본 없음', { dataset: 'sample' });
 */
export { escapeMessage, formatValue, kv, quote, redact, stamp, truncate } from './format.ts';
export type { Category, Fields, Level } from './format.ts';
export { chatSafe, createLogger, errorFields, maskDbValues } from './logger.ts';
export type { LogOptions, Logger, LoggerOptions } from './logger.ts';
export {
  createClientErrorEndpoint,
  createHandle,
  createHandleError,
  identifyFromLocals,
  pickClientFields,
} from './sveltekit.ts';
export type { ClientErrorEndpointOptions, HookOptions, Identify } from './sveltekit.ts';
