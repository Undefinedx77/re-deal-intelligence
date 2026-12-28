import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type CliIO } from '../../src/cli/index.js';
import { SAMPLES, TEST_SECRET } from '../helpers.js';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rdi-cli-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function run(args: string[], env: Record<string, string> = {}) {
  let stdout = '';
  let stderr = '';
  const io: CliIO = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), env, cwd: dir };
  const code = await main(args, io);
  return { code, stdout, stderr };
}
const sample = (name: string) => new URL(name, SAMPLES).pathname;

describe('rdi CLI', () => {
  it('demo prints the ranked table and writes JSON and CSV', async () => {
    const { code, stdout } = await run(['demo']);
    expect(code).toBe(0);
    const tableRows = stdout.split('\n').filter((l) => /^\s*\d+\s{2}/.test(l));
    expect(tableRows).toHaveLength(12);
    expect(tableRows[0]).toMatch(/1200 Example Ave.*14\/15\s+PRIORITY.*\$374,500.*\$355,500\s+NEGOTIATE\s+buyer-001 \(99\)/);
    expect(stdout).toContain('12 deals: 6 PRIORITY, 2 WATCH, 4 PASS');
    expect(stdout).toContain('wrote 12 rows to out/deals.json and out/deals.csv (12 new, 0 updated)');
    expect(stdout).not.toContain(dir); // no absolute paths in output
    expect(JSON.parse(readFileSync(join(dir, 'out', 'deals.json'), 'utf8'))).toHaveLength(12);
    expect((await run(['demo'])).stdout).toContain('(0 new, 12 updated)');
  });

  it('score outputs table, JSON and CSV, ranked by score', async () => {
    const json = await run(['score', sample('deals.sample.csv'), '--format', 'json']);
    const rows = JSON.parse(json.stdout) as { score: number; tier: string }[];
    expect(rows.map((r) => r.score)).toEqual([14, 13, 11, 8, 8, 8, 7, 6, 3, 3, 2, 0]);
    expect((await run(['score', sample('deals.sample.json'), '--format', 'csv'])).stdout.split('\r\n')[0]).toMatch(/^id,address,zip_code/);
    expect((await run(['score', sample('deals.sample.json')])).stdout).toContain('keyword:as_is +1');
  });

  it('offer prints the math and, with --letter, a letter that discloses assignment', async () => {
    const { code, stdout } = await run(['offer', sample('deals.sample.json'), '--row', '12', '--letter', '--from', 'Sam Sample']);
    expect(code).toBe(0);
    expect(stdout).toContain('MAO              $328,000');
    expect(stdout).toContain('assign my purchase contract');
    expect(stdout).toContain('Sam Sample');
  });

  it('match lists matches and rejections with reasons', async () => {
    const { stdout } = await run(['match', sample('deals.sample.json'), sample('buyers.sample.json'), '--row', '4', '--top', '2']);
    expect(stdout).toContain('buyer-006  fit 97');
    expect(stdout).toContain('x buyer-002  heavy rehab exceeds medium tolerance');
  });

  it('applies a medians file and validates it', async () => {
    expect((await run(['score', sample('deals.sample.json'), '--medians', sample('market-medians.sample.json'), '--format', 'json'])).code).toBe(0);
    expect((await run(['score', sample('deals.sample.json'), '--medians', sample('buyers.sample.json')])).code).toBe(2);
  });

  it('usage errors exit 2 with a message', async () => {
    for (const args of [['nope'], ['score'], ['score', sample('deals.sample.json'), '--format', 'xml'], ['offer', sample('deals.sample.json'), '--row', '99'], ['score', '--bogus'], ['score', 'deals.xlsx'], ['match', sample('deals.sample.json'), sample('buyers.sample.json'), '--top', '0']]) {
      const r = await run(args);
      expect(r.code, args.join(' ')).toBe(2);
      expect(r.stderr.length, args.join(' ')).toBeGreaterThan(0);
    }
    expect((await run([])).code).toBe(2);
    expect((await run(['help'])).code).toBe(0);
  });

  it('serve and send fail fast without a secret (exit 78), never printing one', async () => {
    const serve = await run(['serve']);
    expect(serve.code).toBe(78);
    expect(serve.stderr).toContain('RDI_WEBHOOK_SECRET');
    const send = await run(['send', sample('deals.sample.json'), '--url', 'http://127.0.0.1:1/deals'], { RDI_WEBHOOK_SECRET: 'short-value' });
    expect(send.code).toBe(78);
    expect(send.stderr).not.toContain('short-value');
  });

  it('send reports a failed delivery and exits 1', async () => {
    const r = await run(['send', sample('deals.sample.json'), '--row', '1', '--url', 'http://127.0.0.1:9/deals'], { RDI_WEBHOOK_SECRET: TEST_SECRET });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('send failed');
  }, 20_000);

  it('--row counts file rows, so it agrees with the "row N skipped" messages', async () => {
    const deals = JSON.parse(readFileSync(sample('deals.sample.json'), 'utf8')) as Record<string, unknown>[];
    const gap = join(dir, 'gap.json');
    writeFileSync(gap, JSON.stringify([deals[0], { address: '' }, deals[2]]));
    const third = String(deals[2]?.['address']);
    for (const cmd of [['offer', gap], ['match', gap, sample('buyers.sample.json')]]) {
      const ok = await run([...cmd, '--row', '3']);
      expect(ok.code).toBe(0);
      expect(ok.stderr).toContain('row 2 skipped');
      expect(ok.stdout).toContain(third);
      const bad = await run([...cmd, '--row', '2']);
      expect(bad.code).toBe(2);
      expect(bad.stderr).toContain('row 2 is invalid and was skipped');
      expect((await run([...cmd, '--row', '4'])).stderr).toContain('--row must be between 1 and 3');
    }
  });

  it('skips invalid rows with a reason and keeps going', async () => {
    const r = await run(['score', new URL('invalid-payloads.json', SAMPLES).pathname]);
    expect(r.code).toBe(0);
    expect(r.stderr).toMatch(/row 1 skipped/);
  });
});
