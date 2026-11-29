import type { PriceBasis, Paise } from './types';

// Pricing engine — all math in integer paise, rounding HALF-UP at the line level only.
// lineTotal = round(unitPrice * qtyBase / basisFactor)

export const BASIS_FACTOR: Record<PriceBasis, number> = {
  per_piece: 1,
  per_kg: 1000, // price per 1000 g
  per_100g: 100, // price per 100 g
  per_litre: 1000, // price per 1000 ml
  per_metre: 100, // price per 100 cm
};

export function lineTotalPaise(unitPrice: Paise, qtyBase: number, basis: PriceBasis): Paise {
  return Math.round((unitPrice * qtyBase) / BASIS_FACTOR[basis]);
}

/** GST inclusive: tax portion of an amount at rate R% = amount * R / (100 + R), half-up in paise */
export function taxPortionInclusive(amount: Paise, ratePercent: number): Paise {
  return Math.round((amount * ratePercent) / (100 + ratePercent));
}

/** GST exclusive: tax on top of taxable amount */
export function taxAmountExclusive(amount: Paise, ratePercent: number): Paise {
  return Math.round((amount * ratePercent) / 100);
}

export function priceBasisLabel(basis: PriceBasis): string {
  switch (basis) {
    case 'per_kg':
      return 'Per kg / किलो';
    case 'per_100g':
      return 'Per 100 g / 100 ग्राम';
    case 'per_litre':
      return 'Per litre / लीटर';
    case 'per_metre':
      return 'Per metre / मीटर';
    default:
      return 'Per piece / प्रति पीस';
  }
}
