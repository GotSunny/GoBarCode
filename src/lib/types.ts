// ScanBill — domain types (money is ALWAYS integer paise: 1 rupee = 100 paise)
export type Paise = number;

export type UnitType = 'piece' | 'weight' | 'volume' | 'length';
export type BaseUnit = 'pc' | 'g' | 'ml' | 'cm';
export type PriceBasis = 'per_piece' | 'per_kg' | 'per_100g' | 'per_litre' | 'per_metre';

export interface Product {
  id: string;
  name: string;
  shortName?: string;
  sku: string; // unique, e.g. CV-000001
  barcodes: string[]; // unique across products
  category?: string;
  unitType: UnitType;
  baseUnit: BaseUnit;
  priceBasis: PriceBasis;
  price: Paise;
  mrp?: Paise;
  cost?: Paise;
  taxRate: 0 | 5 | 12 | 18;
  hsnCode?: string;
  stockQty?: number | null; // in baseUnit; null/undefined = untracked
  lowStockAt?: number;
  isLoose: boolean; // true -> always ask weight/qty
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartLine {
  id: string;
  productId: string;
  nameSnapshot: string;
  barcodeSnapshot?: string;
  quantityBase: number; // 750 (g), 2 (pc)
  baseUnit: BaseUnit;
  priceBasis: PriceBasis;
  unitPrice: Paise; // price per basis (per kg / per pc / per 100g...)
  taxRate: number;
  lineTotal: Paise; // computed in paise
  isAdHoc?: boolean;
}

export type SaleStatus = 'draft' | 'held' | 'paid' | 'void';
export type PaymentMethod = 'cash' | 'upi';
export type PaymentStatus = 'pending' | 'paid' | 'failed';

export interface Payment {
  id: string;
  method: PaymentMethod;
  amount: Paise;
  tendered?: Paise; // cash only
  changeDue?: Paise; // cash only
  upiRef?: string; // UTR / txn ref
  upiUri?: string; // the exact UPI intent string shown as QR
  status: PaymentStatus;
  provider: 'manual'; // gateway providers come in Phase 2
  paidAt: string;
}

export interface BillTotals {
  subtotal: Paise;
  billDiscount: Paise;
  taxableTotal: Paise; // subtotal - discount
  taxTotal: Paise; // included GST portion
  roundOff: Paise;
  payable: Paise;
  itemCount: number;
}

export interface TotalOverride {
  before: Paise;
  after: Paise;
  reason: string;
  at: string;
}

export interface Sale {
  id: string;
  invoiceNo: string; // INV-26-000001
  status: SaleStatus;
  lines: CartLine[];
  totals: BillTotals;
  originalPayable: Paise; // before manual override
  payable: Paise; // final
  override?: TotalOverride;
  payments: Payment[];
  storeNameSnapshot: string;
  upiIdSnapshot?: string;
  cashierId: string;
  createdAt: string;
  syncedAt?: string | null;
}

export interface StockMovement {
  id: string;
  productId: string;
  qtyBase: number; // + in, - out
  type: 'sale' | 'return' | 'purchase' | 'adjustment';
  refId?: string; // sale id
  createdAt: string;
}

export interface StoreSettings {
  key: 'store';
  storeName: string;
  address?: string;
  phone?: string;
  gstin?: string;
  upiId: string; // default volcos@axl
  upiPayeeName: string; // pn shown in UPI apps
  invoicePrefix: string; // INV
  taxInclusive: boolean; // default true for Indian retail
  beepOn: boolean;
  managerPin: string; // 4-6 digits, for overrides above threshold
  overrideThresholdPaise: Paise; // decreases above this need manager PIN
  managerOverridePercent: number; // ...or above this % of bill
  updatedAt: string;
}

export interface SyncQueueItem {
  id: string;
  entity: 'product' | 'sale' | 'settings' | 'barcode';
  op: 'upsert' | 'delete';
  payloadJson: string;
  createdAt: string;
}

// Custom barcode wizard types
export type BarcodeEncodeMode = 'sku_only' | 'sku_price' | 'ean13_weight';

export interface LabelOptions {
  sizeMm: '38x25' | '50x30' | '40x30';
  showName: boolean;
  showPrice: boolean;
  showUnit: boolean;
  showDate: boolean;
  showStore: boolean;
  copies: number;
}
