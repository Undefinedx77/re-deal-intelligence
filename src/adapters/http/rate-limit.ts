// In-memory token bucket per client key. One process only: several instances behind a load
// balancer each keep their own buckets (docs/DECISIONS.md, ADR-007).

export interface RateLimitOptions {
  readonly perMinute: number;
  readonly burst: number;
  /** Current time in ms. */
  readonly now: () => number;
  readonly maxKeys?: number;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; updated: number }>();
  private readonly ratePerMs: number;
  private readonly maxKeys: number;

  constructor(private readonly options: RateLimitOptions) {
    this.ratePerMs = options.perMinute / 60_000;
    this.maxKeys = options.maxKeys ?? 10_000;
  }

  take(key: string): RateDecision {
    const now = this.options.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.options.burst, updated: now };
    bucket.tokens = Math.min(this.options.burst, bucket.tokens + (now - bucket.updated) * this.ratePerMs);
    bucket.updated = now;
    this.buckets.delete(key);
    this.buckets.set(key, bucket); // re-insert: Map order doubles as least-recently-used order
    if (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest !== undefined) this.buckets.delete(oldest);
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true };
    }
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / this.ratePerMs / 1000)) };
  }
}
