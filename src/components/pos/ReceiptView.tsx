'use client';

// Success + receipt — spec §4.6.4 / §4.7: thermal 58 mm print, A4 PDF with GST breakup,
// share, new bill.
import { useState } from 'react';
import { usePos } from '@/store/pos';
import { formatPaise, formatQty, rupeesToWords } from '@/lib/money';
import { generateInvoicePdf, downloadBlob, gstBreakup } from '@/lib/receipt';
import { L } from '@/lib/i18n';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Printer, FileDown, Share2, Plus, Loader2 } from 'lucide-react';

export default function ReceiptView() {
  const sale = usePos((s) => s.lastSale);
  const settings = usePos((s) => s.settings);
  const navigate = usePos((s) => s.navigate);
  const [pdfBusy, setPdfBusy] = useState(false);

  if (!sale) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-sm text-muted-foreground">No recent bill.</p>
        <Button onClick={() => navigate('scan')}>Start a new bill</Button>
      </div>
    );
  }
  const s = sale;

  const dateStr = new Date(s.createdAt).toLocaleString('en-IN');
  const gstRows = gstBreakup(s);

  async function printPdf() {
    setPdfBusy(true);
    try {
      const blob = await generateInvoicePdf(s, settings);
      downloadBlob(blob, `${s.invoiceNo}.pdf`);
      toast.success(`${s.invoiceNo}.pdf downloaded`);
    } catch {
      toast.error('PDF generation failed');
    } finally {
      setPdfBusy(false);
    }
  }

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({
          title: `Bill ${s.invoiceNo}`,
          text: `${settings.storeName} — Bill ${s.invoiceNo}: ${formatPaise(s.payable)}`,
        });
      } else {
        await navigator.clipboard.writeText(
          `${settings.storeName} — Bill ${s.invoiceNo}: ${formatPaise(s.payable)}${s.upiIdSnapshot ? ` · UPI: ${s.upiIdSnapshot}` : ''}`
        );
        toast.success('Bill text copied');
      }
    } catch {
      /* user cancelled */
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-accent px-4 py-3">
        <CheckCircle2 className="h-8 w-8 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="text-base font-bold">Bill completed / बिल पूरा हुआ</p>
          <p className="text-xs text-muted-foreground">
            {s.invoiceNo} · {dateStr}
          </p>
        </div>
      </div>

      {/* Thermal receipt (58 mm) — print target */}
      <div className="flex justify-center">
        <div className="receipt-thermal print-area rounded-2xl border bg-white px-4 py-4 text-black shadow-sm">
          <p className="text-center font-bold">{settings.storeName || s.storeNameSnapshot}</p>
          {settings.address && <p className="text-center">{settings.address}</p>}
          {settings.phone && <p className="text-center">Ph: {settings.phone}</p>}
          {settings.gstin && <p className="text-center">GSTIN: {settings.gstin}</p>}
          <div className="my-1.5 border-t border-dashed border-black" />
          <p>
            Bill: {s.invoiceNo}
          </p>
          <p>{dateStr}</p>
          <div className="my-1.5 border-t border-dashed border-black" />
          {s.lines.map((l) => (
            <div key={l.id} className="mb-1">
              <p className="truncate">{l.nameSnapshot}</p>
              <p className="flex justify-between">
                <span>
                  {l.baseUnit === 'pc' ? `${l.quantityBase} × ${(l.unitPrice / 100).toFixed(2)}` : `${formatQty(l.quantityBase, l.baseUnit)} × ${(l.unitPrice / 100).toFixed(2)}`}
                </span>
                <span>{(l.lineTotal / 100).toFixed(2)}</span>
              </p>
            </div>
          ))}
          <div className="my-1.5 border-t border-dashed border-black" />
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>{(s.totals.subtotal / 100).toFixed(2)}</span>
          </p>
          {s.totals.billDiscount > 0 && (
            <p className="flex justify-between">
              <span>Discount</span>
              <span>-{(s.totals.billDiscount / 100).toFixed(2)}</span>
            </p>
          )}
          {gstRows.length > 0 && (
            <p className="flex justify-between">
              <span>Incl. GST</span>
              <span>{(s.totals.taxTotal / 100).toFixed(2)}</span>
            </p>
          )}
          <p className="flex justify-between">
            <span>Round off</span>
            <span>{(s.totals.roundOff / 100).toFixed(2)}</span>
          </p>
          <p className="flex justify-between text-[13px] font-bold">
            <span>TOTAL</span>
            <span>Rs. {(s.payable / 100).toFixed(2)}</span>
          </p>
          <div className="my-1.5 border-t border-dashed border-black" />
          {s.payments.map((p) => (
            <div key={p.id}>
              <p className="flex justify-between">
                <span>{p.method === 'cash' ? 'CASH' : 'UPI'}</span>
                <span>{(p.amount / 100).toFixed(2)}</span>
              </p>
              {p.method === 'cash' && (
                <p className="flex justify-between">
                  <span>  Change</span>
                  <span>{((p.changeDue ?? 0) / 100).toFixed(2)}</span>
                </p>
              )}
              {p.upiRef && <p>UTR: {p.upiRef}</p>}
            </div>
          ))}
          {s.override && (
            <p className="mt-1 text-[9px]">
              EDITED: {(s.override.before / 100).toFixed(2)} → {(s.override.after / 100).toFixed(2)} ({s.override.reason})
            </p>
          )}
          <div className="my-1.5 border-t border-dashed border-black" />
          <p className="text-center">{L.thankYou.split(' / ')[0]}</p>
          <p className="text-center">{L.thankYou.split(' / ')[1]}</p>
          {s.upiIdSnapshot && <p className="text-center">UPI: {s.upiIdSnapshot}</p>}
        </div>
      </div>

      <div className="no-print grid grid-cols-2 gap-2">
        <Button className="h-11" onClick={() => window.print()}>
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" /> {L.print.split(' / ')[0]}
        </Button>
        <Button className="h-11" variant="secondary" disabled={pdfBusy} onClick={() => void printPdf()}>
          {pdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <FileDown className="mr-2 h-4 w-4" aria-hidden="true" />}
          A4 PDF
        </Button>
        <Button className="h-11" variant="secondary" onClick={() => void share()}>
          <Share2 className="mr-2 h-4 w-4" aria-hidden="true" /> {L.share.split(' / ')[0]}
        </Button>
        <Button className="h-11" variant="outline" onClick={() => navigate('scan')}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> {L.newBill.split(' / ')[0]}
        </Button>
      </div>

      <p className="no-print text-center text-xs text-muted-foreground">
        Amount in words: {rupeesToWords(s.payable)}
      </p>
    </div>
  );
}
