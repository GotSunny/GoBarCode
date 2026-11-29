'use client';

// Weight/quantity prompt for loose items — spec §5.2.
// Shows the working (₹120/kg × 750 g = ₹90.00) so the customer can verify.
import { useState } from 'react';
import { usePos } from '@/store/pos';
import { lineTotalPaise } from '@/lib/pricing';
import { formatPaise, formatBasisPrice, formatQty } from '@/lib/money';
import { L } from '@/lib/i18n';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Product } from '@/lib/types';

export default function WeightPrompt({
  state,
  onClose,
  taxInclusive,
}: {
  state: { product: Product; weightBase?: number } | null;
  onClose: () => void;
  taxInclusive: boolean;
}) {
  if (!state) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <WeightForm
          key={`${state.product.id}:${state.weightBase ?? ''}`}
          product={state.product}
          initialWeight={state.weightBase}
          onClose={onClose}
          taxInclusive={taxInclusive}
        />
      </DialogContent>
    </Dialog>
  );
}

function WeightForm({
  product,
  initialWeight,
  onClose,
  taxInclusive,
}: {
  product: Product;
  initialWeight?: number;
  onClose: () => void;
  taxInclusive: boolean;
}) {
  const addLine = usePos((s) => s.addLine);
  const [value, setValue] = useState(initialWeight !== undefined ? String(initialWeight) : '');
  const [unit, setUnit] = useState<'small' | 'big'>('small');

  const isVolume = product.baseUnit === 'ml';
  const smallUnit = isVolume ? 'ml' : 'g';
  const bigUnit = isVolume ? 'L' : 'kg';

  // convert entered value to base units (g / ml)
  const num = Number(value);
  const qtyBase = Number.isFinite(num) && num > 0 ? (unit === 'big' ? num * 1000 : num) : 0;
  const total = qtyBase > 0 ? lineTotalPaise(product.price, qtyBase, product.priceBasis) : 0;

  function submit() {
    if (qtyBase <= 0) return;
    addLine(product, qtyBase);
    toast.success(`${product.name} · ${formatQty(qtyBase, product.baseUnit)} · ${formatPaise(total)}`);
    onClose();
  }

  const chips = [100, 250, 500, 1000];

  return (
    <>
      <DialogHeader>
        <DialogTitle>{product.name}</DialogTitle>
        <DialogDescription>
          {formatBasisPrice(product.price, product.priceBasis)}
          {taxInclusive ? ' · incl. GST' : ''}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Label htmlFor="weight-input">{L.enterWeight}</Label>
            <Input
              id="weight-input"
              className="mt-1 h-12 text-xl font-semibold"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
              inputMode="decimal"
              autoFocus
              placeholder="0.750"
            />
          </div>
          <div className="flex overflow-hidden rounded-lg border" role="group" aria-label="Unit">
            <button
              type="button"
              onClick={() => setUnit('small')}
              className={`px-3 py-2 text-sm font-medium ${unit === 'small' ? 'bg-primary text-primary-foreground' : 'bg-card'}`}
            >
              {smallUnit}
            </button>
            <button
              type="button"
              onClick={() => setUnit('big')}
              className={`px-3 py-2 text-sm font-medium ${unit === 'big' ? 'bg-primary text-primary-foreground' : 'bg-card'}`}
            >
              {bigUnit}
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          {chips.map((g) => (
            <Button
              key={g}
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 flex-1"
              onClick={() => {
                if (g >= 1000) {
                  setValue(String(g / 1000));
                  setUnit('big');
                } else {
                  setValue(String(g));
                  setUnit('small');
                }
              }}
            >
              {g >= 1000 ? `1 ${bigUnit}` : `${g} ${smallUnit}`}
            </Button>
          ))}
        </div>

        <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
          {qtyBase > 0 ? (
            <>
              <span className="font-medium">{formatBasisPrice(product.price, product.priceBasis)}</span>
              {' × '}
              <span className="font-medium">{formatQty(qtyBase, product.baseUnit)}</span>
              {' = '}
              <span className="font-bold">{formatPaise(total)}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{L.lineTotal}: —</span>
          )}
        </p>

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            {L.cancel.split(' / ')[0]}
          </Button>
          <Button className="flex-1" disabled={qtyBase <= 0} onClick={submit}>
            {L.add.split(' / ')[0]}
          </Button>
        </div>
      </div>
    </>
  );
}
