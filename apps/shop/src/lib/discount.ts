import { isOnOrBeforeJakartaDay } from './date.ts';
import { formatRupiah, percentOf } from './money.ts';

export type DiscountType = 'percent' | 'fixed';

export interface DiscountCode {
  code: string;
  type: DiscountType;
  /** Percent (0-100) for "percent", Rupiah for "fixed". */
  value: number;
  /** Subtotal must be at least this much. */
  minSubtotal: number;
  /** Upper bound on the discount for percentage codes. */
  maxDiscount?: number;
  /** Last valid day on the Jakarta calendar, "YYYY-MM-DD". */
  validUntil?: string;
}

export type DiscountRejection = 'unknown' | 'expired' | 'below-minimum';

export type DiscountResult =
  | { ok: true; code: string; amount: number }
  | { ok: false; reason: DiscountRejection; message: string };

export function normalizeCode(input: string): string {
  return input.trim().toUpperCase();
}

export function findDiscount(
  codes: readonly DiscountCode[],
  input: string,
): DiscountCode | undefined {
  const wanted = normalizeCode(input);
  return codes.find((c) => c.code === wanted);
}

/** Works out how much a code takes off `subtotal`. Never more than the subtotal itself. */
export function applyDiscount(discount: DiscountCode, subtotal: number, now: Date): DiscountResult {
  if (discount.validUntil && !isOnOrBeforeJakartaDay(now, discount.validUntil)) {
    return { ok: false, reason: 'expired', message: `Code ${discount.code} has expired.` };
  }
  if (subtotal < discount.minSubtotal) {
    return {
      ok: false,
      reason: 'below-minimum',
      message: `Code ${discount.code} needs a minimum spend of ${formatRupiah(discount.minSubtotal)}.`,
    };
  }

  let amount = discount.type === 'percent' ? percentOf(subtotal, discount.value) : discount.value;
  if (discount.maxDiscount !== undefined) amount = Math.min(amount, discount.maxDiscount);
  amount = Math.min(amount, subtotal);

  return { ok: true, code: discount.code, amount };
}

/** Looks up and applies a code typed by the customer. */
export function redeem(
  codes: readonly DiscountCode[],
  input: string,
  subtotal: number,
  now: Date,
): DiscountResult {
  const discount = findDiscount(codes, input);
  if (!discount) {
    return {
      ok: false,
      reason: 'unknown',
      message: `Code ${normalizeCode(input)} does not exist.`,
    };
  }
  return applyDiscount(discount, subtotal, now);
}
