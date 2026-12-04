import { describe, expect, it } from 'vitest';
import { formatRupiah, multiply, percentOf, sum } from '../src/lib/money.ts';

describe('formatRupiah', () => {
  it.each([
    [0, 'Rp 0'],
    [999, 'Rp 999'],
    [1_000, 'Rp 1.000'],
    [1_250_000, 'Rp 1.250.000'],
    [12_500_000, 'Rp 12.500.000'],
    [1_000_000_000, 'Rp 1.000.000.000'],
  ])('formats %i as %s', (amount, expected) => {
    expect(formatRupiah(amount)).toBe(expected);
  });

  it('puts the minus sign before the currency', () => {
    expect(formatRupiah(-50_000)).toBe('-Rp 50.000');
  });

  it('rejects fractional amounts', () => {
    expect(() => formatRupiah(10.5)).toThrow(RangeError);
  });
});

describe('percentOf', () => {
  it('rounds half up to the nearest Rupiah', () => {
    expect(percentOf(333_333, 10)).toBe(33_333);
    expect(percentOf(5, 10)).toBe(1);
    expect(percentOf(15, 10)).toBe(2);
  });

  it('handles the edges', () => {
    expect(percentOf(1_000_000, 0)).toBe(0);
    expect(percentOf(1_000_000, 100)).toBe(1_000_000);
  });

  it('rejects out-of-range percentages', () => {
    expect(() => percentOf(100, -1)).toThrow(RangeError);
    expect(() => percentOf(100, 101)).toThrow(RangeError);
  });
});

describe('multiply and sum', () => {
  it('multiplies price by quantity', () => {
    expect(multiply(125_000, 3)).toBe(375_000);
    expect(multiply(125_000, 0)).toBe(0);
  });

  it('rejects bad quantities', () => {
    expect(() => multiply(100, -1)).toThrow(RangeError);
    expect(() => multiply(100, 1.5)).toThrow(RangeError);
  });

  it('sums whole amounts', () => {
    expect(sum([])).toBe(0);
    expect(sum([1_250_000, 125_000, 5_000])).toBe(1_380_000);
    expect(() => sum([1, 0.5])).toThrow(RangeError);
  });
});
