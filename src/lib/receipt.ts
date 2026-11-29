// A4 PDF invoice — generated on-device with jsPDF + autotable (no server, spec §4.7B)
import type { Sale, StoreSettings } from './types';
import { formatPaise, rupeesToWords } from './money';
import { taxPortionInclusive } from './pricing';

export function gstBreakup(sale: Sale) {
  // Inclusive prices: taxable = line - included tax; CGST = SGST = rate/2
  const byRate = new Map<number, { taxable: number; tax: number }>();
  for (const line of sale.lines) {
    const lineTotal = line.lineTotal;
    const included = taxPortionInclusive(lineTotal, line.taxRate);
    const taxable = lineTotal - included;
    const bucket = byRate.get(line.taxRate) ?? { taxable: 0, tax: 0 };
    bucket.taxable += taxable;
    bucket.tax += included;
    byRate.set(line.taxRate, bucket);
  }
  // Scale proportionally if a bill discount was applied (keeps invoice consistent, spec §4.5.8)
  const scale = sale.totals.subtotal > 0 ? sale.totals.taxableTotal / sale.totals.subtotal : 1;
  return [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, v]) => {
      const tax = Math.round(v.tax * scale);
      return {
        rate,
        taxablePaise: Math.round(v.taxable * scale),
        cgstPaise: Math.round(tax / 2),
        sgstPaise: tax - Math.round(tax / 2),
      };
    });
}

export async function generateInvoicePdf(sale: Sale, settings: StoreSettings): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const money = (p: number) => (p / 100).toFixed(2);

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(settings.storeName || 'ScanBill Store', pageW / 2, 18, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const addrLine = [settings.address, settings.phone].filter(Boolean).join('  ·  ');
  if (addrLine) doc.text(addrLine, pageW / 2, 24, { align: 'center' });
  if (settings.gstin) doc.text(`GSTIN: ${settings.gstin}`, pageW / 2, 29, { align: 'center' });
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('TAX INVOICE / कर चालान', pageW / 2, 37, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Invoice: ${sale.invoiceNo}`, 14, 46);
  doc.text(`Date: ${new Date(sale.createdAt).toLocaleString('en-IN')}`, 14, 51);

  // Items
  autoTable(doc, {
    startY: 56,
    head: [['#', 'Item / वस्तु', 'Qty', 'Rate', 'Amount']],
    body: sale.lines.map((l, i) => [
      String(i + 1),
      l.nameSnapshot,
      l.baseUnit === 'pc' ? String(l.quantityBase) : `${l.quantityBase} ${l.baseUnit}`,
      money(l.unitPrice),
      money(l.lineTotal),
    ]),
    styles: { fontSize: 9, halign: 'left' },
    columnStyles: { 0: { cellWidth: 8 }, 2: { halign: 'right', cellWidth: 22 }, 3: { halign: 'right', cellWidth: 24 }, 4: { halign: 'right', cellWidth: 26 } },
    headStyles: { fillColor: [193, 85, 43] },
  });

  // Totals
  type Doc = { lastAutoTable: { finalY: number } };
  let y = (doc as unknown as Doc).lastAutoTable.finalY + 6;
  doc.setFontSize(9);
  const rows: Array<[string, string]> = [
    ['Subtotal', money(sale.totals.subtotal)],
  ];
  if (sale.totals.billDiscount > 0) rows.push(['Discount', `- ${money(sale.totals.billDiscount)}`]);
  rows.push(['Round off', money(sale.totals.roundOff)]);
  rows.push(['GRAND TOTAL / कुल', money(sale.payable)]);
  for (const [label, value] of rows) {
    const bold = label.startsWith('GRAND');
    if (bold) doc.setFont('helvetica', 'bold');
    doc.text(label, 120, y, { align: 'left' });
    doc.text(`Rs. ${value}`, 196, y, { align: 'right' });
    if (bold) doc.setFont('helvetica', 'normal');
    y += 5.5;
  }

  // Override note (merchant copy, spec §4.5.7)
  if (sale.override) {
    y += 2;
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(
      `Total manually edited: Rs.${money(sale.override.before)} -> Rs.${money(sale.override.after)} (${sale.override.reason}) at ${new Date(sale.override.at).toLocaleString('en-IN')}`,
      14,
      y
    );
    doc.setTextColor(0);
    doc.setFontSize(9);
    y += 5;
  }

  // GST breakup table
  y += 4;
  autoTable(doc, {
    startY: y,
    head: [['Rate', 'Taxable', 'CGST', 'SGST', 'Total tax']],
    body: gstBreakup(sale).map((r) => [
      `${r.rate}%`,
      money(r.taxablePaise),
      `${money(r.cgstPaise)} @${r.rate / 2}%`,
      `${money(r.sgstPaise)} @${r.rate / 2}%`,
      money(r.cgstPaise + r.sgstPaise),
    ]),
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [240, 234, 224], textColor: [60, 50, 40] },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
  });
  y = (doc as unknown as Doc).lastAutoTable.finalY + 6;

  // Amount in words + payment
  doc.setFontSize(9);
  doc.text(`Amount in words: ${rupeesToWords(sale.payable)}`, 14, y, { maxWidth: pageW - 28 });
  y += 8;
  const payLines = sale.payments
    .map((p) => {
      const bits = [`Paid via ${p.method.toUpperCase()}: Rs.${money(p.amount)}`];
      if (p.method === 'cash' && p.changeDue) bits.push(` (tendered Rs.${money(p.tendered ?? 0)}, change Rs.${money(p.changeDue)})`);
      if (p.upiRef) bits.push(` UTR: ${p.upiRef}`);
      return bits.join('');
    })
    .join(' | ');
  doc.text(payLines || 'Unpaid', 14, y);

  // Footer
  doc.setFontSize(8);
  doc.setTextColor(120);
  doc.text('This is a computer-generated bill (not a GST filing document).', pageW / 2, 285, { align: 'center' });
  if (settings.upiId) doc.text(`UPI: ${settings.upiId}`, pageW / 2, 290, { align: 'center' });

  return doc.output('blob');
}

/** Trigger a client-side download of the PDF blob */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
