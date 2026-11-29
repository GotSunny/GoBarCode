// Optional demo catalog — NOT seeded by default (app starts empty per onboarding).
// Load it from Settings > Data. Demo barcodes are placeholders: replace with real
// GTINs before scanning real packages.
import type { Product } from './types';
import { db, enqueueSync, nextSeq } from './db';

interface SeedItem {
  name: string;
  category: string;
  priceBasis: Product['priceBasis'];
  price: number; // paise
  taxRate: Product['taxRate'];
  barcode?: string;
  stockQty?: number | null;
  isLoose?: boolean;
}

const DEMO: SeedItem[] = [
  { name: 'Amul Butter 100 g', category: 'Dairy', priceBasis: 'per_piece', price: 6200, taxRate: 12, barcode: '8901234560017', stockQty: 40 },
  { name: 'Amul Taaza Milk 500 ml', category: 'Dairy', priceBasis: 'per_piece', price: 2700, taxRate: 0, barcode: '8901234560024', stockQty: 60 },
  { name: 'India Gate Basmati Rice (loose)', category: 'Rice', priceBasis: 'per_kg', price: 12000, taxRate: 5, isLoose: true },
  { name: 'Sugar (loose)', category: 'Grocery', priceBasis: 'per_kg', price: 4500, taxRate: 5, isLoose: true },
  { name: 'Toor Dal (loose)', category: 'Dal', priceBasis: 'per_kg', price: 16000, taxRate: 0, isLoose: true },
  { name: 'Onion (loose)', category: 'Vegetables', priceBasis: 'per_kg', price: 3500, taxRate: 0, isLoose: true },
  { name: 'Tomato (loose)', category: 'Vegetables', priceBasis: 'per_kg', price: 4000, taxRate: 0, isLoose: true },
  { name: 'Potato (loose)', category: 'Vegetables', priceBasis: 'per_kg', price: 3000, taxRate: 0, isLoose: true },
  { name: 'Tata Salt 1 kg', category: 'Grocery', priceBasis: 'per_piece', price: 3000, taxRate: 18, barcode: '8901234560031', stockQty: 80 },
  { name: 'Fortune Sunflower Oil 1 L', category: 'Grocery', priceBasis: 'per_piece', price: 14000, taxRate: 5, barcode: '8901234560048', stockQty: 30 },
  { name: 'Parle-G Family Pack 800 g', category: 'Snacks', priceBasis: 'per_piece', price: 8000, taxRate: 18, barcode: '8901234560055', stockQty: 24 },
  { name: 'Maggi Noodles 70 g', category: 'Snacks', priceBasis: 'per_piece', price: 1400, taxRate: 12, barcode: '8901234560062', stockQty: 100 },
  { name: 'Britannia Good Day 200 g', category: 'Snacks', priceBasis: 'per_piece', price: 3000, taxRate: 18, barcode: '8901234560079', stockQty: 36 },
  { name: 'Colgate Strong Teeth 200 g', category: 'Care', priceBasis: 'per_piece', price: 9900, taxRate: 18, barcode: '8901234560086', stockQty: 15 },
  { name: 'Notebook 200 pages', category: 'Stationery', priceBasis: 'per_piece', price: 6000, taxRate: 12, barcode: '8901234560093', stockQty: 50 },
];

function unitInfo(basis: Product['priceBasis']): Pick<Product, 'unitType' | 'baseUnit'> {
  switch (basis) {
    case 'per_kg':
      return { unitType: 'weight', baseUnit: 'g' };
    case 'per_100g':
      return { unitType: 'weight', baseUnit: 'g' };
    case 'per_litre':
      return { unitType: 'volume', baseUnit: 'ml' };
    case 'per_metre':
      return { unitType: 'length', baseUnit: 'cm' };
    default:
      return { unitType: 'piece', baseUnit: 'pc' };
  }
}

export async function loadDemoCatalog(): Promise<number> {
  const now = new Date().toISOString();
  for (const item of DEMO) {
    const seq = await nextSeq('sku');
    const sku = `CV-${String(seq).padStart(6, '0')}`;
    const product: Product = {
      id: crypto.randomUUID(),
      name: item.name,
      shortName: item.name.split('(')[0].trim().slice(0, 20),
      sku,
      barcodes: item.barcode ? [item.barcode] : [],
      category: item.category,
      ...unitInfo(item.priceBasis),
      priceBasis: item.priceBasis,
      price: item.price,
      taxRate: item.taxRate,
      stockQty: item.stockQty ?? null,
      lowStockAt: 10,
      isLoose: item.isLoose ?? false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.products.put(product);
    for (const code of product.barcodes) {
      await db.barcodes.put({ code, productId: product.id });
    }
    await enqueueSync('product', 'upsert', product);
  }
  return DEMO.length;
}
