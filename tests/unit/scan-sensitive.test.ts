import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDenylist, phoneFindings, scanDirectory, scanLine, TEXT_EXTENSIONS } from '../../scripts/scan-sensitive.js';

// Fixtures are assembled at run time so this file never contains a secret-shaped or phone-shaped literal.
const digits = (...parts: string[]) => parts.join('');

describe('phone rule (F-03)', () => {
  const area = digits('2', '13');
  const real = [
    digits(area, '4567890'),
    `(${area})${digits('456', '7890')}`,
    `+1${digits(area, '4567890')}`,
    `${area}-456-${digits('78', '90')}`,
    `(${area}) 456 ${digits('78', '90')}`,
    `+1 ${area}.456.${digits('78', '90')}`,
  ];
  it.each(real)('flags %s', (number) => expect(phoneFindings(`call ${number} now`)).toHaveLength(1));

  it('allows the fictional 555-0100 to 555-0199 range in any format', () => {
    for (const n of [`(000) 555-${digits('01', '42')}`, digits('000555', '0199'), `+1 000 555 ${digits('01', '00')}`]) expect(phoneFindings(n)).toEqual([]);
    expect(phoneFindings(`000-555-${digits('02', '00')}`)).toHaveLength(1);
  });

  it('ignores digit runs that are longer than a phone number', () => {
    expect(phoneFindings(digits('123456', '789012'))).toEqual([]);
  });
});

describe('rules, allow marker and denylist', () => {
  const token = `${'gh'}p_${'a'.repeat(36)}`;

  it('flags a token and honors scan:allow', () => {
    expect(scanLine(`t = "${token}"`, 'f:1', [])).toEqual(['f:1  [github-token]']);
    expect(scanLine(`t = "${token}" // scan:allow`, 'f:1', [])).toEqual([]);
  });

  it('allows example.* and noreply emails, flags others', () => {
    expect(scanLine('a@team.example.com b@example.org', 'f:1', [])).toEqual([]);
    expect(scanLine(`${'person'}@${'mail'}.test-domain.io`, 'f:1', [])).toEqual(['f:1  [email-not-example]']);
  });

  it('reports denylist hits by term number only, case-insensitive', () => {
    const out = scanLine('Hello ZEBRA', 'f:1', ['quokka', 'zebra']);
    expect(out).toEqual(['f:1  [denylist] (term #2)']);
    expect(out.join()).not.toMatch(/zebra/i);
  });

  it('exempts lockfile integrity hashes from the ID rules but not from the denylist', () => {
    const line = `      "integrity": "sha512-${'Ab1'.repeat(30)}==",`;
    expect(scanLine(line, 'f:1', [])).toEqual([]);
    expect(scanLine(line, 'f:1', ['ab1ab1'])).toEqual(['f:1  [denylist] (term #1)']);
  });

  it('loads terms from the environment and a root .scan-denylist, skipping blanks and comments', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rdi-scan-'));
    try {
      writeFileSync(join(dir, '.scan-denylist'), 'one\n# comment\n\n two \n');
      expect(loadDenylist({ SCAN_DENYLIST: 'a, ,b' }, dir)).toEqual(['a', 'b', 'one', 'two']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('scanDirectory (F-04)', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.each(['.tsx', '.jsx', '.sh', '.svg', '.toml', '.xml', '.ini', '.yml', ''])('scans %j files', (ext) => {
    expect(TEXT_EXTENSIONS.has(ext)).toBe(true);
    dir = mkdtempSync(join(tmpdir(), 'rdi-scan-'));
    writeFileSync(join(dir, `file${ext}`), `x = "${'gh'}p_${'b'.repeat(36)}"\n`);
    const { files, findings } = scanDirectory(dir, []);
    expect(files).toBe(1);
    expect(findings).toEqual([`file${ext}:1  [github-token]`]);
  });

  it('never scans or reports the .scan-denylist file itself', () => {
    dir = mkdtempSync(join(tmpdir(), 'rdi-scan-'));
    writeFileSync(join(dir, '.scan-denylist'), 'secretterm\n');
    expect(scanDirectory(dir, ['secretterm'])).toEqual({ files: 0, findings: [] });
  });
});
