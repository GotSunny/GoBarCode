'use client';

// Quick ad-hoc item — bill an unlisted product in seconds (spec §4.1 "Unknown barcode" sheet)
import { useState } from 'react';
import { usePos } from '@/store/pos';
import { parseRupeesToPaise, formatPaise } from '@/lib/money';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function AdHocDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addAdHocLine = usePos((s) => s.addAdHocLine);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');

  function submit() {
    const paise = parseRupeesToPaise(price);
    if (!name.trim() || paise === null || paise <= 0) return;
    addAdHocLine(name.trim(), paise);
    toast.success(`${name.trim()} · ${formatPaise(paise)}`);
    setName('');
    setPrice('');
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Quick ad-hoc item / तुरंत जोड़ें</DialogTitle>
          <DialogDescription>Bills a one-off item without creating a product.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div>
            <Label htmlFor="adhoc-name">Name / नाम</Label>
            <Input id="adhoc-name" className="mt-1 h-11" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div>
            <Label htmlFor="adhoc-price">Price (₹) / कीमत</Label>
            <Input
              id="adhoc-price"
              className="mt-1 h-11"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              placeholder="62.50"
            />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onClose}>
              Cancel / रद्द
            </Button>
            <Button className="flex-1" disabled={!name.trim() || parseRupeesToPaise(price) === null || (parseRupeesToPaise(price) ?? 0) <= 0} onClick={submit}>
              Add / जोड़ें
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
