import { multiply, sum } from '../lib/money.ts';
import type { Product } from './catalog.ts';

/** Product id -> quantity. Stored in a signed cookie. */
export type Cart = Record<string, number>;

export const MAX_QTY_PER_ITEM = 10;

export interface CartLine {
  product: Product;
  quantity: number;
  lineTotal: number;
}

export interface CartSummary {
  lines: CartLine[];
  itemCount: number;
  subtotal: number;
}

/** Accepts whatever came out of the cookie and keeps only well-formed entries. */
export function parseCart(raw: unknown): Cart {
  if (typeof raw !== 'string') return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};

  const cart: Cart = {};
  for (const [id, qty] of Object.entries(data)) {
    if (/^\d+$/.test(id) && Number.isInteger(qty) && qty > 0) {
      cart[id] = Math.min(qty, MAX_QTY_PER_ITEM);
    }
  }
  return cart;
}

function clampQuantity(quantity: number, stock: number): number {
  return Math.max(0, Math.min(quantity, stock, MAX_QTY_PER_ITEM));
}

/** Adds to whatever is already in the cart, capped by stock and the per-item limit. */
export function addItem(cart: Cart, product: Product, quantity: number): Cart {
  const current = cart[String(product.id)] ?? 0;
  return setQuantity(cart, product, current + quantity);
}

/** Sets an exact quantity. Zero or less removes the line. */
export function setQuantity(cart: Cart, product: Product, quantity: number): Cart {
  const next = { ...cart };
  const clamped = clampQuantity(quantity, product.stock);
  if (clamped === 0) delete next[String(product.id)];
  else next[String(product.id)] = clamped;
  return next;
}

export function removeItem(cart: Cart, productId: number): Cart {
  const next = { ...cart };
  delete next[String(productId)];
  return next;
}

export function cartProductIds(cart: Cart): number[] {
  return Object.keys(cart).map(Number);
}

/**
 * Joins the cart with current product data. Products that no longer exist or are sold out
 * are dropped, and quantities are trimmed to what is in stock right now.
 */
export function summarizeCart(cart: Cart, products: ReadonlyMap<number, Product>): CartSummary {
  const lines: CartLine[] = [];
  for (const [id, wanted] of Object.entries(cart)) {
    const product = products.get(Number(id));
    if (!product) continue;
    const quantity = clampQuantity(wanted, product.stock);
    if (quantity === 0) continue;
    lines.push({ product, quantity, lineTotal: multiply(product.price, quantity) });
  }
  lines.sort((a, b) => a.product.id - b.product.id);

  return {
    lines,
    itemCount: lines.reduce((n, line) => n + line.quantity, 0),
    subtotal: sum(lines.map((line) => line.lineTotal)),
  };
}
