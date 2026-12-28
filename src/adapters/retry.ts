// Retries with full-jitter exponential backoff. Sleep and randomness are injected so tests are exact.

export interface RetryOptions {
  readonly attempts: number;
  readonly baseMs: number;
  readonly maxMs: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  /** Return a delay in ms to retry (e.g. from Retry-After), true for the default backoff, false to stop. */
  readonly shouldRetry: (error: unknown, attempt: number) => boolean | number;
}

export const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Full jitter: a random delay between 0 and min(maxMs, baseMs × 2^(attempt − 1)). */
export function backoffDelay(attempt: number, baseMs: number, maxMs: number, random: () => number): number {
  return Math.floor(random() * Math.min(maxMs, baseMs * 2 ** (attempt - 1)));
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      const decision = attempt < options.attempts ? options.shouldRetry(error, attempt) : false;
      if (decision === false) throw error;
      const delay = decision === true ? backoffDelay(attempt, options.baseMs, options.maxMs, random) : Math.min(decision, options.maxMs);
      await sleep(delay);
    }
  }
}
