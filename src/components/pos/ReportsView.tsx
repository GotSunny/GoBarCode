'use client';

// Reports hub — Day Book (spec §4.9, MVP scope) + sync status.
import { useEffect, useState } from 'react';
import { dayBook, todayLocalISO } from '@/lib/sale';
import { formatPaise } from '@/lib/money';
import { syncNow } from '@/lib/db';
import { usePendingSyncCount } from '@/hooks/use-pos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CloudOff, RefreshCw, ReceiptText } from 'lucide-react';
import type { Sale } from '@/lib/types';

export default function ReportsView() {
  const [date, setDate] = useState(todayLocalISO());
  const [sales, setSales] = useState<Sale[] | null>(null);
  const pendingSync = usePendingSyncCount();

  useEffect(() => {
    let cancelled = false;
    void dayBook(date).then((rows) => !cancelled && setSales(rows));
    return () => {
      cancelled = true;
    };
  }, [date, pendingSync]);

  const cash = sales?.filter((s) => s.payments.every((p) => p.method === 'cash')).reduce((a, s) => a + s.payable, 0) ?? 0;
  const upi = sales?.filter((s) => s.payments.some((p) => p.method === 'upi')).reduce((a, s) => a + s.payable, 0) ?? 0;
  const grand = sales?.reduce((a, s) => a + s.payable, 0) ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor="db-date" className="text-sm font-medium">Date / तारीख</label>
          <Input id="db-date" type="date" className="mt-1 h-11" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {/* Totals */}
      <section className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border bg-card px-3 py-3 text-center shadow-sm">
          <p className="text-[11px] text-muted-foreground">Cash / नकद</p>
          <p className="text-base font-bold">{formatPaise(cash)}</p>
        </div>
        <div className="rounded-2xl border bg-card px-3 py-3 text-center shadow-sm">
          <p className="text-[11px] text-muted-foreground">UPI</p>
          <p className="text-base font-bold">{formatPaise(upi)}</p>
        </div>
        <div className="rounded-2xl border bg-card px-3 py-3 text-center shadow-sm">
          <p className="text-[11px] text-muted-foreground">Total / कुल</p>
          <p className="text-base font-bold">{formatPaise(grand)}</p>
        </div>
      </section>

      {/* Bill list */}
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <ReceiptText className="h-4 w-4" aria-hidden="true" /> Bills ({sales?.length ?? '…'})
          </p>
        </div>
        <div className="scroll-slim max-h-[46vh] overflow-y-auto">
          {sales === null ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : sales.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No bills on this day / इस दिन का कोई बिल नहीं</p>
          ) : (
            sales.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 border-b px-3 py-2 text-sm last:border-b-0">
                <div className="min-w-0">
                  <p className="font-mono font-medium">{s.invoiceNo}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(s.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-secondary-foreground">
                  {s.payments.map((p) => p.method.toUpperCase()).join('+')}
                </span>
                <span className="font-semibold">{formatPaise(s.payable)}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Sync status (Phase 2 stub) */}
      <section className="flex items-center justify-between gap-2 rounded-2xl border bg-card px-3 py-3 shadow-sm">
        <div className="flex items-center gap-2">
          <CloudOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">Cloud sync / क्लाउड</p>
            <p className="text-xs text-muted-foreground">
              {pendingSync > 0 ? `${pendingSync} change(s) queued for Phase 2 (Supabase)` : 'Local-first storage — sync starts in Phase 2'}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-9"
          onClick={() => void syncNow().then((s) => s && null)}
        >
          <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Check
        </Button>
      </section>
    </div>
  );
}
