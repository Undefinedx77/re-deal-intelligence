import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileSource, readAll } from '../../src/adapters/datasource/files.js';
import { DataSourceError } from '../../src/adapters/datasource/types.js';
import { csvFileSink, jsonFileSink } from '../../src/adapters/sink/files.js';
import { analyzeDeal, DEAL_ROW_COLUMNS, toDealRow, type DealRow } from '../../src/core/pipeline.js';
import { parseCsvRecords } from '../../src/core/csv.js';
import { SAMPLES } from '../helpers.js';

const sample = (name: string) => new URL(name, SAMPLES).pathname;
let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rdi-files-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('data sources', () => {
  it('CSV and JSON samples give identical analysis', async () => {
    const [jsonDeals, csvDeals, jsonBuyers, csvBuyers] = await Promise.all(
      ['deals.sample.json', 'deals.sample.csv', 'buyers.sample.json', 'buyers.sample.csv'].map((n) => readAll(fileSource(sample(n)))),
    );
    const rows = (deals: unknown[] = [], buyers: unknown[] = []) =>
      deals.map((d) => {
        const r = analyzeDeal(d, buyers, { top: 3 });
        return r.ok ? toDealRow(r.value) : r.errors;
      });
    expect(csvDeals).toHaveLength(12);
    expect(rows(csvDeals, csvBuyers)).toEqual(rows(jsonDeals, jsonBuyers));
  });

  it('rejects unknown file types, missing files, bad JSON and directories', async () => {
    expect(() => fileSource('deals.xlsx')).toThrow(DataSourceError);
    await expect(readAll(fileSource(join(dir, 'missing.json')))).rejects.toThrow(/cannot read/);
    writeFileSync(join(dir, 'bad.json'), '{nope');
    await expect(readAll(fileSource(join(dir, 'bad.json')))).rejects.toThrow(/not valid JSON/);
    await expect(readAll(fileSource(dir + '.json'))).rejects.toThrow(DataSourceError);
  });

  it('accepts a single JSON object as one record', async () => {
    writeFileSync(join(dir, 'one.json'), '{"address":"x"}');
    expect(await readAll(fileSource(join(dir, 'one.json')))).toEqual([{ address: 'x' }]);
  });
});

describe('sinks are idempotent', () => {
  const row = (id: string, score: number) => ({ id, score }) as unknown as DealRow;

  it('JSON sink upserts by id and keeps order', async () => {
    const sink = jsonFileSink<{ id: string; score: number }>(join(dir, 'out', 'deals.json'), (r) => r.id);
    expect(await sink.write([{ id: 'a', score: 1 }, { id: 'b', score: 2 }])).toEqual({ inserted: 2, updated: 0, total: 2 });
    expect(await sink.write([{ id: 'b', score: 9 }, { id: 'c', score: 3 }])).toEqual({ inserted: 1, updated: 1, total: 3 });
    expect(JSON.parse(readFileSync(join(dir, 'out', 'deals.json'), 'utf8'))).toEqual([{ id: 'a', score: 1 }, { id: 'b', score: 9 }, { id: 'c', score: 3 }]);
  });

  it('concurrent writes to one sink lose no rows (the intake server writes per request)', async () => {
    const json = jsonFileSink<{ id: string }>(join(dir, 'c.json'), (r) => r.id);
    const csv = csvFileSink<DealRow>(join(dir, 'c.csv'), DEAL_ROW_COLUMNS, 'id');
    const ids = Array.from({ length: 25 }, (_, i) => `id-${i}`);
    await Promise.all(ids.map((id) => json.write([{ id }])));
    await Promise.all(ids.map((id) => csv.write([row(id, 1)])));
    expect(JSON.parse(readFileSync(join(dir, 'c.json'), 'utf8'))).toHaveLength(25);
    expect(parseCsvRecords(readFileSync(join(dir, 'c.csv'), 'utf8'))).toHaveLength(25);
  });

  it('a failed write does not block the writes queued after it', async () => {
    const idOf = (r: { id: string }) => {
      if (r.id === 'bad') throw new Error('no id');
      return r.id;
    };
    const sink = jsonFileSink<{ id: string }>(join(dir, 'q.json'), idOf);
    const [first, second] = [sink.write([{ id: 'bad' }]), sink.write([{ id: 'b' }])];
    await expect(first).rejects.toThrow('no id');
    expect(await second).toEqual({ inserted: 1, updated: 0, total: 1 });
  });

  it('CSV sink upserts by id, and rewriting the same rows changes nothing', async () => {
    const path = join(dir, 'deals.csv');
    const sink = csvFileSink<DealRow>(path, DEAL_ROW_COLUMNS, 'id');
    const rows = [row('a', 1), { ...row('b', 2), address: '=HYPERLINK("x")' } as DealRow];
    await sink.write(rows);
    const first = readFileSync(path, 'utf8');
    expect(await sink.write(rows)).toEqual({ inserted: 0, updated: 2, total: 2 });
    expect(readFileSync(path, 'utf8')).toBe(first);
    expect(parseCsvRecords(first)[1]?.['address']).toBe(`'=HYPERLINK("x")`);
  });
});
