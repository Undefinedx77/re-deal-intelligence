export interface WriteResult {
  readonly inserted: number;
  readonly updated: number;
  readonly total: number;
}

/**
 * Where results go. Writes are idempotent: rows are keyed by `idOf`, so writing the same row
 * twice updates it in place instead of adding a duplicate.
 */
export interface Sink<T> {
  readonly id: string;
  write(rows: readonly T[]): Promise<WriteResult>;
}
