import type { DiscountCode } from '../lib/discount.ts';
import type { ProductKind } from '../services/catalog.ts';

export interface SeedProduct {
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

// Demo listings only. Nothing here is for sale.
export const SEED_PRODUCTS: SeedProduct[] = [
  {
    slug: 'immortal-2-ap-45-skins',
    name: 'Immortal 2 account, 45 skins',
    kind: 'account',
    rank: 'Immortal 2',
    region: 'AP',
    skinCount: 45,
    price: 4_750_000,
    stock: 1,
    description: 'Peak Immortal 3 last act. Full email access, no previous bans.',
  },
  {
    slug: 'ascendant-1-ap-reaver',
    name: 'Ascendant 1 account, Reaver bundle',
    kind: 'account',
    rank: 'Ascendant 1',
    region: 'AP',
    skinCount: 22,
    price: 2_350_000,
    stock: 1,
    description: 'Complete Reaver collection plus two battle pass knives.',
  },
  {
    slug: 'diamond-3-ap-18-skins',
    name: 'Diamond 3 account, 18 skins',
    kind: 'account',
    rank: 'Diamond 3',
    region: 'AP',
    skinCount: 18,
    price: 1_250_000,
    stock: 1,
    description: 'Ranked-ready, all agents unlocked.',
  },
  {
    slug: 'platinum-smurf-ap',
    name: 'Platinum smurf account',
    kind: 'account',
    rank: 'Platinum 2',
    region: 'AP',
    skinCount: 5,
    price: 333_333,
    stock: 3,
    description: 'Fresh level 20+ accounts for playing with lower-ranked friends.',
  },
  {
    slug: 'radiant-ex-120-skins',
    name: 'Ex-Radiant account, 120 skins',
    kind: 'account',
    rank: 'Ascendant 3',
    region: 'AP',
    skinCount: 120,
    price: 12_500_000,
    stock: 1,
    description: 'Radiant buddy from two episodes ago. The collection is the point.',
  },
  {
    slug: 'gold-2-starter',
    name: 'Gold 2 starter account',
    kind: 'account',
    rank: 'Gold 2',
    region: 'AP',
    skinCount: 2,
    price: 175_000,
    stock: 0,
    description: 'Sold out. Kept in the catalog to show the sold-out state.',
  },
  {
    slug: 'vp-1000',
    name: '1,000 VP top-up voucher',
    kind: 'voucher',
    rank: null,
    region: 'AP',
    skinCount: 0,
    price: 125_000,
    stock: 50,
    description: 'Code delivered instantly after payment.',
  },
  {
    slug: 'vp-5350',
    name: '5,350 VP top-up voucher',
    kind: 'voucher',
    rank: null,
    region: 'AP',
    skinCount: 0,
    price: 599_000,
    stock: 20,
    description: 'Code delivered instantly after payment.',
  },
];

export const DISCOUNT_CODES: DiscountCode[] = [
  { code: 'HEMAT10', type: 'percent', value: 10, minSubtotal: 500_000, maxDiscount: 150_000 },
  { code: 'POTONG50K', type: 'fixed', value: 50_000, minSubtotal: 300_000 },
  {
    code: 'RANKUP25',
    type: 'percent',
    value: 25,
    minSubtotal: 2_000_000,
    maxDiscount: 750_000,
    validUntil: '2027-12-31',
  },
  { code: 'LEBARAN20', type: 'percent', value: 20, minSubtotal: 0, validUntil: '2025-04-07' },
];
