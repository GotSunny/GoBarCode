'use client';

// Payment — spec §4.6: Cash or Online (UPI) with a DYNAMIC QR for the store's UPI ID
// (default volcos@axl). Editable final total with reason + manager PIN (§4.5).
// HONESTY RULE (§9.4): a UPI QR is a payment REQUEST — v1 confirms manually;
// never claim auto-verification before a gateway (Phase 2) exists.
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePos, cartTotals } from '@/store/pos';
import { getDeviceId } from '@/store/pos';
import { formatPaise, parseRupeesToPaise, paiseToDecimalString } from '@/lib/money';
import { buildUpiUri, renderUpiQrDataUrl, isValidUpiId, whatsappShareText, upiAppLinks } from '@/lib/upi';
import { refFromInvoice, finalizeSale, reserveInvoiceNo, type FinalizeOpts } from '@/lib/sale';
import { L } from '@/lib/i18n';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Banknote, Smartphone, PencilLine, ShieldAlert, Copy, MessageCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { Payment, TotalOverride } from '@/lib/types';

const OVERRIDE_REASONS = ['Rounding', 'Bargain', 'Damaged', 'Staff', 'Other'];

export default function PaymentView() {
  const cart = usePos((s) => s.cart);
  const billDiscountPaise = usePos((s) => s.billDiscountPaise);
  const settings = usePos((s) => s.settings);
  const navigate = usePos((s) => s.navigate);
  const setLastSale = usePos((s) => s.setLastSale);
  const clearCart = usePos((s) => s.clearCart);

  const [tab, setTab] = useState<'cash' | 'upi'>('cash');
  const [tenderedInput, setTenderedInput] = useState('');
  const [override, setOverride] = useState<TotalOverride | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [utrOpen, setUtrOpen] = useState(false);
  const [utr, setUtr] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState(false);

  const totals = cartTotals(cart, billDiscountPaise);
  const payable = override ? override.after : totals.payable;
  const originalPayable = totals.payable;

  // Reserve the invoice number when the payment screen opens, so the QR's `tr`
  // carries the REAL bill reference (spec §4.6.3 example).
  const invoiceNoRef = useRef<string | null>(null);
  useEffect(() => {
    if (invoiceNoRef.current) return;
    void reserveInvoiceNo(settings).then((no) => (invoiceNoRef.current = no));
  }, [settings]);

  const invoiceNo = invoiceNoRef.current ?? `${settings.invoicePrefix}-……`;

  // ---- UPI QR generation (pa=volcos@axl default) ----
  const upiUri = useMemo(() => {
    if (payable <= 0) return null;
    try {
      return buildUpiUri({
        pa: settings.upiId, // default volcos@axl, validated in Settings
        pn: settings.upiPayeeName,
        amountPaise: payable,
        note: `Bill ${invoiceNo}`,
        ref: refFromInvoice(invoiceNo),
      });
    } catch {
      return null;
    }
  }, [settings.upiId, settings.upiPayeeName, payable, invoiceNo]);

  useEffect(() => {
    let cancelled = false;
    setQrError(null);
    if (tab !== 'upi') return;
    if (!isValidUpiId(settings.upiId)) {
      setQrError(`Invalid UPI ID "${settings.upiId}" — fix it in Settings (format: name@bank).`);
      setQrDataUrl(null);
      return;
    }
    if (!upiUri) {
      setQrError('Amount must be greater than zero to generate a UPI QR.');
      setQrDataUrl(null);
      return;
    }
    void renderUpiQrDataUrl(upiUri)
      .then((url) => !cancelled && setQrDataUrl(url))
      .catch(() => !cancelled && setQrError('Could not render QR code.'));
    return () => {
      cancelled = true;
    };
  }, [tab, upiUri, settings.upiId]);

  // ---- cash helpers ----
  const tendered = parseRupeesToPaise(tenderedInput);
  const changeDue = tendered !== null ? tendered - payable : null;

  // ---- finalize ----
  async function completeSale(method: 'cash' | 'upi') {
    if (cart.length === 0) return;
    if (method === 'cash' && tendered !== null && changeDue !== null && changeDue < 0) {
      toast.error('Cash received is less than the payable amount');
      return;
    }
    setFinalizing(true);
    try {
      const payment: Payment = {
        id: crypto.randomUUID(),
        method,
        amount: payable,
        tendered: method === 'cash' ? (tendered ?? payable) : undefined,
        changeDue: method === 'cash' ? (changeDue ?? 0) : undefined,
        upiRef: method === 'upi' ? utr.trim() || undefined : undefined,
        upiUri: method === 'upi' ? (upiUri ?? undefined) : undefined,
        status: 'paid',
        provider: 'manual',
        paidAt: new Date().toISOString(),
      };
      const sale = await finalizeSale({
        lines: cart,
        billDiscount: billDiscountPaise,
        payments: [payment],
        override: override ?? undefined,
        originalPayable,
        settings,
        deviceId: getDeviceId(),
        reservedInvoiceNo: invoiceNoRef.current ?? undefined,
      } satisfies FinalizeOpts);
      setLastSale(sale);
      clearCart();
      usePos.setState({ view: 'receipt' });
      toast.success(`Bill ${sale.invoiceNo} completed · ${formatPaise(sale.payable)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not complete the sale');
    } finally {
      setFinalizing(false);
    }
  }

  if (cart.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-sm text-muted-foreground">No bill to pay.</p>
        <Button variant="outline" onClick={() => navigate('scan')}>Back to scan / स्कैन पर जाएँ</Button>
      </div>
    );
  }

  const waHref = `https://wa.me/?text=${whatsappShareText({
    storeName: settings.storeName,
    invoiceNo,
    amountPaise: payable,
    upiId: settings.upiId,
  })}`;

  return (
    <div className="flex flex-col gap-4">
      {/* TOTAL TO PAY */}
      <section className="rounded-2xl bg-primary px-4 py-4 text-primary-foreground shadow-md">
        <p className="text-xs uppercase tracking-wide opacity-80">{L.total}</p>
        <div className="flex items-end justify-between gap-2">
          <p className="text-4xl font-extrabold tracking-tight">{formatPaise(payable)}</p>
          <button
            className="mb-1 inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/25"
            onClick={() => setEditOpen(true)}
            aria-label="Edit total amount"
          >
            <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
            Edit total
          </button>
        </div>
        <p className="mt-1 text-xs opacity-80">
          {L.billNo.split(' / ')[0]}: <span className="font-mono font-semibold">{invoiceNo}</span>
          {override && (
            <span className="ml-2 rounded bg-white/15 px-1.5 py-0.5">
              edited from {formatPaise(override.before)} ({override.reason})
            </span>
          )}
        </p>
      </section>

      {/* Method tabs */}
      <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Payment method">
        <button
          role="tab"
          aria-selected={tab === 'cash'}
          onClick={() => setTab('cash')}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors ${
            tab === 'cash' ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary'
          }`}
        >
          <Banknote className="h-5 w-5" aria-hidden="true" /> {L.cash}
        </button>
        <button
          role="tab"
          aria-selected={tab === 'upi'}
          onClick={() => setTab('upi')}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors ${
            tab === 'upi' ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary'
          }`}
        >
          <Smartphone className="h-5 w-5" aria-hidden="true" /> {L.upiOnline}
        </button>
      </div>

      {tab === 'cash' && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div>
            <Label htmlFor="tendered">{L.tendered}</Label>
            <Input
              id="tendered"
              className="mt-1 h-12 text-xl font-semibold"
              value={tenderedInput}
              onChange={(e) => setTenderedInput(e.target.value)}
              inputMode="decimal"
              placeholder={paiseToDecimalString(payable)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[payable, 10000, 50000, 100000, 200000].map((amt, i) => (
              <Button
                key={`${amt}-${i}`}
                variant="secondary"
                size="sm"
                className="h-9"
                onClick={() => setTenderedInput(paiseToDecimalString(amt))}
              >
                {i === 0 ? L.exact.split(' / ')[0] : formatPaise(amt)}
              </Button>
            ))}
          </div>
          {changeDue !== null && changeDue >= 0 && (
            <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
              {L.changeDue.split(' / ')[0]}: <span className="text-lg font-bold">{formatPaise(changeDue)}</span>
            </p>
          )}
          <Button
            className="h-12 text-base font-semibold"
            disabled={finalizing || (tendered !== null && changeDue !== null && changeDue < 0)}
            onClick={() => void completeSale('cash')}
          >
            {finalizing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-2 h-5 w-5" aria-hidden="true" />}
            Complete sale / बिल पूरा करें
          </Button>
        </section>
      )}

      {tab === 'upi' && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          {qrError ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{qrError}</p>
          ) : null}

          {qrDataUrl && upiUri && (
            <>
              {/* Amount + bill number OUTSIDE the QR so a screenshot can't be silently reused (spec §4.6.3) */}
              <div className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2">
                <span className="text-sm font-medium">{L.payable.split(' / ')[0]}</span>
                <span className="text-xl font-extrabold">{formatPaise(payable)}</span>
              </div>
              <div className="flex justify-center">
                <img
                  src={qrDataUrl}
                  alt={`UPI QR code to pay ${formatPaise(payable)} to ${settings.upiId}`}
                  className="h-56 w-56 rounded-xl border bg-white p-2"
                  width={224}
                  height={224}
                />
              </div>
              <p className="text-center text-sm font-medium">
                {L.waitingPayment.split(' / ')[0]}
              </p>
              {/* Plain-text fallback of the QR content */}
              <div className="rounded-lg border border-dashed px-3 py-2 text-center text-sm">
                <p className="font-mono font-semibold">{settings.upiId}</p>
                <p className="text-muted-foreground">
                  Pay exactly <span className="font-bold text-foreground">{formatPaise(payable)}</span> · {settings.upiPayeeName}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9"
                  onClick={async () => {
                    await navigator.clipboard.writeText(settings.upiId);
                    toast.success('UPI ID copied');
                  }}
                >
                  <Copy className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Copy UPI ID
                </Button>
                <a href={waHref} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="sm" className="h-9">
                    <MessageCircle className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Send to customer
                  </Button>
                </a>
              </div>

              {/* Deep links (same phone) */}
              <div className="flex gap-2">
                {upiAppLinks(upiUri).map((app) => (
                  <a key={app.label} href={app.href} className="flex-1">
                    <Button variant="secondary" size="sm" className="h-9 w-full text-xs">
                      Open {app.label}
                    </Button>
                  </a>
                ))}
              </div>

              <p className="flex gap-2 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                A UPI QR only requests payment. Confirm only after money shows in your app/bank SMS.
                Auto-verification arrives with a payment gateway in Phase 2.
              </p>

              <Button className="h-12 text-base font-semibold" disabled={finalizing} onClick={() => setUtrOpen(true)}>
                {finalizing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-2 h-5 w-5" aria-hidden="true" />}
                {L.paymentReceived}
              </Button>
            </>
          )}
          {!qrDataUrl && !qrError && (
            <p className="py-8 text-center text-sm text-muted-foreground">Generating QR…</p>
          )}
        </section>
      )}

      <EditTotalDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        before={payable}
        settings={settings}
        onSave={(after, reason) => {
          setOverride({ before: payable, after, reason, at: new Date().toISOString() });
          setEditOpen(false);
          toast.info(`Total set to ${formatPaise(after)}`);
        }}
      />

      {/* UTR entry — optional (spec §4.6.3) */}
      <Dialog open={utrOpen} onOpenChange={setUtrOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Confirm UPI payment / भुगतान कन्फर्म करें</DialogTitle>
            <DialogDescription>
              {formatPaise(payable)} → {settings.upiId}. UTR is optional but useful for reconciliation.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Input
              className="h-11 font-mono"
              value={utr}
              onChange={(e) => setUtr(e.target.value)}
              placeholder="UTR / ref no (optional)"
              aria-label="UPI transaction reference"
            />
            <Button className="h-11" disabled={finalizing} onClick={() => { setUtrOpen(false); void completeSale('upi'); }}>
              <CheckCircle2 className="mr-2 h-5 w-5" aria-hidden="true" /> Yes, payment received
            </Button>
            <Button variant="ghost" onClick={() => setUtrOpen(false)}>
              Not yet / अभी नहीं
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------- Editable final total (spec §4.5) ----------
function EditTotalDialog({
  open,
  onClose,
  before,
  settings,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  before: number;
  settings: ReturnType<typeof usePos.getState>['settings'];
  onSave: (after: number, reason: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        {open && (
          <EditTotalForm
            key={`edit-${before}`}
            before={before}
            settings={settings}
            onSave={onSave}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditTotalForm({
  before,
  settings,
  onSave,
}: {
  before: number;
  settings: ReturnType<typeof usePos.getState>['settings'];
  onSave: (after: number, reason: string) => void;
}) {
  const [amount, setAmount] = useState(paiseToDecimalString(before));
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const [pinNeeded, setPinNeeded] = useState(false);
  const [error, setError] = useState('');

  const after = parseRupeesToPaise(amount);
  const diff = after !== null ? after - before : null;
  const decreaseTooBig =
    diff !== null &&
    diff < 0 &&
    (-diff > settings.overrideThresholdPaise || (before > 0 && (-diff * 100) / before > settings.managerOverridePercent));

  function submit() {
    if (after === null || after <= 0) {
      setError('Enter a valid amount greater than 0');
      return;
    }
    if (!reason) {
      setError('Pick a reason — every edit is audit-logged');
      return;
    }
    if (decreaseTooBig && !pinNeeded) {
      setPinNeeded(true);
      setError(`Decrease above ₹${settings.overrideThresholdPaise / 100} or ${settings.managerOverridePercent}% needs the manager PIN`);
      return;
    }
    if (pinNeeded) {
      if (pin !== settings.managerPin) {
        setError('Wrong manager PIN');
        return;
      }
    }
    onSave(after, reason);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit total / कुल राशि बदलें</DialogTitle>
        <DialogDescription>
          Original {formatPaise(before)} — difference shows in green/red. Logged with user + time.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <Input
          className="h-12 text-xl font-semibold"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          aria-label="New total in rupees"
        />
        {diff !== null && after !== null && (
          <p className={`text-sm font-medium ${diff < 0 ? 'text-destructive' : 'text-primary'}`}>
            Difference: {diff >= 0 ? '+' : ''}
            {formatPaise(diff)}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {OVERRIDE_REASONS.map((r) => (
            <button
              key={r}
              onClick={() => setReason(r)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                reason === r ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        {pinNeeded && (
          <div>
            <Label htmlFor="mgr-pin">Manager PIN</Label>
            <Input
              id="mgr-pin"
              className="mt-1 h-11 tracking-widest"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              type="password"
              inputMode="numeric"
              placeholder="••••"
            />
          </div>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
        <Button className="h-11" onClick={submit}>Apply / लागू करें</Button>
      </div>
    </>
  );
}
