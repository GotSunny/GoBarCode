// Scan resolution pipeline — spec §4.1 behaviour tree
import { db } from './db';
import { decodeInStoreEan13, decodeSkuPricePayload } from './barcode';
import type { Product, Paise } from './types';

export type ScanResult =
  | { kind: 'found'; product: Product; weightGrams?: number; priceOverridePaise?: Paise }
  | { kind: 'unknown' };

function activeProducts(): Promise<Product[]> {
  // IndexedDB can't index booleans — filter instead of an isActive index query
  return db.products.filter((p) => p.isActive).toArray();
}

function findBySkuDigits(products: Product[], digits: string): Product | undefined {
  return products.find((p) => p.sku.replace(/\D/g, '') === digits);
}

export async function resolveScan(raw: string): Promise<ScanResult> {
  const code = raw.trim();
  if (!code) return { kind: 'unknown' };

  // 1. direct barcode index (manufacturer + custom labels)
  const row = await db.barcodes.get(code);
  if (row) {
    const product = await db.products.get(row.productId);
    if (product?.isActive) return { kind: 'found', product };
  }

  // 2. ScanBill SKU (CV-000124 or payload CV000124 from a sku-only label)
  if (/^cv/i.test(code) || /^\d{6}$/.test(code)) {
    const digits = code.replace(/\D/g, '');
    const product = findBySkuDigits(await activeProducts(), digits);
    if (product) return { kind: 'found', product };
  }

  // 3. price-embedded Code-128 payload: CV000124|6200
  const sp = decodeSkuPricePayload(code);
  if (sp) {
    const product = findBySkuDigits(await activeProducts(), sp.sku.replace(/\D/g, ''));
    if (product) {
      return { kind: 'found', product, priceOverridePaise: sp.pricePaise };
    }
  }

  // 4. weight-embedded in-store EAN-13 (prefix 2, spec §4.3)
  const ean = decodeInStoreEan13(code);
  if (ean) {
    const product = findBySkuDigits(await activeProducts(), ean.skuNumber);
    if (product) {
      return { kind: 'found', product, weightGrams: ean.weightGrams };
    }
  }

  return { kind: 'unknown' };
}
