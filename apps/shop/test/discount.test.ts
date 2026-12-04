import { describe, expect, it } from 'vitest';
import { applyDiscount, redeem, type DiscountCode } from '../src/lib/discount.ts';

const NOW = new Date('2026-11-30T05:00:00Z');

const PERCENT: DiscountCode = {
  code: 'HEMAT10',
  type: 'percent',
  value: 10,
  minSubtotal: 500_000,
  maxDiscount: 150_000,
};
const FIXED: DiscountCode = { code: 'POTONG50K', type: 'fixed', value: 50_000, minSubtotal: 0 };
const EXPIRING: DiscountCode = {
  code: 'LEBARAN20',
  type: 'percent',
  value: 20,
  minSubtotal: 0,
  validUntil: '2026-11-30',
};
const CODES = [PERCENT, FIXED, EXPIRING];

describe('applyDiscount', () => {
  it('takes a percentage off', () => {
    expect(applyDiscount(PERCENT, 1_000_000, NOW)).toEqual({
      ok: true,
      code: 'HEMAT10',
      amount: 100_000,
    });
  });

  it('caps percentage discounts at maxDiscount', () => {
    expect(applyDiscount(PERCENT, 4_750_000, NOW)).toMatchObject({ ok: true, amount: 150_000 });
  });

  it('rounds percentage discounts to whole Rupiah', () => {
    expect(applyDiscount(PERCENT, 666_666, NOW)).toMatchObject({ ok: true, amount: 66_667 });
  });

  it('takes a fixed amount off', () => {
    expect(applyDiscount(FIXED, 300_000, NOW)).toMatchObject({ ok: true, amount: 50_000 });
  });

  it('never discounts more than the subtotal', () => {
    expect(applyDiscount(FIXED, 20_000, NOW)).toMatchObject({ ok: true, amount: 20_000 });
  });

  it('accepts a subtotal exactly at the minimum', () => {
    expect(applyDiscount(PERCENT, 500_000, NOW)).toMatchObject({ ok: true, amount: 50_000 });
  });

  it('rejects a subtotal below the minimum', () => {
    const result = applyDiscount(PERCENT, 499_999, NOW);
    expect(result).toMatchObject({ ok: false, reason: 'below-minimum' });
    expect(result.ok || result.message).toContain('Rp 500.000');
  });

  it('is valid through the last day in Jakarta time', () => {
    const lastMinute = new Date('2026-11-30T16:59:00Z');
    const nextDay = new Date('2026-11-30T17:00:00Z');
    expect(applyDiscount(EXPIRING, 100_000, lastMinute)).toMatchObject({ ok: true });
    expect(applyDiscount(EXPIRING, 100_000, nextDay)).toMatchObject({
      ok: false,
      reason: 'expired',
    });
  });
});

describe('redeem', () => {
  it('matches codes case-insensitively and ignores whitespace', () => {
    expect(redeem(CODES, '  hemat10 ', 1_000_000, NOW)).toMatchObject({
      ok: true,
      amount: 100_000,
    });
  });

  it('rejects unknown codes', () => {
    expect(redeem(CODES, 'free', 1_000_000, NOW)).toMatchObject({
      ok: false,
      reason: 'unknown',
      message: 'Code FREE does not exist.',
    });
  });
});
