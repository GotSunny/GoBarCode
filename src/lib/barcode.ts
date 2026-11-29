// Custom barcode utilities — spec §4.3 / §15.3
// Code-128 rendered as SVG via bwip-js (vector, always crisp).
import bwipjs from 'bwip-js/browser';
import type { BarcodeEncodeMode } from './types';

export const SKU_PREFIX = 'CV-';

/** Next SKU from a numeric sequence: CV-000124 */
export function skuFromSeq(seq: number): string {
  return `${SKU_PREFIX}${String(seq).padStart(6, '0')}`;
}

export function isScanBillSku(code: string): boolean {
  return code.toUpperCase().startsWith(SKU_PREFIX);
}

/** Encode-mode payload per spec §4.3 table */
export function encodePayload(mode: BarcodeEncodeMode, sku: string, pricePaise: number, weightGrams?: number): {
  payload: string;
  symbology: 'code128' | 'ean13';
  warning?: string;
} {
  switch (mode) {
    case 'sku_only':
      return { payload: sku.replace('-', ''), symbology: 'code128' };
    case 'sku_price':
      return {
        payload: `${sku.replace('-', '')}|${pricePaise}`,
        symbology: 'code128',
        warning: 'Price is locked inside the label. Changing the price later requires reprinting.',
      };
    case 'ean13_weight': {
      const digits = ean13WeightEmbedded(sku, weightGrams ?? 0);
      return {
        payload: digits,
        symbology: 'ean13',
        warning: 'Weight-embedded EAN-13: valid only for pre-weighed packs of the same weight.',
      };
    }
  }
}

/**
 * EAN-13 in-store (prefix 2) weight-embedded code, spec §4.3:
 *   2 + 6-digit SKU number + 5-digit weight in grams + GS1 check digit.
 * Example: SKU CV-000124 @ 1234 g -> 2 000124 01234 ( + check) = "200012401234C"
 */
export function ean13WeightEmbedded(sku: string, weightGrams: number): string {
  const num = sku.replace(/\D/g, '').padStart(6, '0').slice(-6);
  const w = Math.max(0, Math.min(99999, Math.round(weightGrams)));
  const data = `2${num}${String(w).padStart(5, '0')}`; // 12 digits
  return data + ean13CheckDigit(data);
}

export function ean13CheckDigit(digits12: string): string {
  const d = digits12.split('').map(Number);
  const sum = d.reduce((acc, n, i) => acc + n * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

/** Try to decode a 13-digit in-store EAN: prefix 2 -> {skuNumber, weightGrams} */
export function decodeInStoreEan13(code: string): { skuNumber: string; weightGrams: number } | null {
  if (!/^\d{13}$/.test(code) || !code.startsWith('2')) return null;
  const d = code.split('').map(Number);
  const sum = d.slice(0, 12).reduce((acc, n, i) => acc + n * (i % 2 === 0 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== d[12]) return null; // bad check digit
  return { skuNumber: code.slice(1, 7), weightGrams: parseInt(code.slice(7, 12), 10) };
}

/** Render a barcode to an SVG string (client-side, vector).
 *
 *  `fluid: true` keeps only the viewBox (no fixed width/height) so CSS can stretch
 *  the barcode to fill a container — used by the fullscreen "Show to camera" mode.
 */
export function barcodeToSvg(
  payload: string,
  symbology: 'code128' | 'ean13',
  opts?: { height?: number; scale?: number; fluid?: boolean; padding?: number }
): string {
  // NOTE: bwip-js validates option types strictly — never pass undefined keys.
  const svg = bwipjs.toSVG({
    bcid: symbology === 'ean13' ? 'ean13' : 'code128',
    text: payload,
    height: opts?.height ?? 12,
    scale: opts?.scale ?? 3,
    includetext: true,
    textxalign: 'center',
    textsize: 10,
    // quiet zone handled by the surrounding label card (spec: >= 10x module width visual margin)
    padding: opts?.padding ?? 8,
  });
  if (opts?.fluid) return svg;
  // bwip-js emits only a viewBox; inject width/height so the SVG has an intrinsic
  // size (otherwise it collapses to 0 inside flex/shrink-to-fit containers).
  const vb = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  if (vb) {
    return svg.replace('<svg ', `<svg width="${vb[1]}" height="${vb[2]}" `);
  }
  return svg;
}

/** Split "SKU|pricePaise" price-embedded payload */
export function decodeSkuPricePayload(code: string): { sku: string; pricePaise: number } | null {
  if (!code.includes('|')) return null;
  const [sku, price] = code.split('|');
  const p = parseInt(price, 10);
  if (!Number.isFinite(p)) return null;
  return { sku: sku.replace(/^CV/, 'CV-'), pricePaise: p };
}

export const LABEL_SIZES: Record<string, { w: number; h: number; perPage: number; cols: number; rows: number }> = {
  '38x25': { w: 38, h: 25, perPage: 24, cols: 5, rows: 13 }, // computed below for A4
  '50x30': { w: 50, h: 30, perPage: 20, cols: 4, rows: 9 },
  '40x30': { w: 40, h: 30, perPage: 24, cols: 5, rows: 9 },
};

// A4 = 210 x 297 mm. Grid computed for a 6 mm page margin.
// 38x25 -> 5 cols x 10 rows = 50/page ; 40x30 -> 4 cols x 9 rows = 36/page ; 50x30 -> 3 cols x 9 rows = 27/page
export function labelGrid(sizeMm: string): { cols: number; rows: number; perPage: number } {
  const { w, h } = LABEL_SIZES[sizeMm];
  const cols = Math.max(1, Math.floor((210 - 12) / w));
  const rows = Math.max(1, Math.floor((297 - 12) / h));
  return { cols, rows, perPage: cols * rows };
}
