// UPI intent builder — spec §4.6.3 / §15.1
// The QR is a payment REQUEST only: it can never auto-verify a payment without a
// gateway (Razorpay/Cashfree/PhonePe webhooks, Phase 2). v1 = manual confirmation.
import type { Paise } from './types';

export const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidUpiId(pa: string): boolean {
  return UPI_ID_REGEX.test(pa.trim());
}

export interface BuildUpiUriOpts {
  pa: string; // volcos@axl
  pn: string; // payee name shown in the payer's UPI app
  amountPaise: Paise; // integer paise, must be > 0
  note: string; // tn, max 50 chars
  ref: string; // tr, alphanumeric max 35, unique per bill
}

/**
 * Build `upi://pay?...` deep link exactly per NPCI rules used by GPay / PhonePe / Paytm.
 * Throws on invalid UPI ID or non-positive amount so a bad QR can never be shown.
 */
export function buildUpiUri(opts: BuildUpiUriOpts): string {
  const pa = opts.pa.trim();
  if (!isValidUpiId(pa)) {
    throw new Error(`Invalid UPI ID: "${opts.pa}"`);
  }
  if (!Number.isInteger(opts.amountPaise) || opts.amountPaise <= 0) {
    throw new Error(`Invalid amount (paise): ${opts.amountPaise}`);
  }
  const am = (opts.amountPaise / 100).toFixed(2); // always 2 decimals
  const tr = opts.ref.replace(/[^a-zA-Z0-9]/g, '').slice(0, 35);
  if (!tr) throw new Error('Empty transaction ref');

  const q = new URLSearchParams({
    pa,
    pn: opts.pn, // URLSearchParams encodes pn and tn
    am,
    cu: 'INR',
    tn: opts.note.slice(0, 50),
    tr,
  });
  return `upi://pay?${q.toString()}`;
}

/** Parse a UPI URI back to fields (used to show a plain-text fallback of the QR content) */
export function parseUpiUri(uri: string): Record<string, string> {
  const out: Record<string, string> = {};
  const qIndex = uri.indexOf('?');
  if (qIndex < 0) return out;
  for (const [k, v] of new URLSearchParams(uri.slice(qIndex + 1))) {
    out[k] = v;
  }
  return out;
}

/**
 * Render the UPI QR as a PNG data URL.
 * Error correction M, 512 px, 4-module quiet zone — scannable by GPay/PhonePe/Paytm.
 * Client-side only (uses the `qrcode` canvas pipeline).
 */
export async function renderUpiQrDataUrl(uri: string): Promise<string> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(uri, {
    errorCorrectionLevel: 'M',
    width: 512,
    margin: 4,
    color: { dark: '#1C1917', light: '#FFFFFF' },
  });
}

/** Deep links that open the customer's own UPI app (same-phone payment) */
export function upiAppLinks(uri: string) {
  return [
    { label: 'GPay', href: `googlepay://upi?${uri.split('?')[1] ?? ''}`, alt: uri },
    { label: 'PhonePe', href: `phonepe://pay?${uri.split('?')[1] ?? ''}`, alt: uri },
    { label: 'Paytm', href: `paytmmp://pay?${uri.split('?')[1] ?? ''}`, alt: uri },
  ];
}

/** WhatsApp share: bill link text + UPI intent (customer pays from their own phone) */
export function whatsappShareText(opts: {
  storeName: string;
  invoiceNo: string;
  amountPaise: Paise;
  upiId: string;
}): string {
  const amount = (opts.amountPaise / 100).toFixed(2);
  return encodeURIComponent(
    `${opts.storeName}: Bill ${opts.invoiceNo} — pay ₹${amount} via UPI to ${opts.upiId}`
  );
}
