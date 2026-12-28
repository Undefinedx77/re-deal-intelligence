#!/usr/bin/env node
// rdi: score, offer, match, demo, serve, send. `main` takes its IO as arguments so tests can run it in-process.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { ConfigError, loadClientConfig, loadServerConfig } from '../config/load.js';
import { toCsv } from '../core/csv.js';
import type { MarketMedians } from '../core/deal.js';
import { renderOfferLetter } from '../core/offer-letter.js';
import { analyzeDeal, DEAL_ROW_COLUMNS, rankDeals, toDealRow, type AnalyzedDeal, type DealRow } from '../core/pipeline.js';
import { DataSourceError } from '../adapters/datasource/types.js';
import { fileSource, readAll } from '../adapters/datasource/files.js';
import { createLogger } from '../adapters/log.js';
import { csvFileSink, jsonFileSink } from '../adapters/sink/files.js';
import { createIntakeServer } from '../adapters/http/server.js';
import { SendError, sendSignedDeal } from '../adapters/http/client.js';
import { matchDetail, offerDetail, rankedTable, scoreTable } from './render.js';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
}

// From src/cli (tsx) the samples are two levels up; from dist/src/cli (built) they are three.
const SAMPLE_DIR =
  ['../../examples/sample-data/', '../../../examples/sample-data/']
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
    .find((dir) => existsSync(join(dir, 'deals.sample.json'))) ?? fileURLToPath(new URL('../../examples/sample-data/', import.meta.url));

const HELP = `rdi: real estate deal intelligence

Usage:
  rdi score <deals.json|csv> [--medians <file>] [--format table|json|csv]
  rdi offer <deals.json|csv> [--row N] [--letter] [--from NAME] [--company NAME] [--phone PHONE] [--seller NAME]
  rdi match <deals.json|csv> <buyers.json|csv> [--row N] [--top N]
  rdi demo [--out DIR]
  rdi serve [--buyers <file>] [--medians <file>] [--out DIR]
  rdi send <deals.json|csv> --url URL [--row N]

Rows are numbered from 1. All data in examples/ is synthetic.
`;

class UsageError extends Error {
  override readonly name = 'UsageError';
}

const MediansFileSchema = z.object({ medians: z.record(z.string().regex(/^\d{5}$/), z.number().positive()) });

async function loadMedians(path: string | undefined): Promise<MarketMedians | undefined> {
  if (!path) return undefined;
  const parsed = MediansFileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
  if (!parsed.success) throw new UsageError(`${path}: expected { "medians": { "<5-digit zip>": <positive number> } }`);
  return parsed.data.medians;
}

function rowNumber(value: string | undefined, count: number): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > count) throw new UsageError(`--row must be between 1 and ${count}`);
  return n - 1;
}

/** One entry per file row, in file order; `undefined` where the row was invalid (and reported). */
async function analyzeRows(
  io: CliIO,
  path: string,
  buyers: readonly unknown[],
  opts: { medians?: MarketMedians | undefined; top?: number },
): Promise<(AnalyzedDeal | undefined)[]> {
  const records = await readAll(fileSource(resolve(io.cwd, path)));
  return records.map((raw, i) => {
    const r = analyzeDeal(raw, buyers, { ...(opts.medians ? { medians: opts.medians } : {}), ...(opts.top ? { top: opts.top } : {}) });
    if (r.ok) return r.value;
    io.stderr(`row ${i + 1} skipped: ${r.errors.join('; ')}\n`);
    return undefined;
  });
}

const valid = (rows: readonly (AnalyzedDeal | undefined)[]): AnalyzedDeal[] => rows.filter((d): d is AnalyzedDeal => d !== undefined);

async function analyzeFile(io: CliIO, path: string, buyers: readonly unknown[], opts: { medians?: MarketMedians | undefined; top?: number }): Promise<AnalyzedDeal[]> {
  return valid(await analyzeRows(io, path, buyers, opts));
}

/** --row N means the Nth row of the file, the same numbering as the "row N skipped" messages. */
function pickRow(rows: readonly (AnalyzedDeal | undefined)[], value: string | undefined): AnalyzedDeal[] {
  if (value === undefined) return valid(rows);
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > rows.length) throw new UsageError(`--row must be between 1 and ${rows.length}`);
  const picked = rows[n - 1];
  if (!picked) throw new UsageError(`row ${n} is invalid and was skipped`);
  return [picked];
}

function need(positionals: readonly string[], index: number, what: string): string {
  const value = positionals[index];
  if (!value) throw new UsageError(`missing ${what}\n\n${HELP}`);
  return value;
}

async function writeOutputs(io: CliIO, dir: string, rows: readonly DealRow[]): Promise<string> {
  const json = await jsonFileSink<DealRow>(join(dir, 'deals.json'), (r) => r.id).write(rows);
  await csvFileSink<DealRow>(join(dir, 'deals.csv'), DEAL_ROW_COLUMNS, 'id').write(rows);
  const shown = relative(io.cwd, dir) || '.'; // relative, so no home-folder path appears in output
  return `wrote ${rows.length} rows to ${join(shown, 'deals.json')} and ${join(shown, 'deals.csv')} (${json.inserted} new, ${json.updated} updated)`;
}

