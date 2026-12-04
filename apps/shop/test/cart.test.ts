import { describe, expect, it } from 'vitest';
import {
  MAX_QTY_PER_ITEM,
  addItem,
  parseCart,
  removeItem,
  setQuantity,
  summarizeCart,
} from '../src/services/cart.ts';
import type { Product } from '../src/services/catalog.ts';

function product(overrides: Partial<Product>): Product {
  return {
    id: 1,
    slug: 'p',
    name: 'Product',
    kind: 'voucher',
    rank: null,
    region: 'AP',
    skinCount: 0,
    price: 100_000,
    stock: 50,
    description: '',
    ...overrides,
  };
}

const voucher = product({ id: 7, name: 'VP voucher', price: 125_000, stock: 50 });
const account = product({ id: 1, name: 'Account', kind: 'account', price: 4_750_000, stock: 1 });
const soldOut = product({ id: 6, name: 'Sold out', price: 175_000, stock: 0 });

describe('parseCart', () => {
  it('keeps valid entries', () => {
    expect(parseCart('{"1":1,"7":3}')).toEqual({ '1': 1, '7': 3 });
  });

  it('drops garbage instead of throwing', () => {
    expect(parseCart(undefined)).toEqual({});
    expect(parseCart('not json')).toEqual({});
    expect(parseCart('[1,2]')).toEqual({});
    expect(parseCart('{"x":1,"2":-1,"3":1.5,"4":"2"}')).toEqual({});
  });

  it('caps quantities at the per-item limit', () => {
    expect(parseCart('{"7":999}')).toEqual({ '7': MAX_QTY_PER_ITEM });
  });
});

describe('addItem / setQuantity / removeItem', () => {
  it('adds to the existing quantity', () => {
    const cart = addItem(addItem({}, voucher, 2), voucher, 3);
    expect(cart).toEqual({ '7': 5 });
  });

  it('does not exceed stock', () => {
    expect(addItem(addItem({}, account, 1), account, 1)).toEqual({ '1': 1 });
  });

  it('does not exceed the per-item limit', () => {
    expect(addItem({}, voucher, 25)).toEqual({ '7': MAX_QTY_PER_ITEM });
  });

  it('never adds sold-out products', () => {
    expect(addItem({}, soldOut, 1)).toEqual({});
  });

  it('removes the line when the quantity drops to zero', () => {
    expect(setQuantity({ '7': 3 }, voucher, 0)).toEqual({});
    expect(setQuantity({ '7': 3 }, voucher, -2)).toEqual({});
  });

  it('does not mutate the original cart', () => {
    const original = { '7': 3 };
    removeItem(original, 7);
    setQuantity(original, voucher, 1);
    expect(original).toEqual({ '7': 3 });
  });
});

describe('summarizeCart', () => {
  const catalog = new Map([voucher, account, soldOut].map((p) => [p.id, p]));

  it('totals lines and items', () => {
    const summary = summarizeCart({ '1': 1, '7': 3 }, catalog);
    expect(summary.lines.map((l) => [l.product.id, l.quantity, l.lineTotal])).toEqual([
      [1, 1, 4_750_000],
      [7, 3, 375_000],
    ]);
    expect(summary.itemCount).toBe(4);
    expect(summary.subtotal).toBe(5_125_000);
  });

  it('drops unknown and sold-out products', () => {
    const summary = summarizeCart({ '6': 1, '99': 2, '7': 1 }, catalog);
    expect(summary.lines.map((l) => l.product.id)).toEqual([7]);
    expect(summary.subtotal).toBe(125_000);
  });

  it('trims quantities to what is in stock now', () => {
    const lowStock = new Map([[7, { ...voucher, stock: 2 }]]);
    expect(summarizeCart({ '7': 5 }, lowStock).itemCount).toBe(2);
  });

  it('is empty for an empty cart', () => {
    expect(summarizeCart({}, catalog)).toEqual({ lines: [], itemCount: 0, subtotal: 0 });
  });
});
