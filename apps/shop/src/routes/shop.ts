import { Router, type Request, type Response } from 'express';
import type { ShippingClient } from '../clients/shipping.ts';
import type { Db } from '../db.ts';
import type { DiscountCode } from '../lib/discount.ts';
import {
  addItem,
  cartProductIds,
  parseCart,
  removeItem,
  setQuantity,
  summarizeCart,
  type Cart,
} from '../services/cart.ts';
import {
  getProductById,
  getProductBySlug,
  getProductsByIds,
  listProducts,
} from '../services/catalog.ts';
import { getOrder, placeOrder, validateCheckoutInput } from '../services/checkout.ts';

export const CART_COOKIE = 'cart';

export interface ShopDeps {
  db: Db;
  shipping: ShippingClient;
  discountCodes: readonly DiscountCode[];
  secureCookies: boolean;
  now?: () => Date;
}

function readCart(req: Request): Cart {
  return parseCart(req.signedCookies?.[CART_COOKIE]);
}

function toInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) ? n : fallback;
}

export function shopRouter(deps: ShopDeps): Router {
  const router = Router();
  const { db } = deps;

  const writeCart = (res: Response, cart: Cart): void => {
    res.cookie(CART_COOKIE, JSON.stringify(cart), {
      signed: true,
      httpOnly: true,
      sameSite: 'lax',
      secure: deps.secureCookies,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  };

  const cartSummary = (cart: Cart) =>
    summarizeCart(cart, getProductsByIds(db, cartProductIds(cart)));

  // Cart badge in the header.
  router.use((req, res, next) => {
    res.locals.cartCount = cartSummary(readCart(req)).itemCount;
    next();
  });

  router.get('/', (_req, res) => {
    res.render('index', { title: 'Accounts & vouchers', products: listProducts(db) });
  });

  router.get('/products/:slug', (req, res, next) => {
    const product = getProductBySlug(db, req.params.slug);
    if (!product) return next();
    res.render('product', { title: product.name, product });
  });

  router.get('/cart', (req, res) => {
    res.render('cart', { title: 'Cart', summary: cartSummary(readCart(req)) });
  });

  router.post('/cart/items', (req, res) => {
    const product = getProductById(db, toInt(req.body.productId, -1));
    if (!product) {
      res
        .status(404)
        .render('error', { title: 'Not found', message: 'That product does not exist.' });
      return;
    }
    writeCart(res, addItem(readCart(req), product, Math.max(1, toInt(req.body.quantity, 1))));
    res.redirect(303, '/cart');
  });

  router.post('/cart/items/:id', (req, res) => {
    const product = getProductById(db, toInt(req.params.id, -1));
    const cart = readCart(req);
    if (product) writeCart(res, setQuantity(cart, product, toInt(req.body.quantity, 0)));
    res.redirect(303, '/cart');
  });

  router.post('/cart/items/:id/remove', (req, res) => {
    writeCart(res, removeItem(readCart(req), toInt(req.params.id, -1)));
    res.redirect(303, '/cart');
  });

  router.get('/checkout', (req, res) => {
    const summary = cartSummary(readCart(req));
    if (summary.lines.length === 0) {
      res.redirect(303, '/cart');
      return;
    }
    res.render('checkout', { title: 'Checkout', summary, values: {}, errors: {} });
  });

  router.post('/checkout', async (req, res) => {
    const cart = readCart(req);
    const validation = validateCheckoutInput(req.body ?? {});
    const result = validation.ok
      ? await placeOrder(deps, cart, validation.value)
      : { ok: false as const, errors: validation.errors };

    if (!result.ok) {
      res.status(422).render('checkout', {
        title: 'Checkout',
        summary: cartSummary(cart),
        values: validation.value,
        errors: result.errors,
      });
      return;
    }

    writeCart(res, {});
    res.redirect(303, `/orders/${result.order.publicId}`);
  });

  router.get('/orders/:publicId', (req, res, next) => {
    const order = getOrder(db, req.params.publicId);
    if (!order) return next();
    res.render('order', { title: 'Order confirmed', order });
  });

  return router;
}
