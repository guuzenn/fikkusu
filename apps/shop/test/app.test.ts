import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { ShippingError, type ShippingClient } from '../src/clients/shipping.ts';
import { openDb, type Db } from '../src/db.ts';
import { getProductBySlug } from '../src/services/catalog.ts';

const NOW = new Date('2026-11-30T09:55:00Z');

const okShipping: ShippingClient = {
  quote: async ({ itemCount }) => ({
    fee: 5_000 + 2_500 * (itemCount - 1),
    etaMinutes: 30,
    service: 'Instant handover',
  }),
};

function setup(shipping: ShippingClient = okShipping, debugToken?: string) {
  const db = openDb(':memory:');
  const app = createApp({
    config: {
      appEnv: 'test',
      cookieSecret: 'test-cookie-secret-123',
      release: 'abc123',
      fakeShippingMode: 'ok',
      debugToken,
    },
    db,
    shipping,
    now: () => NOW,
  });
  return { db, app, agent: request.agent(app) };
}

function productId(db: Db, slug: string): number {
  const product = getProductBySlug(db, slug);
  if (!product) throw new Error(`missing seed product ${slug}`);
  return product.id;
}

describe('shop app', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('reports health with release and environment', async () => {
    const res = await request(ctx.app).get('/healthz').expect(200);
    expect(res.body).toEqual({ status: 'ok', release: 'abc123', environment: 'test' });
  });

  it('lists products with Rupiah prices', async () => {
    const res = await request(ctx.app).get('/').expect(200);
    expect(res.text).toContain('Immortal 2 account, 45 skins');
    expect(res.text).toContain('Rp 4.750.000');
    expect(res.text).toContain('Sold out');
  });

  it('shows a product page and 404s unknown slugs', async () => {
    await request(ctx.app)
      .get('/products/vp-1000')
      .expect(200)
      .expect(/Rp 125.000/);
    await request(ctx.app).get('/products/nope').expect(404);
  });

  it('runs the full checkout with a discount code', async () => {
    const { agent, db } = ctx;
    await agent
      .post('/cart/items')
      .type('form')
      .send({ productId: productId(db, 'diamond-3-ap-18-skins') })
      .expect(303);
    await agent
      .post('/cart/items')
      .type('form')
      .send({ productId: productId(db, 'vp-1000'), quantity: 2 })
      .expect(303);

    const cart = await agent.get('/cart').expect(200);
    expect(cart.text).toContain('Rp 1.500.000');
    expect(cart.text).toContain('Cart (3)');

    const placed = await agent
      .post('/checkout')
      .type('form')
      .send({ name: 'Rey', email: 'Rey@Example.com', discountCode: 'hemat10' })
      .expect(303);
    const orderPage = await agent.get(placed.headers.location as string).expect(200);

    // 1.500.000 - 10% (150.000, at the cap) + 5.000 + 2 * 2.500 delivery
    expect(orderPage.text).toContain('-Rp 150.000');
    expect(orderPage.text).toContain('Rp 10.000');
    expect(orderPage.text).toContain('Rp 1.360.000');
    expect(orderPage.text).toContain('30 Nov 2026, 16:55 WIB');
    expect(orderPage.text).toContain('rey@example.com');

    expect(getProductBySlug(db, 'diamond-3-ap-18-skins')?.stock).toBe(0);
    expect(getProductBySlug(db, 'vp-1000')?.stock).toBe(48);
    await agent.get('/cart').expect(/Your cart is empty/);
  });

  it('rejects invalid checkout input without placing an order', async () => {
    const { agent, db } = ctx;
    await agent
      .post('/cart/items')
      .type('form')
      .send({ productId: productId(db, 'vp-1000') });
    const res = await agent
      .post('/checkout')
      .type('form')
      .send({ name: '', email: 'not-an-email', discountCode: 'NOPE' })
      .expect(422);
    expect(res.text).toContain('Please enter your name.');
    expect(res.text).toContain('Please enter a valid email address.');
    expect(getProductBySlug(db, 'vp-1000')?.stock).toBe(50);
  });

  it('explains discount codes that do not apply', async () => {
    const { agent, db } = ctx;
    await agent
      .post('/cart/items')
      .type('form')
      .send({ productId: productId(db, 'vp-1000') });
    const res = await agent
      .post('/checkout')
      .type('form')
      .send({ name: 'Rey', email: 'rey@example.com', discountCode: 'POTONG50K' })
      .expect(422);
    expect(res.text).toContain('minimum spend of Rp 300.000');
  });

  it('does not sell the same one-of-a-kind account twice', async () => {
    const { app, db } = ctx;
    const id = productId(db, 'immortal-2-ap-45-skins');
    const buyer1 = request.agent(app);
    const buyer2 = request.agent(app);
    await buyer1.post('/cart/items').type('form').send({ productId: id });
    await buyer2.post('/cart/items').type('form').send({ productId: id });

    const form = { name: 'Rey', email: 'rey@example.com' };
    await buyer1.post('/checkout').type('form').send(form).expect(303);
    const second = await buyer2.post('/checkout').type('form').send(form).expect(422);
    expect(second.text).toContain('Your cart is empty.');
  });

  it('updates and removes cart lines', async () => {
    const { agent, db } = ctx;
    const id = productId(db, 'vp-1000');
    await agent.post('/cart/items').type('form').send({ productId: id });
    await agent.post(`/cart/items/${id}`).type('form').send({ quantity: 4 });
    await agent.get('/cart').expect(/Cart \(4\)/);
    await agent.post(`/cart/items/${id}/remove`).expect(303);
    await agent.get('/cart').expect(/Your cart is empty/);
  });

  it('ignores a tampered cart cookie', async () => {
    await request(ctx.app)
      .get('/cart')
      .set('Cookie', 'cart=%7B%227%22%3A5%7D')
      .expect(200)
      .expect(/Your cart is empty/);
  });

  it('turns shipping outages into a 503 and keeps stock intact', async () => {
    const down: ShippingClient = {
      quote: async () => {
        throw new ShippingError('Shipping API responded 500', 500);
      },
    };
    const { agent, db } = setup(down);
    await agent
      .post('/cart/items')
      .type('form')
      .send({ productId: productId(db, 'vp-1000') });
    const res = await agent
      .post('/checkout')
      .type('form')
      .send({ name: 'Rey', email: 'rey@example.com' })
      .expect(503);
    expect(res.text).toContain('Delivery service unavailable');
    expect(getProductBySlug(db, 'vp-1000')?.stock).toBe(50);
  });

  it('only exposes the debug error route with the right token', async () => {
    const { app } = setup(okShipping, 'secret-token');
    await request(app).get('/__debug/boom').expect(404);
    await request(app).get('/__debug/boom').set('x-debug-token', 'wrong').expect(404);
    await request(app).get('/__debug/boom').set('x-debug-token', 'secret-token').expect(500);
    await request(ctx.app).get('/__debug/boom').set('x-debug-token', 'secret-token').expect(404);
  });
});
