/** Where raw records come from. Sources yield unvalidated records; the core validates them. */
export interface DataSource {
  readonly id: string;
  read(): AsyncIterable<unknown>;
}

export class DataSourceError extends Error {
  override readonly name = 'DataSourceError';
}

export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
