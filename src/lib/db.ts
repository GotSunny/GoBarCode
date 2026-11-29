// Local-first data layer — Dexie (IndexedDB). Spec §6.2 / §7.2:
// "Local DB is the source of truth for selling. Never block a sale on the network."
// Writes go: IndexedDB -> syncQueue -> (Phase 2) Supabase.
import Dexie, { type Table, type Transaction } from 'dexie';
import type { Product, Sale, StoreSettings, StockMovement, SyncQueueItem } from './types';
import { skuFromSeq } from './barcode';

export interface BarcodeRow {
  code: string; // primary key, unique across products
  productId: string;
}

export interface CounterRow {
  key: string; // 'sku' | 'invoice'
  value: number;
}

export class ScanBillDB extends Dexie {
  products!: Table<Product, string>;
  barcodes!: Table<BarcodeRow, string>;
  sales!: Table<Sale, string>;
  stockMovements!: Table<StockMovement, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  counters!: Table<CounterRow, string>;

  constructor() {
    super('scanbill');
    this.version(1).stores({
      products: 'id, sku, name, category, isActive, updatedAt',
      barcodes: 'code, productId',
      sales: 'id, invoiceNo, createdAt, status',
      stockMovements: 'id, productId, refId, createdAt',
      settings: 'key',
      syncQueue: 'id, entity, createdAt',
      counters: 'key',
    });
  }
}

export const db = new ScanBillDB();

export const DEFAULT_SETTINGS: StoreSettings = {
  key: 'store',
  storeName: 'Volcos Store',
  address: '',
  phone: '',
  gstin: '',
  upiId: 'volcos@axl', // spec G5 — configurable in Settings, ships pre-filled
  upiPayeeName: 'Volcos Store',
  invoicePrefix: 'INV',
  taxInclusive: true,
  beepOn: true,
  managerPin: '1234',
  overrideThresholdPaise: 5000, // ₹50
  managerOverridePercent: 10,
  updatedAt: new Date().toISOString(),
};

export async function getSettings(): Promise<StoreSettings> {
  const row = await db.settings.get('store');
  if (!row) {
    await db.settings.put({ key: 'store', value: DEFAULT_SETTINGS });
    return DEFAULT_SETTINGS;
  }
  return row.value as StoreSettings;
}

export async function saveSettings(s: StoreSettings): Promise<void> {
  await db.settings.put({ key: 'store', value: { ...s, updatedAt: new Date().toISOString() } });
  await enqueueSync('settings', 'upsert', s);
}

/** Gap-free local counters, incremented inside the same transaction that consumes them */
export async function nextSeq(key: 'sku' | 'invoice', tx?: Transaction): Promise<number> {
  const counters = tx ? tx.table('counters') : db.counters;
  const row = await counters.get(key);
  const next = (row?.value ?? 0) + 1;
  await counters.put({ key, value: next });
  return next;
}

export async function nextSku(tx?: Transaction): Promise<string> {
  return skuFromSeq(await nextSeq('sku', tx));
}

export async function enqueueSync(
  entity: SyncQueueItem['entity'],
  op: SyncQueueItem['op'],
  payload: unknown
): Promise<void> {
  await db.syncQueue.add({
    id: crypto.randomUUID(),
    entity,
    op,
    payloadJson: JSON.stringify(payload),
    createdAt: new Date().toISOString(),
  });
}

export interface SyncStatus {
  pending: number;
  state: 'local-only' | 'error';
  message: string;
}

/**
 * Phase 2 stub — Supabase is not wired yet. Everything stays local; the queue is
 * preserved so a future sync client can drain it without data loss.
 */
export async function syncNow(): Promise<SyncStatus> {
  const pending = await db.syncQueue.count();
  return {
    pending,
    state: 'local-only',
    message: 'Cloud sync starts in Phase 2 (Supabase). Data is stored safely on this device.',
  };
}
