import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv, parseCsvRecords, toCsv } from '../../src/core/csv.js';

describe('parseCsv', () => {
  it('handles quoted fields with commas, quotes and newlines, and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi""","line1\nline2"\r\nx,y,z,w\r\n')).toEqual([
      ['a', 'b, c', 'say "hi"', 'line1\nline2'],
      ['x', 'y', 'z', 'w'],
    ]);
  });

  it('keeps empty cells and a last line with no newline, and strips a BOM', () => {
    expect(parseCsv('\uFEFFa,,c\n1,2,')).toEqual([['a', '', 'c'], ['1', '2', '']]);
  });

  it('rejects broken quoting', () => {
    expect(() => parseCsv('"unterminated')).toThrow(CsvError);
    expect(() => parseCsv('ab"c,d')).toThrow(/unexpected quote/);
  });
});

describe('parseCsvRecords', () => {
  it('maps header names to values and skips blank lines', () => {
    expect(parseCsvRecords('id,name\n1,A\n\n2,B\n')).toEqual([{ id: '1', name: 'A' }, { id: '2', name: 'B' }]);
  });

  it('fills short rows and rejects long rows and duplicate headers', () => {
    expect(parseCsvRecords('a,b\n1\n')).toEqual([{ a: '1', b: '' }]);
    expect(() => parseCsvRecords('a,b\n1,2,3\n')).toThrow(/more cells/);
    expect(() => parseCsvRecords('a,a\n1,2\n')).toThrow(/duplicate/);
    expect(parseCsvRecords('')).toEqual([]);
  });
});

describe('toCsv', () => {
  it('quotes only when needed and writes CRLF', () => {
    expect(toCsv([['a', 'b,c', 'say "hi"', 1, true, null]])).toBe('a,"b,c","say ""hi""",1,true,\r\n');
  });

  it.each(['=SUM(A1)', '+1+1', '-2+3', '@cmd', '\tx', '\rx'])('neutralizes formula-leading text %j (F-07)', (cell) => {
    const out = toCsv([[cell]]);
    expect(parseCsv(out)[0]?.[0]).toBe(`'${cell}`);
  });

  it('does not touch negative numbers written as numbers', () => {
    expect(toCsv([[-5]])).toBe('-5\r\n');
  });

  it('round-trips through parseCsv', () => {
    const rows = [['id', 'note'], ['1', 'multi\nline, "quoted"']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});
