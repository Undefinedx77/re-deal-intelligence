// Zero-dependency sweep for secrets and personal data. A second net next to gitleaks, not a replacement.
// TypeScript port of the reference pack's scan-sensitive.mjs, with two fixes from SECURITY-AUDIT.md:
//   F-03  phone numbers without separators (bare 10-digit runs, "(xxx)xxxxxxx", "+1xxxxxxxxxx")
//   F-04  more text file types (.tsx, .jsx, .sh, .svg, .toml, .xml, .ini, ...)
//
// Private terms (names, places, old IDs) are never stored here. Pass them at run time:
//   SCAN_DENYLIST="term one,term two" npm run scan -- [dir]
// or keep one term per line in a gitignored .scan-denylist file at the scanned root.
// Findings name a term by its number only, so the scan output never repeats it.
// Mark a deliberate fixture with "scan:allow" on the same line.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Rule {
  readonly id: string;
  readonly re: RegExp;
}

export const RULES: readonly Rule[] = [
  { id: 'openai-key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{20,}/ },
  { id: 'notion-token', re: /\b(secret_|ntn_)[A-Za-z0-9]{20,}/ },
  { id: 'github-token', re: /\b(ghp_|gho_|ghs_|github_pat_)[A-Za-z0-9_]{20,}/ },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { id: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/ },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'n8n-cloud-host', re: /\b[a-z0-9-]+\.app\.n8n\.cloud\b/i },
  { id: 'uuid', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { id: 'long-hex', re: /\b[0-9a-f]{32,}\b/i },
  { id: 'n8n-style-id', re: /\b(?=[A-Za-z0-9]*[A-Z])(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{16}\b/ },
  { id: 'mac-home-path', re: /\/Users\/[A-Za-z0-9._-]+/ },
  { id: 'linux-home-path', re: /\/home\/(?!claude\b|runner\b|node\b)[A-Za-z0-9._-]+/ },
  { id: 'email-not-example', re: /\b[A-Za-z0-9._%+-]+@(?!(?:[a-z0-9-]+\.)*example\.(?:com|org|net)\b)(?!users\.noreply\.github\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
];

// Optional +1, area code with or without parentheses, separators optional. Not part of a longer digit run.
const PHONE = /(?<![\d])(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\d])/g;

/** Phone-shaped numbers on a line, except the fictional 555-0100 to 555-0199 range. */
export function phoneFindings(line: string): string[] {
  const out: string[] = [];
  for (const match of line.matchAll(PHONE)) {
    let digits = match[0].replace(/\D/g, '');
    if (digits.length === 11) digits = digits.slice(1);
    const lineNumber = Number(digits.slice(6));
    const fictional = digits.slice(3, 6) === '555' && lineNumber >= 100 && lineNumber <= 199;
    if (!fictional) out.push(match[0]);
  }
  return out;
}

export const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.json', '.md', '.csv', '.txt', '.yml', '.yaml',
  '.env', '.example', '.html', '.css', '.sh', '.svg', '.toml', '.xml', '.ini', '.cfg',
]);
const SKIP_DIRS: ReadonlySet<string> = new Set(['.git', 'node_modules', 'coverage', 'dist', 'out']);
const MAX_FILE_BYTES = 2_000_000;

/** Every finding on one line of text. `where` is "file:line". */
// npm lockfile integrity hashes are public registry checksums whose base64 trips the ID rules.
const LOCKFILE_INTEGRITY = /^\s*"integrity": "sha(256|384|512)-[A-Za-z0-9+/=]+",?\s*$/;

export function scanLine(line: string, where: string, denylist: readonly string[]): string[] {
  if (line.includes('scan:allow')) return [];
  if (LOCKFILE_INTEGRITY.test(line)) {
    const lower = line.toLowerCase();
    return denylist.flatMap((term, i) => (lower.includes(term.toLowerCase()) ? [`${where}  [denylist] (term #${i + 1})`] : []));
  }
  const findings: string[] = [];
  for (const rule of RULES) if (rule.re.test(line)) findings.push(`${where}  [${rule.id}]`);
  for (const phone of phoneFindings(line)) findings.push(`${where}  [phone-not-fictional] ${phone}`);
  const lower = line.toLowerCase();
  denylist.forEach((term, i) => {
    if (lower.includes(term.toLowerCase())) findings.push(`${where}  [denylist] (term #${i + 1})`);
  });
  return findings;
}

export function loadDenylist(env: Readonly<Record<string, string | undefined>>, root: string): string[] {
  const file = join(root, '.scan-denylist');
  return [...(env['SCAN_DENYLIST'] ?? '').split(','), ...(existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [])]
    .map((t) => t.trim())
    .filter((t) => t !== '' && !t.startsWith('#'));
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(entry) || entry === '.scan-denylist') continue;
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) yield* walk(full);
    else if (TEXT_EXTENSIONS.has(extname(entry).toLowerCase()) && info.size < MAX_FILE_BYTES) yield full;
  }
}

export function scanDirectory(root: string, denylist: readonly string[]): { files: number; findings: string[] } {
  const findings: string[] = [];
  let files = 0;
  for (const file of walk(root)) {
    files += 1;
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => findings.push(...scanLine(line, `${relative(root, file)}:${i + 1}`, denylist)));
  }
  return { files, findings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? '.');
  const denylist = loadDenylist(process.env, root);
  const { files, findings } = scanDirectory(root, denylist);
  if (findings.length) {
    console.error(`FAIL: ${findings.length} finding(s) in ${files} files`);
    for (const f of findings) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log(`OK: ${files} files scanned, ${RULES.length} rules + phone check, ${denylist.length} denylist terms, 0 findings`);
}
