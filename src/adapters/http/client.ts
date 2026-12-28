// Signed HTTP client for the intake server. Each attempt is re-signed with a fresh timestamp, so a
// retry is a new request to the replay cache, not a replay. Retries 429, 5xx and network errors only.

import { signPayload } from '../../core/signing.js';
import { withRetry, type RetryOptions } from '../retry.js';

export class SendError extends Error {
  override readonly name = 'SendError';
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export interface SendOptions {
  readonly url: string;
  readonly secret: string;
  readonly fetch?: typeof fetch;
  /** Current time in ms. */
  readonly now?: () => number;
  readonly retry?: Partial<Pick<RetryOptions, 'attempts' | 'baseMs' | 'maxMs' | 'sleep' | 'random'>>;
  readonly timeoutMs?: number;
}

export interface SendResult {
  readonly status: number;
  readonly body: unknown;
  readonly attempts: number;
}

const RETRYABLE = (status: number) => status === 429 || status >= 500;

export async function sendSignedDeal(payload: unknown, options: SendOptions): Promise<SendResult> {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const rawBody = JSON.stringify(payload);
  let attempts = 0;

  return withRetry(
    async () => {
      attempts += 1;
      const headers = signPayload(options.secret, rawBody, Math.floor(now() / 1000));
      let response: Response;
      try {
        response = await doFetch(options.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: rawBody,
          signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        });
      } catch {
        throw new SendError('network error');
      }
      const text = await response.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        // non-JSON body: keep the text
      }
      if (response.ok) return { status: response.status, body, attempts };
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new SendError(`server answered ${response.status}`, response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
    },
    {
      attempts: options.retry?.attempts ?? 4,
      baseMs: options.retry?.baseMs ?? 250,
      maxMs: options.retry?.maxMs ?? 8_000,
      ...(options.retry?.sleep ? { sleep: options.retry.sleep } : {}),
      ...(options.retry?.random ? { random: options.retry.random } : {}),
      shouldRetry: (error) => {
        if (!(error instanceof SendError)) return false;
        if (error.status === undefined) return true;
        if (!RETRYABLE(error.status)) return false;
        return error.retryAfterSeconds !== undefined ? error.retryAfterSeconds * 1000 : true;
      },
    },
  );
}
