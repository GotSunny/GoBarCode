// POS client state — Zustand. Cart draft auto-persists to localStorage (crash-safe,
// spec §4.4); products/sales/settings live in IndexedDB (Dexie).
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { CartLine, Product, Sale, StoreSettings, Paise } from '@/lib/types';
import { computeLineTotal } from '@/lib/sale';
import { DEFAULT_SETTINGS } from '@/lib/db';

export type View =
  | 'scan'
  | 'cart'
  | 'payment'
  | 'receipt'
  | 'products'
  | 'wizard'
  | 'reports'
  | 'settings';

interface PosState {
  view: View;
  cart: CartLine[];
  billDiscountPaise: Paise;
  lastSale: Sale | null;
  settings: StoreSettings;
  editingProductId: string | null;
  pendingBarcode: string | null; // scanned code waiting to be attached to a new product
  // actions
  navigate: (v: View) => void;
  addLine: (product: Product, qtyBase: number, priceOverride?: Paise) => void;
  addAdHocLine: (name: string, pricePaise: Paise, taxRate?: number) => void;
  setLineQty: (lineId: string, qtyBase: number) => void;
  incrementLine: (lineId: string, deltaBase: number) => void;
  removeLine: (lineId: string) => void;
  setBillDiscount: (p: Paise) => void;
  clearCart: () => void;
  setLastSale: (s: Sale | null) => void;
  setSettings: (s: StoreSettings) => void;
  setEditingProduct: (id: string | null) => void;
  setPendingBarcode: (code: string | null) => void;
}

function makeLine(product: Product, qtyBase: number, priceOverride?: Paise): CartLine {
  const unitPrice = priceOverride ?? product.price;
  return {
    id: crypto.randomUUID(),
    productId: product.id,
    nameSnapshot: product.name,
    barcodeSnapshot: product.barcodes[0],
    quantityBase: qtyBase,
    baseUnit: product.baseUnit,
    priceBasis: product.priceBasis,
    unitPrice,
    taxRate: product.taxRate,
    lineTotal: computeLineTotal({
      id: '',
      productId: product.id,
      nameSnapshot: product.name,
      quantityBase: qtyBase,
      baseUnit: product.baseUnit,
      priceBasis: product.priceBasis,
      unitPrice,
      taxRate: product.taxRate,
      lineTotal: 0,
    }),
    isAdHoc: false,
  };
}

const DEVICE_KEY = 'scanbill-device-id';

/** Stable per-device id (used in audit rows + future multi-device invoice series) */
export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  let id = window.localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `DEV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    window.localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

// skipHydration: rehydrated manually in AppShell useEffect to avoid SSR mismatch
export const usePos = create<PosState>()(
  persist(
    (set) => ({
      view: 'scan',
      cart: [],
      billDiscountPaise: 0,
      lastSale: null,
      settings: DEFAULT_SETTINGS,
      editingProductId: null,
      pendingBarcode: null,
      navigate: (v) => set({ view: v }),
      addLine: (product, qtyBase, priceOverride) =>
        set((state) => {
          // same piece-priced product at same price merges into one line; loose/weighted always a new line
          const idx = state.cart.findIndex(
            (l) =>
              l.productId === product.id &&
              product.unitType === 'piece' &&
              l.unitPrice === (priceOverride ?? product.price)
          );
          if (idx >= 0) {
            const cart = [...state.cart];
            const merged = { ...cart[idx] };
            merged.quantityBase += qtyBase;
            merged.lineTotal = computeLineTotal(merged);
            cart[idx] = merged;
            return { cart };
          }
          return { cart: [...state.cart, makeLine(product, qtyBase, priceOverride)] };
        }),
      addAdHocLine: (name, pricePaise, taxRate = 0) =>
        set((state) => ({
          cart: [
            ...state.cart,
            {
              id: crypto.randomUUID(),
              productId: '',
              nameSnapshot: name,
              quantityBase: 1,
              baseUnit: 'pc',
              priceBasis: 'per_piece',
              unitPrice: pricePaise,
              taxRate,
              lineTotal: pricePaise,
              isAdHoc: true,
            },
          ],
        })),
      setLineQty: (lineId, qtyBase) =>
        set((state) => {
          if (qtyBase <= 0) return { cart: state.cart.filter((l) => l.id !== lineId) };
          return {
            cart: state.cart.map((l) => {
              if (l.id !== lineId) return l;
              const next = { ...l, quantityBase: qtyBase };
              next.lineTotal = computeLineTotal(next);
              return next;
            }),
          };
        }),
      incrementLine: (lineId, deltaBase) =>
        set((state) => ({
          cart: state.cart.map((l) => {
            if (l.id !== lineId) return l;
            const next = { ...l, quantityBase: Math.max(0, l.quantityBase + deltaBase) };
            next.lineTotal = computeLineTotal(next);
            return next;
          }),
        })),
      removeLine: (lineId) => set((state) => ({ cart: state.cart.filter((l) => l.id !== lineId) })),
      setBillDiscount: (p) => set({ billDiscountPaise: Math.max(0, p) }),
      clearCart: () => set({ cart: [], billDiscountPaise: 0 }),
      setLastSale: (s) => set({ lastSale: s }),
      setSettings: (s) => set({ settings: s }),
      setEditingProduct: (id) => set({ editingProductId: id }),
      setPendingBarcode: (code) => set({ pendingBarcode: code }),
    }),
    {
      name: 'scanbill-draft',
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (state) => ({
        cart: state.cart,
        billDiscountPaise: state.billDiscountPaise,
      }),
    }
  )
);

/** Cart totals (pure helper used across views) */
export function cartTotals(cart: CartLine[], discount: Paise) {
  const subtotal = cart.reduce((a, l) => a + l.lineTotal, 0);
  const clamped = Math.max(0, Math.min(discount, subtotal));
  const discounted = subtotal - clamped;
  const roundOff = Math.round(discounted / 100) * 100 - discounted;
  return {
    subtotal,
    discount: clamped,
    discounted,
    roundOff,
    payable: discounted + roundOff,
  };
}
