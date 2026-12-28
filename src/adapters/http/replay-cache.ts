// Rejects a signed request seen before inside the signature window (Phase 3 finding F-05).
// In-memory and per process: a restart clears it, and several instances do not share it.
// For a multi-instance deployment, move this to a shared store with a TTL (e.g. Redis SET NX EX).

export class ReplayCache {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly windowSeconds: number,
    private readonly maxEntries = 100_000,
  ) {}

  /** Record a signature. Returns false if it was already seen and has not expired. */
  checkAndRemember(signature: string, nowSeconds: number): boolean {
    this.prune(nowSeconds);
    if (this.seen.has(signature)) return false;
    this.seen.set(signature, nowSeconds + this.windowSeconds * 2);
    if (this.seen.size > this.maxEntries) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return true;
  }

  get size(): number {
    return this.seen.size;
  }

  private prune(nowSeconds: number): void {
    for (const [signature, expires] of this.seen) {
      if (expires > nowSeconds) break; // insertion order = expiry order
      this.seen.delete(signature);
    }
  }
}
