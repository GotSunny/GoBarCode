'use client';

// Settings — spec §4.12. UPI ID ships pre-filled with volcos@axl and is validated
// against the NPCI vpa format on every save.
import { useEffect, useState } from 'react';
import { usePos } from '@/store/pos';
import { getSettings, saveSettings, db } from '@/lib/db';
import { isValidUpiId } from '@/lib/upi';
import { loadDemoCatalog } from '@/lib/seed';
import { parseRupeesToPaise } from '@/lib/money';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Database, Download, Store, ShieldCheck, Trash2, Info } from 'lucide-react';

export default function SettingsView() {
  const settings = usePos((s) => s.settings);
  const setSettingsStore = usePos((s) => s.setSettings);

  const [form, setForm] = useState(settings);
  const [upiTouched, setUpiTouched] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const upiOk = isValidUpiId(form.upiId);

  async function persist() {
    const next = { ...form, storeName: form.storeName.trim() || 'Volcos Store' };
    await saveSettings(next);
    setSettingsStore(next);
    toast.success('Settings saved / सेटिंग्स सेव हुईं');
  }

  async function exportBackup() {
    const [products, sales, settingsRow] = await Promise.all([
      db.products.toArray(),
      db.sales.toArray(),
      db.settings.get('store'),
    ]);
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), products, sales, settings: settingsRow?.value }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scanbill-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast.success('Backup downloaded');
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Store */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-bold">
          <Store className="h-4 w-4 text-primary" aria-hidden="true" /> Store / दुकान
        </p>
        <div>
          <Label htmlFor="st-name">Shop name</Label>
          <Input id="st-name" className="mt-1 h-11" value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="st-addr">Address</Label>
          <Input id="st-addr" className="mt-1 h-11" value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Shop no, street, city" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="st-phone">Phone</Label>
            <Input id="st-phone" className="mt-1 h-11" value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" />
          </div>
          <div>
            <Label htmlFor="st-gstin">GSTIN</Label>
            <Input id="st-gstin" className="mt-1 h-11" value={form.gstin ?? ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
        </div>
      </section>

      {/* UPI payment QR */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> UPI payment QR
        </p>
        <div>
          <Label htmlFor="st-upi">UPI ID (QR pays to this) / यूपीआई आईडी</Label>
          <Input
            id="st-upi"
            className={`mt-1 h-11 font-mono ${upiTouched && !upiOk ? 'border-destructive' : ''}`}
            value={form.upiId}
            onChange={(e) => {
              setForm({ ...form, upiId: e.target.value });
              setUpiTouched(true);
            }}
          />
          {upiTouched && !upiOk && (
            <p className="mt-1 text-xs text-destructive">Invalid format — must be name@bank, e.g. volcos@axl</p>
          )}
          {upiOk && (
            <p className="mt-1 text-xs text-primary">
              ✓ Valid — every bill QR will request payment to <span className="font-mono font-semibold">{form.upiId}</span>
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="st-payee">Payee name in UPI apps</Label>
          <Input id="st-payee" className="mt-1 h-11" value={form.upiPayeeName} onChange={(e) => setForm({ ...form, upiPayeeName: e.target.value })} />
        </div>
        <p className="flex gap-2 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Payment QRs are manual-confirm in v1: the cashier taps &ldquo;Payment received&rdquo; after seeing the money.
          Gateway auto-verification is planned for Phase 2 (Razorpay / Cashfree webhooks).
        </p>
      </section>

      {/* Billing */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <p className="text-sm font-bold">Billing / बिलिंग</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="st-prefix">Invoice prefix</Label>
            <Input id="st-prefix" className="mt-1 h-11" value={form.invoicePrefix} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase().slice(0, 6) })} />
          </div>
          <div className="flex items-end gap-2 pb-1">
            <Switch id="st-tax" checked={form.taxInclusive} disabled aria-readonly />
            <Label htmlFor="st-tax" className="text-xs text-muted-foreground">
              Tax inclusive (default for Indian retail; exclusive lands in Phase 2)
            </Label>
          </div>
        </div>
      </section>

      {/* Behaviour + permissions */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <p className="text-sm font-bold">Behaviour & permissions</p>
        <div className="flex items-center justify-between">
          <Label htmlFor="st-beep" className="text-sm">Beep on scan / बीप</Label>
          <Switch id="st-beep" checked={form.beepOn} onCheckedChange={(c) => setForm({ ...form, beepOn: c })} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-1">
            <Label htmlFor="st-pin">Manager PIN</Label>
            <Input
              id="st-pin"
              className="mt-1 h-11 tracking-widest"
              value={form.managerPin}
              onChange={(e) => setForm({ ...form, managerPin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
              inputMode="numeric"
            />
          </div>
          <div>
            <Label htmlFor="st-thr">Max cut (₹)</Label>
            <Input
              id="st-thr"
              className="mt-1 h-11"
              value={form.overrideThresholdPaise ? String(form.overrideThresholdPaise / 100) : ''}
              onChange={(e) => {
                const p = parseRupeesToPaise(e.target.value);
                setForm({ ...form, overrideThresholdPaise: p ?? 5000 });
              }}
              inputMode="decimal"
            />
          </div>
          <div>
            <Label htmlFor="st-pct">Max cut (%)</Label>
            <Input
              id="st-pct"
              className="mt-1 h-11"
              value={String(form.managerOverridePercent)}
              onChange={(e) => setForm({ ...form, managerOverridePercent: Math.max(1, Math.min(100, Number(e.target.value) || 10)) })}
              inputMode="numeric"
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Total edits above ₹{form.overrideThresholdPaise / 100} or {form.managerOverridePercent}% need the manager PIN.
        </p>
      </section>

      {/* Data */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-bold">
          <Database className="h-4 w-4 text-primary" aria-hidden="true" /> Data / डेटा
        </p>
        <Button variant="secondary" className="h-11" disabled={loadingDemo} onClick={() => {
          setLoadingDemo(true);
          void loadDemoCatalog()
            .then((n) => toast.success(`${n} demo products loaded`))
            .catch(() => toast.error('Could not load demo catalog'))
            .finally(() => setLoadingDemo(false));
        }}>
          Load 15-item demo catalog (optional)
        </Button>
        <Button variant="secondary" className="h-11" onClick={() => void exportBackup()}>
          <Download className="mr-2 h-4 w-4" aria-hidden="true" /> Export backup (JSON)
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="h-11">
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Clear ALL data
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete everything on this device?</AlertDialogTitle>
              <AlertDialogDescription>
                Products, bills and settings stored in this browser will be erased. Export a backup first if in doubt.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  void db.delete().then(() => window.location.reload());
                }}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>

      <Button className="h-12 text-base font-semibold sticky bottom-16" onClick={() => void persist()}>
        Save settings / सेटिंग्स सेव करें
      </Button>

      <p className="text-center text-xs text-muted-foreground">ScanBill v0.1 · PWA web build · spec v1.0</p>
    </div>
  );
}
