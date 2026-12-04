import { randomUUID } from 'node:crypto';
import type { ShippingClient } from '../clients/shipping.ts';
import { inTransaction, type Db } from '../db.ts';
import { redeem, type DiscountCode } from '../lib/discount.ts';
import { getProductsByIds } from './catalog.ts';
import { cartProductIds, summarizeCart, type Cart } from './cart.ts';

export interface CheckoutInput {
  name: string;
  email: string;
  discountCode: string;
}

export type FieldErrors = Partial<Record<keyof CheckoutInput | 'cart', string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCheckoutInput(
  body: Record<string, unknown>,
): { ok: true; value: CheckoutInput } | { ok: false; errors: FieldErrors; value: CheckoutInput } {
  const value: CheckoutInput = {
    name: typeof body.name === 'string' ? body.name.trim() : '',
    email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
    discountCode: typeof body.discountCode === 'string' ? body.discountCode.trim() : '',
  };
  const errors: FieldErrors = {};
  if (value.name.length === 0) errors.name = 'Please enter your name.';
  else if (value.name.length > 80) errors.name = 'Name must be 80 characters or fewer.';
  if (!EMAIL_PATTERN.test(value.email) || value.email.length > 254) {
    errors.email = 'Please enter a valid email address.';
  }
  return Object.keys(errors).length === 0 ? { ok: true, value } : { ok: false, errors, value };
}

export interface OrderItem {
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  publicId: string;
  createdAt: Date;
  customerName: string;
  email: string;
  subtotal: number;
  discountCode: string | null;
  discount: number;
  deliveryFee: number;
  total: number;
  items: OrderItem[];
}

export type PlaceOrderResult = { ok: true; order: Order } | { ok: false; errors: FieldErrors };

export interface PlaceOrderDeps {
  db: Db;
  shipping: ShippingClient;
  discountCodes: readonly DiscountCode[];
  now?: () => Date;
}

class OutOfStockError extends Error {}

export async function placeOrder(
  deps: PlaceOrderDeps,
  cart: Cart,
  input: CheckoutInput,
): Promise<PlaceOrderResult> {
  const now = (deps.now ?? (() => new Date()))();
  const summary = summarizeCart(cart, getProductsByIds(deps.db, cartProductIds(cart)));
  if (summary.lines.length === 0) {
    return { ok: false, errors: { cart: 'Your cart is empty.' } };
  }

  let discount = 0;
  let discountCode: string | null = null;
  if (input.discountCode) {
    const result = redeem(deps.discountCodes, input.discountCode, summary.subtotal, now);
    if (!result.ok) return { ok: false, errors: { discountCode: result.message } };
    discount = result.amount;
    discountCode = result.code;
  }

  const quote = await deps.shipping.quote({
    itemCount: summary.itemCount,
    subtotal: summary.subtotal - discount,
  });

  const order: Order = {
    publicId: randomUUID(),
    createdAt: now,
    customerName: input.name,
    email: input.email,
    subtotal: summary.subtotal,
    discountCode,
    discount,
    deliveryFee: quote.fee,
    total: summary.subtotal - discount + quote.fee,
    items: summary.lines.map((line) => ({
      productId: line.product.id,
      productName: line.product.name,
      quantity: line.quantity,
      unitPrice: line.product.price,
    })),
  };

  try {
    inTransaction(deps.db, () => {
      const takeStock = deps.db.prepare(
        'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
      );
      for (const item of order.items) {
        const { changes } = takeStock.run(item.quantity, item.productId, item.quantity);
        if (Number(changes) !== 1) throw new OutOfStockError(item.productName);
      }

      const { lastInsertRowid } = deps.db
        .prepare(
          `INSERT INTO orders (public_id, created_at, customer_name, email, subtotal,
             discount_code, discount, delivery_fee, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          order.publicId,
          order.createdAt.toISOString(),
          order.customerName,
          order.email,
          order.subtotal,
          order.discountCode,
          order.discount,
          order.deliveryFee,
          order.total,
        );

      const insertItem = deps.db.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?)`,
      );
      for (const item of order.items) {
        insertItem.run(
          lastInsertRowid,
          item.productId,
          item.productName,
          item.quantity,
          item.unitPrice,
        );
      }
    });
  } catch (err) {
    if (err instanceof OutOfStockError) {
      return {
        ok: false,
        errors: { cart: `${err.message} just sold out. Please review your cart.` },
      };
    }
    throw err;
  }

  return { ok: true, order };
}

interface OrderRow {
  id: number;
  publicId: string;
  createdAt: string;
  customerName: string;
  email: string;
  subtotal: number;
  discountCode: string | null;
  discount: number;
  deliveryFee: number;
  total: number;
}

export function getOrder(db: Db, publicId: string): Order | undefined {
  const row = db
    .prepare(
      `SELECT id, public_id AS publicId, created_at AS createdAt, customer_name AS customerName,
         email, subtotal, discount_code AS discountCode, discount, delivery_fee AS deliveryFee, total
       FROM orders WHERE public_id = ?`,
    )
    .get(publicId) as OrderRow | undefined;
  if (!row) return undefined;

  const items = db
    .prepare(
      `SELECT product_id AS productId, product_name AS productName, quantity, unit_price AS unitPrice
       FROM order_items WHERE order_id = ? ORDER BY product_id`,
    )
    .all(row.id) as unknown as OrderItem[];

  const { id: _id, createdAt, ...rest } = row;
  return { ...rest, createdAt: new Date(createdAt), items };
}
