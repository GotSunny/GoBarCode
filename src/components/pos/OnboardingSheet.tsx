'use client';

// First-run onboarding — app starts EMPTY (no demo data): store details + UPI ID for volcos@axl.
import { useState } from 'react';
import { usePos } from '@/store/pos';
import { getSettings, saveSettings } from '@/lib/db';
import { isValidUpiId } from '@/lib/upi';
import { markOnboarded } from '@/hooks/use-pos';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScanLine } from 'lucide-react';

export default function OnboardingSheet({
  ready,
  needed,
  onDismiss,
}: {
  ready: boolean;
  needed: boolean;
  onDismiss: () => void;
}) {
  const setSettingsStore = usePos((s) => s.setSettings);
  const navigate = usePos((s) => s.navigate);
  const [storeName, setStoreName] = useState('Volcos Store');
  const [upiId, setUpiId] = useState('volcos@axl');
  const [payee, setPayee] = useState('Volcos Store');
  const [touched, setTouched] = useState(false);

  if (!ready || !needed) return null;

  const upiOk = isValidUpiId(upiId);

  async function save() {
    setTouched(true);
    if (!upiOk) return;
    const current = await getSettings();
    const next = {
      ...current,
      storeName: storeName.trim() || 'Volcos Store',
      upiId: upiId.trim(),
      upiPayeeName: payee.trim() || storeName.trim() || 'Volcos Store',
    };
    await saveSettings(next);
    setSettingsStore(next);
    onDismiss();
    markOnboarded();
    navigate('products');
  }

  return (
    <Dialog open>
      <DialogContent className="max-w-md" aria-describedby="onboard-desc">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <ScanLine className="h-5 w-5 text-primary" aria-hidden="true" />
            Welcome to ScanBill / स्कैनबिल में स्वागत है
          </DialogTitle>
          <DialogDescription id="onboard-desc">
            Set your shop details once. Everything works offline afterwards.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div>
            <Label htmlFor="ob-store">Shop name / दुकान का नाम</Label>
            <Input id="ob-store" className="mt-1 h-11" value={storeName} onChange={(e) => setStoreName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="ob-upi">UPI ID (for payment QR) / यूपीआई आईडी</Label>
            <Input
              id="ob-upi"
              className={`mt-1 h-11 font-mono ${touched && !upiOk ? 'border-destructive' : ''}`}
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
            />
            {touched && !upiOk && (
              <p className="mt-1 text-xs text-destructive">Format: name@bank — e.g. volcos@axl</p>
            )}
          </div>
          <div>
            <Label htmlFor="ob-payee">Payee name shown in UPI apps / नाम</Label>
            <Input id="ob-payee" className="mt-1 h-11" value={payee} onChange={(e) => setPayee(e.target.value)} />
          </div>
          <Button className="h-11" onClick={() => void save()}>
            Save & add first product / सेव करें
          </Button>
          <button className="text-xs text-muted-foreground underline" onClick={() => { onDismiss(); markOnboarded(); }}>
            Skip for now
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
