// Sale engine — totals, gap-free invoice numbers, stock deduction.
// Spec §7.3: tax on the discounted amount, round-off once at bill level, integer paise only.
import type { CartLine, BillTotals, Paise, Payment, Sale, StoreSettings, TotalOverride } from './types';
import { lineTotalPaise, taxPortionInclusive } from './pricing';
import { roundToRupee } from './money';
import { db, nextSeq, enqueueSync, getSettings } from './db';

export function computeLineTotal(line: CartLine): Paise {
  return lineTotalPaise(line.unitPrice, line.quantityBase, line.priceBasis);
}

export function computeTotals(
  lines: CartLine[],
  billDiscount: Paise,
  taxInclusive: boolean
): BillTotals {
  const subtotal = lines.reduce((acc, l) => acc + computeLineTotal(l), 0);
  const clampedDiscount = Math.max(0, Math.min(billDiscount, subtotal));
  const discounted = subtotal - clampedDiscount;

  let taxTotal: Paise;
  if (taxInclusive) {
    // Tax is inside the price: scale each line's included tax proportionally to the discount, one rounding at the end
    const fullTax = lines.reduce((acc, l) => acc + taxPortionInclusive(computeLineTotal(l), l.taxRate), 0);
    taxTotal = subtotal > 0 ? Math.round((fullTax * discounted) / subtotal) : 0;
  } else {
    taxTotal = lines.reduce((acc, l) => acc + Math.round((computeLineTotal(l) * l.taxRate) / 100), 0);
  }

  const roundOff = roundToRupee(discounted) - discounted;
  const payable = discounted + roundOff;

  return {
    subtotal,
    billDiscount: clampedDiscount,
    taxableTotal: discounted,
    taxTotal,
    roundOff,
    payable,
    itemCount: lines.length,
  };
}

/** UPI transaction ref: invoice number stripped to alphanumerics, <=35 chars (spec §4.6.3) */
export function refFromInvoice(invoiceNo: string): string {
  return invoiceNo.replace(/[^a-zA-Z0-9]/g, '').slice(0, 35);
}

export interface FinalizeOpts {
  lines: CartLine[];
  billDiscount: Paise;
  payments: Payment[];
  override?: TotalOverride;
  originalPayable?: Paise;
  settings: StoreSettings;
  deviceId: string;
  reservedInvoiceNo?: string; // allocated when the payment screen opened (so the QR's tr = real bill no)
}

export function formatInvoiceNo(prefix: string, seq: number): string {
  const yy = String(new Date().getFullYear()).slice(-2);
  return `${prefix}-${yy}-${String(seq).padStart(5, '0')}`;
}

/** Reserve the next invoice number (counter +1). Used so the UPI QR can embed the real bill ref. */
export async function reserveInvoiceNo(settings: StoreSettings): Promise<string> {
  return db.transaction('rw', db.counters, async (tx) => {
    const seq = await nextSeq('invoice', tx);
    return formatInvoiceNo(settings.invoicePrefix, seq);
  });
}

/**
 * Finalize a sale in ONE Dexie transaction: invoice number -> sale row -> stock
 * deduction -> stock movements -> sync queue. Gap-free numbering even offline.
 */
export async function finalizeSale(opts: FinalizeOpts): Promise<Sale> {
  const { lines, billDiscount, payments, override, settings } = opts;
  if (lines.length === 0) throw new Error('Cart is empty');
  const totals = computeTotals(lines, billDiscount, settings.taxInclusive);
  const payable = override ? override.after : totals.payable;

  const now = new Date().toISOString();
  const saleId = crypto.randomUUID();
  const deviceId = opts.deviceId;

  const sale = await db.transaction('rw', db.sales, db.counters, db.products, db.stockMovements, db.syncQueue, async (tx) => {
    const invoiceNo =
      opts.reservedInvoiceNo ?? formatInvoiceNo(settings.invoicePrefix, await nextSeq('invoice', tx));

    const saleRow: Sale = {
      id: saleId,
      invoiceNo,
      status: 'paid',
      lines,
      totals,
      originalPayable: opts.originalPayable ?? totals.payable,
      payable,
      override,
      payments,
      storeNameSnapshot: settings.storeName,
      upiIdSnapshot: settings.upiId,
      cashierId: 'owner',
      createdAt: now,
      syncedAt: null,
    };
    await tx.table('sales').put(saleRow);

    // Deduct tracked stock + write movements
    for (const line of lines) {
      if (!line.productId || line.isAdHoc) continue;
      const product = await tx.table('products').get(line.productId);
      if (!product || product.stockQty === null || product.stockQty === undefined) continue;
      const newQty = product.stockQty - line.quantityBase;
      await tx.table('products').update(line.productId, { stockQty: newQty, updatedAt: now });
      await tx.table('stockMovements').add({
        id: crypto.randomUUID(),
        productId: line.productId,
        qtyBase: -line.quantityBase,
        type: 'sale',
        refId: saleId,
        createdAt: now,
      });
    }

    await tx.table('syncQueue').add({
      id: crypto.randomUUID(),
      entity: 'sale',
      op: 'upsert',
      payloadJson: JSON.stringify(saleRow),
      createdAt: now,
    });
    return saleRow;
  });

  return sale;
}

/** Day book: all paid bills of a local calendar day (yyyy-mm-dd, device timezone) */
export async function dayBook(dateLocal: string): Promise<Sale[]> {
  const all = await db.sales.toArray();
  return all
    .filter((s) => s.status === 'paid' && localDateOf(s.createdAt) === dateLocal)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function localDateOf(iso: string): string {
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function todayLocalISO(): string {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export async function settingsForSale(): Promise<StoreSettings> {
  return getSettings();
}
