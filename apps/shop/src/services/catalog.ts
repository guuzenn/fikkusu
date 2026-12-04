import type { Db } from '../db.ts';

export type ProductKind = 'account' | 'voucher';

export interface Product {
  id: number;
  slug: string;
  name: string;
  kind: ProductKind;
  rank: string | null;
  region: string;
  skinCount: number;
  price: number;
  stock: number;
  description: string;
}

const COLUMNS = `id, slug, name, kind, rank, region, skin_count AS skinCount, price, stock, description`;

export function listProducts(db: Db): Product[] {
  return db.prepare(`SELECT ${COLUMNS} FROM products ORDER BY id`).all() as unknown as Product[];
}

export function getProductBySlug(db: Db, slug: string): Product | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM products WHERE slug = ?`).get(slug) as
    Product | undefined;
}

export function getProductById(db: Db, id: number): Product | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM products WHERE id = ?`).get(id) as Product | undefined;
}

export function getProductsByIds(db: Db, ids: readonly number[]): Map<number, Product> {
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM products WHERE id IN (${placeholders})`)
    .all(...ids) as unknown as Product[];
  return new Map(rows.map((p) => [p.id, p]));
}
