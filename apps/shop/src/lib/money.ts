// All amounts are whole Rupiah stored as integers. Rupiah has no minor unit in practice,
// so there are no cents to round: every helper here must return an integer.

function assertWholeRupiah(amount: number, name = 'amount'): void {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`${name} must be a whole number of Rupiah, got ${amount}`);
  }
}

/** Formats an amount the Indonesian way: 1250000 -> "Rp 1.250.000", -50000 -> "-Rp 50.000". */
export function formatRupiah(amount: number): string {
  assertWholeRupiah(amount);
  const sign = amount < 0 ? '-' : '';
  const digits = Math.abs(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${digits}`;
}

/** Price times quantity. */
export function multiply(unitPrice: number, quantity: number): number {
  assertWholeRupiah(unitPrice, 'unitPrice');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`quantity must be a non-negative integer, got ${quantity}`);
  }
  return unitPrice * quantity;
}

/** Percentage of an amount, rounded half up to the nearest Rupiah. */
export function percentOf(amount: number, percent: number): number {
  assertWholeRupiah(amount);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`percent must be between 0 and 100, got ${percent}`);
  }
  return Math.round((amount * percent) / 100);
}

export function sum(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => {
    assertWholeRupiah(amount);
    return total + amount;
  }, 0);
}
