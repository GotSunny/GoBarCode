'use client';

// Cart / Bill review — spec §4.4: line edit, bill discount, live totals, Charge.
import { useState } from 'react';
import { usePos, cartTotals } from '@/store/pos';
import { formatPaise, parseRupeesToPaise, formatQty, formatBasisPrice } from '@/lib/money';
import { L } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Minus, Plus, Trash2, ShoppingBag, ArrowRight, ScanLine } from 'lucide-react';
import { toast } from 'sonner';

export default function CartView() {
  const cart = usePos((s) => s.cart);
  const billDiscountPaise = usePos((s) => s.billDiscountPaise);
  const setBillDiscount = usePos((s) => s.setBillDiscount);
  const setLineQty = usePos((s) => s.setLineQty);
  const incrementLine = usePos((s) => s.incrementLine);
  const removeLine = usePos((s) => s.removeLine);
  const navigate = usePos((s) => s.navigate);
  const settings = usePos((s) => s.settings);
  const [discountInput, setDiscountInput] = useState(billDiscountPaise > 0 ? String(billDiscountPaise / 100) : '');

  const totals = cartTotals(cart, billDiscountPaise);

  function applyDiscount(raw: string) {
    setDiscountInput(raw);
    const p = parseRupeesToPaise(raw);
    if (p !== null && p > 0) {
      if (p > totals.subtotal) {
        toast.error('Discount is larger than the bill');
        return;
      }
      setBillDiscount(p);
    } else {
      setBillDiscount(0);
    }
  }

  if (cart.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <ShoppingBag className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Cart is empty / कार्ट खाली है</p>
        <Button onClick={() => navigate('scan')}>
          <ScanLine className="mr-2 h-4 w-4" aria-hidden="true" /> {L.scan.split(' / ')[0]}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="scroll-slim max-h-[52vh] overflow-y-auto">
          {cart.map((line) => {
            const isPiece = line.baseUnit === 'pc';
            const step = isPiece ? 1 : 50; // 50 g/ml steps for loose items
            return (
              <div key={line.id} className="border-b px-3 py-2.5 last:border-b-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{line.nameSnapshot}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatBasisPrice(line.unitPrice, line.priceBasis)}
                      {!isPiece && ` · ${formatQty(line.quantityBase, line.baseUnit)}`}
                      {line.isAdHoc && ' · ad-hoc'}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold">{formatPaise(line.lineTotal)}</p>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Decrease quantity"
                    onClick={() => {
                      if (isPiece) incrementLine(line.id, -1);
                      else setLineQty(line.id, Math.max(0, line.quantityBase - step));
                    }}
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <span className="min-w-14 text-center text-sm font-semibold">
                    {isPiece ? `× ${line.quantityBase}` : formatQty(line.quantityBase, line.baseUnit)}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Increase quantity"
                    onClick={() => {
                      if (isPiece) incrementLine(line.id, 1);
                      else setLineQty(line.id, line.quantityBase + step);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-8 w-8 text-destructive"
                    aria-label={`Remove ${line.nameSnapshot}`}
                    onClick={() => removeLine(line.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bill discount */}
      <div className="flex items-center gap-2 rounded-2xl border bg-card px-3 py-2">
        <span className="text-sm font-medium">{L.discount.split(' / ')[0]}</span>
        <div className="ml-auto flex items-center gap-1">
          <span className="text-sm text-muted-foreground">₹</span>
          <Input
            className="h-9 w-24 text-right"
            value={discountInput}
            onChange={(e) => applyDiscount(e.target.value)}
            inputMode="decimal"
            aria-label="Bill discount in rupees"
            placeholder="0"
          />
        </div>
      </div>

      {/* Totals */}
      <section className="rounded-2xl border bg-card px-3 py-3 shadow-sm">
        <div className="flex flex-col gap-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{L.subtotal.split(' / ')[0]}</span>
            <span>{formatPaise(totals.subtotal)}</span>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-destructive">
              <span>{L.discount.split(' / ')[0]}</span>
              <span>- {formatPaise(totals.discount)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>GST</span>
            <span>included in prices{settings.taxInclusive ? '' : ' (exclusive billing in Phase 2)'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">{L.roundOff.split(' / ')[0]}</span>
            <span>{totals.roundOff >= 0 ? '+' : ''}{formatPaise(totals.roundOff)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t pt-2 text-base font-bold">
            <span>{L.payable.split(' / ')[0]}</span>
            <span>{formatPaise(totals.payable)}</span>
          </div>
        </div>
      </section>

      <Button className="h-12 text-base font-semibold shadow-lg" onClick={() => navigate('payment')}>
        {L.charge.split(' / ')[0]} {formatPaise(totals.payable)}
        <ArrowRight className="ml-2 h-5 w-5" aria-hidden="true" />
      </Button>
    </div>
  );
}
