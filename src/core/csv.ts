// RFC 4180 CSV parse and write, kept in-repo instead of adding a dependency (ADR-005).
// Writing neutralizes spreadsheet formulas: a text cell that starts with = + - @ tab or CR
// gets a leading apostrophe, so opening the file in Sheets or Excel never runs it.

export class CsvError extends Error {
  override readonly name = 'CsvError';
}

/** Parse CSV text into rows of cells. Handles quoted fields, embedded commas, quotes and newlines, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  while (i < input.length) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (cell !== '') throw new CsvError(`unexpected quote inside an unquoted field on row ${rows.length + 1}`);
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
    } else {
      cell += ch;
    }
    i += 1;
  }
  if (quoted) throw new CsvError('unterminated quoted field');
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Parse CSV with a header row into one record per line. Blank lines are skipped. */
export function parseCsvRecords(text: string): Record<string, string>[] {
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  if (new Set(keys).size !== keys.length) throw new CsvError('duplicate column names in header');
  return body
    .filter((cells) => cells.some((c) => c.trim() !== ''))
    .map((cells, n) => {
      if (cells.length > keys.length) throw new CsvError(`row ${n + 2} has more cells than the header`);
      return Object.fromEntries(keys.map((key, k) => [key, cells[k] ?? '']));
    });
}

const FORMULA_START = /^[=+\-@\t\r]/;

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'number' || typeof value === 'boolean') {
    text = String(value);
  } else {
    text = typeof value === 'string' ? value : JSON.stringify(value);
    if (FORMULA_START.test(text)) text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Write rows of values as CSV (CRLF line endings, as RFC 4180 specifies). */
export function toCsv(rows: readonly (readonly unknown[])[]): string {
  return rows.map((row) => row.map(formatCell).join(',')).join('\r\n') + '\r\n';
}