export async function main(argv: readonly string[], io: CliIO): Promise<number> {
  const [command, ...rest] = argv;
  try {
    const { values, positionals } = parseArgs({
      args: [...rest],
      allowPositionals: true,
      strict: true,
      options: {
        medians: { type: 'string' },
        format: { type: 'string', default: 'table' },
        row: { type: 'string' },
        top: { type: 'string' },
        letter: { type: 'boolean', default: false },
        from: { type: 'string' },
        company: { type: 'string' },
        phone: { type: 'string' },
        seller: { type: 'string' },
        out: { type: 'string' },
        buyers: { type: 'string' },
        url: { type: 'string' },
      },
    });
    const medians = await loadMedians(values.medians);

    switch (command) {
      case 'score': {
        const deals = rankDeals(await analyzeFile(io, need(positionals, 0, 'deals file'), [], { medians }));
        if (values.format === 'json') io.stdout(`${JSON.stringify(deals.map(toDealRow), null, 2)}\n`);
        else if (values.format === 'csv') io.stdout(toCsv([DEAL_ROW_COLUMNS, ...deals.map((d) => DEAL_ROW_COLUMNS.map((c) => toDealRow(d)[c]))]));
        else if (values.format === 'table') io.stdout(`${scoreTable(deals)}\n`);
        else throw new UsageError('--format must be table, json or csv');
        return 0;
      }
      case 'offer': {
        const picked = pickRow(await analyzeRows(io, need(positionals, 0, 'deals file'), [], { medians }), values.row);
        for (const a of picked) {
          io.stdout(`${offerDetail(a)}\n\n`);
          if (values.letter) {
            if (!a.offer.viable) io.stdout('  (no letter: the numbers do not work)\n\n');
            else
              io.stdout(
                `${renderOfferLetter(a.deal, a.offer, {
                  ...(values.seller ? { sellerName: values.seller } : {}),
                  ...(values.from ? { senderName: values.from } : {}),
                  ...(values.company ? { senderCompany: values.company } : {}),
                  ...(values.phone ? { senderPhone: values.phone } : {}),
                })}\n`,
              );
          }
        }
        return 0;
      }
      case 'match': {
        const buyers = await readAll(fileSource(resolve(io.cwd, need(positionals, 1, 'buyers file'))));
        const top = values.top === undefined ? undefined : Number(values.top);
        if (top !== undefined && (!Number.isInteger(top) || top < 1)) throw new UsageError('--top must be a positive whole number');
        const rows = await analyzeRows(io, need(positionals, 0, 'deals file'), buyers, { medians, ...(top ? { top } : {}) });
        for (const a of pickRow(rows, values.row)) io.stdout(`${matchDetail(a)}\n\n`);
        return 0;
      }
      case 'demo': {
        const buyers = await readAll(fileSource(join(SAMPLE_DIR, 'buyers.sample.json')));
        const demoMedians = await loadMedians(join(SAMPLE_DIR, 'market-medians.sample.json'));
        const deals = rankDeals(await analyzeFile(io, join(SAMPLE_DIR, 'deals.sample.json'), buyers, { medians: demoMedians, top: 3 }));
        io.stdout('Ranked deals (synthetic sample data, fictional market)\n\n');
        io.stdout(`${rankedTable(deals)}\n\n`);
        const tiers = ['PRIORITY', 'WATCH', 'PASS'].map((t) => `${deals.filter((d) => d.scoring.tier === t).length} ${t}`);
        io.stdout(`${deals.length} deals: ${tiers.join(', ')}\n`);
        io.stdout(`${await writeOutputs(io, resolve(io.cwd, values.out ?? 'out'), deals.map(toDealRow))}\n`);
        return 0;
      }
      case 'serve': {
        const config = loadServerConfig(io.env);
        const buyers = values.buyers ? await readAll(fileSource(resolve(io.cwd, values.buyers))) : [];
        const outDir = values.out ? resolve(io.cwd, values.out) : undefined;
        const server = createIntakeServer({
          config,
          buyers,
          ...(medians ? { medians } : {}),
          ...(outDir ? { sink: jsonFileSink<DealRow>(join(outDir, 'intake.json'), (r) => r.id) } : {}),
          log: createLogger(),
        });
        await new Promise<void>((done) => server.listen(config.RDI_PORT, config.RDI_HOST, done));
        io.stderr(`listening on http://${config.RDI_HOST}:${config.RDI_PORT} (POST /deals, GET /healthz)\n`);
        await new Promise<void>((done) => {
          const stop = () => server.close(() => done());
          process.once('SIGINT', stop);
          process.once('SIGTERM', stop);
        });
        return 0;
      }
      case 'send': {
        const { RDI_WEBHOOK_SECRET } = loadClientConfig(io.env);
        if (!values.url) throw new UsageError('--url is required');
        const records = await readAll(fileSource(resolve(io.cwd, need(positionals, 0, 'deals file'))));
        const index = rowNumber(values.row, records.length);
        let failures = 0;
        for (const record of index === undefined ? records : [records[index]]) {
          try {
            const result = await sendSignedDeal(record, { url: values.url, secret: RDI_WEBHOOK_SECRET });
            io.stdout(`${JSON.stringify(result.body)}\n`);
          } catch (error) {
            failures += 1;
            io.stderr(`send failed: ${error instanceof SendError ? error.message : 'unexpected error'}\n`);
          }
        }
        return failures ? 1 : 0;
      }
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        io.stdout(HELP);
        return command === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command "${command}"\n\n${HELP}`);
    }
  } catch (error) {
    if (error instanceof UsageError || error instanceof DataSourceError) {
      io.stderr(`${error.message}\n`);
      return 2;
    }
    if (error instanceof ConfigError) {
      io.stderr(`${error.message}\n`);
      return 78; // EX_CONFIG
    }
    if (error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS')) {
      io.stderr(`${error.message}\n\n${HELP}`);
      return 2;
    }
    if (error instanceof SyntaxError) {
      io.stderr(`invalid JSON input: ${error.message}\n`);
      return 2;
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2), {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
    env: process.env,
    cwd: process.cwd(),
  }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`unexpected error: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
