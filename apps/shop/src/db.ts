import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_PRODUCTS } from './data/seed.ts';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY,
  slug        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('account', 'voucher')),
  rank        TEXT,
  region      TEXT    NOT NULL,
  skin_count  INTEGER NOT NULL DEFAULT 0,
  price       INTEGER NOT NULL CHECK (price >= 0),
  stock       INTEGER NOT NULL CHECK (stock >= 0),
  description TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id            INTEGER PRIMARY KEY,
  public_id     TEXT    NOT NULL UNIQUE,
  created_at    TEXT    NOT NULL,
  customer_name TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  subtotal      INTEGER NOT NULL,
  discount_code TEXT,
  discount      INTEGER NOT NULL,
  delivery_fee  INTEGER NOT NULL,
  total         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  order_id     INTEGER NOT NULL REFERENCES orders(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT    NOT NULL,
  quantity     INTEGER NOT NULL CHECK (quantity > 0),
  unit_price   INTEGER NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
`;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  seedIfEmpty(db);
  return db;
}

function seedIfEmpty(db: Db): void {
  const row = db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
  if (row.n > 0) return;

  const insert = db.prepare(
    `INSERT INTO products (slug, name, kind, rank, region, skin_count, price, stock, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  inTransaction(db, () => {
    for (const p of SEED_PRODUCTS) {
      insert.run(
        p.slug,
        p.name,
        p.kind,
        p.rank,
        p.region,
        p.skinCount,
        p.price,
        p.stock,
        p.description,
      );
    }
  });
}

/** Runs `fn` inside BEGIN IMMEDIATE so concurrent writers queue instead of interleaving. */
export function inTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
