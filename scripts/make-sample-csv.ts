// Regenerates the CSV copies of the JSON samples, so `rdi score deals.sample.csv` works and the
// tests can prove CSV and JSON input give identical results. Run: npm run samples
import { readFileSync, writeFileSync } from 'node:fs';
import { toCsv } from '../src/core/csv.js';

const dir = new URL('../examples/sample-data/', import.meta.url);

for (const name of ['deals', 'buyers']) {
  const records = JSON.parse(readFileSync(new URL(`${name}.sample.json`, dir), 'utf8')) as Record<string, unknown>[];
  const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
  const rows = records.map((r) => columns.map((c) => (Array.isArray(r[c]) ? (r[c] as unknown[]).join(';') : r[c])));
  writeFileSync(new URL(`${name}.sample.csv`, dir), toCsv([columns, ...rows]));
  console.log(`wrote examples/sample-data/${name}.sample.csv (${records.length} rows)`);
}
