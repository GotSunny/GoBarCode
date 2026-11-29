import type { Paise } from './types';

/** Format paise -> "₹1,234.50" (display only; NEVER for math) */
export function formatPaise(p: Paise): string {
  const rupees = p / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Format paise -> "1234.50" (no symbol, for QR amount / inputs) */
export function paiseToDecimalString(p: Paise): string {
  return (p / 100).toFixed(2);
}

/** Parse a rupee amount string like "62", "62.5", "1,234.50" -> paise integer */
export function parseRupeesToPaise(input: string): Paise | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d*\.?\d{0,2}$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

/** Round to nearest rupee (half-up) */
export function roundToRupee(p: Paise): Paise {
  return Math.round(p / 100) * 100;
}

/** Quantity display: 750 g -> "750 g", 1000 g -> "1 kg" */
export function formatQty(qtyBase: number, baseUnit: string): string {
  if (baseUnit === 'g') {
    if (qtyBase >= 1000 && qtyBase % 1000 === 0) return `${qtyBase / 1000} kg`;
    if (qtyBase > 1000) return `${(qtyBase / 1000).toFixed(3).replace(/\.?0+$/, '')} kg`;
    return `${qtyBase} g`;
  }
  if (baseUnit === 'ml') {
    if (qtyBase >= 1000 && qtyBase % 1000 === 0) return `${qtyBase / 1000} L`;
    if (qtyBase > 1000) return `${(qtyBase / 1000).toFixed(3).replace(/\.?0+$/, '')} L`;
    return `${qtyBase} ml`;
  }
  if (baseUnit === 'cm') {
    if (qtyBase >= 100 && qtyBase % 100 === 0) return `${qtyBase / 100} m`;
    if (qtyBase > 100) return `${(qtyBase / 100).toFixed(2).replace(/\.?0+$/, '')} m`;
    return `${qtyBase} cm`;
  }
  return `${qtyBase} pc`;
}

/** Price basis display: per_kg -> "₹120.00/kg" */
export function formatBasisPrice(price: Paise, basis: string): string {
  switch (basis) {
    case 'per_kg':
      return `${formatPaise(price)}/kg`;
    case 'per_100g':
      return `${formatPaise(price)}/100g`;
    case 'per_litre':
      return `${formatPaise(price)}/L`;
    case 'per_metre':
      return `${formatPaise(price)}/m`;
    default:
      return `${formatPaise(price)}/pc`;
  }
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ' ' + ONES[o] : ''}`;
}

/** Indian numbering: crore / lakh / thousand / hundred */
export function rupeesToWords(p: Paise): string {
  const rupees = Math.floor(p / 100);
  const paisePart = p % 100;
  if (rupees === 0 && paisePart === 0) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const hundred = Math.floor((rupees % 1000) / 100);
  const rest = rupees % 100;
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));
  let out = `${parts.join(' ')} Rupees`;
  if (paisePart) out += ` and ${twoDigits(paisePart)} Paise`;
  return `${out} Only`;
}
