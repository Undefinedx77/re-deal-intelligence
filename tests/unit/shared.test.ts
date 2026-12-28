import { describe, expect, it } from 'vitest';
import { buildTermPattern, clamp, cleanString, findTerms, hasTerm, roundDownTo, toNumber } from '../../src/core/shared.js';

describe('toNumber', () => {
  it.each([
    ['$350,000', 350000],
    ['1,450 sqft', 1450],
    ['  87 ', 87],
    [12.5, 12.5],
    ['-3', -3],
  ])('coerces %j to %d', (input, want) => expect(toNumber(input)).toBe(want));

  it.each([[null], [undefined], [''], ['-'], ['.'], ['call for price'], [Number.NaN], [Infinity], [{}]])('falls back for %j', (input) => {
    expect(toNumber(input)).toBe(0);
    expect(toNumber(input, 7)).toBe(7);
  });
});

describe('phrase matching', () => {
  it('treats spaces and hyphens alike', () => {
    expect(hasTerm('Sold as is', 'as-is')).toBe(true);
    expect(hasTerm('Sold as-is', 'as is')).toBe(true);
  });

  it('respects word boundaries', () => {
    expect(hasTerm('a vacantly staring cat', 'vacant')).toBe(false);
  });

  it('ignores negated mentions', () => {
    expect(hasTerm('Not vacant: tenant occupied', 'vacant')).toBe(false);
    expect(hasTerm('No TLC needed', 'tlc')).toBe(false);
    expect(hasTerm('Never a fixer', 'fixer')).toBe(false);
    expect(hasTerm('It is not really vacant', 'vacant')).toBe(false);
  });

  it('known limit: a negation reaches across at most one word', () => {
    // Same as the reference pack. "Never been a fixer" has two words in between, so it counts.
    expect(hasTerm('Never been a fixer', 'fixer')).toBe(true);
  });

  it('counts a later un-negated mention even after a negated one', () => {
    expect(hasTerm('Not vacant now, but vacant from June', 'vacant')).toBe(true);
  });

  it('escapes regex characters in terms', () => {
    expect(buildTermPattern('a.b').test('axb')).toBe(false);
    expect(hasTerm('', 'x')).toBe(false);
  });

  it('findTerms keeps list order', () => {
    expect(findTerms('handyman special, needs work', ['needs work', 'handyman', 'gut'])).toEqual(['needs work', 'handyman']);
  });
});

describe('numeric helpers', () => {
  it('rounds down, never up', () => {
    expect(roundDownTo(346_750, 500)).toBe(346_500);
    expect(roundDownTo(354_250, 100)).toBe(354_200);
    expect(roundDownTo(Number.NaN, 100)).toBe(0);
  });

  it('clamps and trims', () => {
    expect(clamp(25, 0, 20)).toBe(20);
    expect(clamp(-1, 0, 20)).toBe(0);
    expect(cleanString('  x ')).toBe('x');
    expect(cleanString(5)).toBe('');
  });
});
