import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseCsvRecords, toCsv } from '../../core/csv.js';
import type { Sink, WriteResult } from './types.js';

async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Write to a temp file, then rename over the target, so a crash never leaves half a file. */
async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, path);
}

/**
 * Run one write at a time per sink. Each write reads the file, merges and replaces it, so two
 * overlapping writes in the same process would collide on the temp file or lose an update.
 * This does not protect against two separate processes writing the same file.
 */
function serialized<T>(write: (rows: readonly T[]) => Promise<WriteResult>): (rows: readonly T[]) => Promise<WriteResult> {
  let tail: Promise<unknown> = Promise.resolve();
  return (rows) => {
    const run = tail.then(() => write(rows));
    tail = run.catch(() => undefined);
    return run;
  };
}

function upsert<T>(existing: Map<string, T>, rows: readonly T[], idOf: (row: T) => string): WriteResult {
  let inserted = 0;
  let updated = 0;
  for (const row of rows) {
    const id = idOf(row);
    if (existing.has(id)) updated += 1;
    else inserted += 1;
    existing.set(id, row);
  }
  return { inserted, updated, total: existing.size };
}

/** JSON array file, upserted by id. Existing rows keep their position; new rows are appended. */
export function jsonFileSink<T>(path: string, idOf: (row: T) => string): Sink<T> {
  return {
    id: `json:${path}`,
    write: serialized<T>(async (rows) => {
      const text = await readIfExists(path);
      const current = text ? (JSON.parse(text) as T[]) : [];
      const map = new Map(current.map((row) => [idOf(row), row] as const));
      const result = upsert(map, rows, idOf);
      await atomicWrite(path, `${JSON.stringify([...map.values()], null, 2)}\n`);
      return result;
    }),
  };
}

/** CSV file with a fixed column list, upserted by the `id` column. */
export function csvFileSink<T extends object>(path: string, columns: readonly (keyof T & string)[], idColumn: keyof T & string): Sink<T> {
  const idOf = (row: Record<string, unknown>) => String(row[idColumn]);
  return {
    id: `csv:${path}`,
    write: serialized<T>(async (rows) => {
      const text = await readIfExists(path);
      const map = new Map<string, Record<string, unknown>>();
      for (const record of text ? parseCsvRecords(text) : []) {
        map.set(idOf(record), unescapeRecord(record));
      }
      const result = upsert(map, rows as readonly Record<string, unknown>[], idOf);
      const body = [...map.values()].map((row) => columns.map((c) => row[c]));
      await atomicWrite(path, toCsv([columns, ...body]));
      return result;
    }),
  };
}

// Cells read back from our own CSV carry the formula-escape apostrophe; strip it so it isn't doubled.
function unescapeRecord(record: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v]));
}
