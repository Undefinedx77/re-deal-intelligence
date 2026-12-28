import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseCsvRecords } from '../../core/csv.js';
import { DataSourceError, MAX_INPUT_BYTES, type DataSource } from './types.js';

async function readLimited(path: string): Promise<string> {
  const info = await stat(path).catch(() => {
    throw new DataSourceError(`cannot read ${path}`);
  });
  if (!info.isFile()) throw new DataSourceError(`${path} is not a file`);
  if (info.size > MAX_INPUT_BYTES) throw new DataSourceError(`${path} is larger than ${MAX_INPUT_BYTES} bytes`);
  return readFile(path, 'utf8');
}

/** A JSON file holding an array of records (or one record). */
export function jsonFileSource(path: string): DataSource {
  return {
    id: `json:${path}`,
    async *read() {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readLimited(path));
      } catch (error) {
        if (error instanceof DataSourceError) throw error;
        throw new DataSourceError(`${path} is not valid JSON`);
      }
      yield* Array.isArray(parsed) ? parsed : [parsed];
    },
  };
}

/** A CSV file with a header row. Column names are the record keys; every value is a string. */
export function csvFileSource(path: string): DataSource {
  return {
    id: `csv:${path}`,
    async *read() {
      yield* parseCsvRecords(await readLimited(path));
    },
  };
}

/** Pick the adapter from the file extension. */
export function fileSource(path: string): DataSource {
  const ext = extname(path).toLowerCase();
  if (ext === '.json') return jsonFileSource(path);
  if (ext === '.csv') return csvFileSource(path);
  throw new DataSourceError(`unsupported file type "${ext || '(none)'}": use .json or .csv`);
}

export async function readAll(source: DataSource): Promise<unknown[]> {
  const out: unknown[] = [];
  for await (const record of source.read()) out.push(record);
  return out;
}
