'use client';

// AppShell — single-page POS shell: header + active view + bottom nav + global dialogs.
// Owns the scan pipeline (camera/manual/wedge -> resolve -> cart/weight/unknown).
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePos } from '@/store/pos';
import { getSettings } from '@/lib/db';
import { resolveScan } from '@/lib/scan';
import { beepSuccess, beepDuplicate, beepError } from '@/lib/beep';
import { L } from '@/lib/i18n';
import { formatPaise } from '@/lib/money';
import { usePendingSyncCount, useWedgeScanner, useOnboardingNeeded } from '@/hooks/use-pos';
import { toast } from 'sonner';
import { ScanLine, ShoppingCart, Package, BarChart3, Settings as SettingsIcon, CloudOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

import ScanView from './ScanView';
import CartView from './CartView';
import PaymentView from './PaymentView';
import ReceiptView from './ReceiptView';
import ProductsView from './ProductsView';
import BarcodeWizard from './BarcodeWizard';
import ReportsView from './ReportsView';
import SettingsView from './SettingsView';
import OnboardingSheet from './OnboardingSheet';
import WeightPrompt from './WeightPrompt';
import AdHocDialog from './AdHocDialog';
import type { Product } from '@/lib/types';

type WeightPromptState = { product: Product; weightBase?: number } | null;

export default function AppShell() {
  const view = usePos((s) => s.view);
  const navigate = usePos((s) => s.navigate);
  const cart = usePos((s) => s.cart);
  const settings = usePos((s) => s.settings);
  const setSettingsStore = usePos((s) => s.setSettings);
  const addLine = usePos((s) => s.addLine);
  const cartCount = cart.length;

  const [weightPrompt, setWeightPrompt] = useState<WeightPromptState>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [adHocOpen, setAdHocOpen] = useState(false);

  // Bootstrap: hydrate draft + load settings from IndexedDB
  useEffect(() => {
    void usePos.persist.rehydrate();
    void getSettings().then(setSettingsStore);
  }, [setSettingsStore]);

  const lastScan = useRef<{ code: string; t: number; productId?: string }>({ code: '', t: 0 });

  const handleFound = useCallback(
    (product: Product, weightGrams?: number, priceOverride?: number) => {
      lastScan.current = { code: lastScan.current.code, t: Date.now(), productId: product.id };
      beepSuccess(settings.beepOn);
      if ((product.unitType === 'weight' || product.unitType === 'volume') && priceOverride === undefined) {
        // loose goods: always ask for weight (EAN-embedded weight pre-fills it)
        setWeightPrompt({ product, weightBase: weightGrams });
        return;
      }
      const qtyBase =
        weightGrams !== undefined && (product.unitType === 'weight' || product.unitType === 'volume')
          ? weightGrams
          : 1;
      addLine(product, qtyBase, priceOverride);
      toast.success(`${product.name} · +${formatPaise(priceOverride ?? product.price)}`);
    },
    [addLine, settings.beepOn]
  );

  const handleScan = useCallback(
    async (code: string) => {
      const now = Date.now();
      // duplicate scan within 1.5 s -> qty++ (spec §4.1)
      if (code === lastScan.current.code && now - lastScan.current.t < 1500) {
        beepDuplicate(settings.beepOn);
        const state = usePos.getState();
        const line = state.cart.find((l) => l.productId === lastScan.current.productId);
        if (line && line.baseUnit === 'pc') {
          state.incrementLine(line.id, 1);
          toast.info(`Qty → ${line.quantityBase + 1}`);
        } else {
          toast.info('Already added / पहले से जोड़ा गया');
        }
        lastScan.current.t = now;
        return;
      }
      lastScan.current = { code, t: now };
      const result = await resolveScan(code);
      if (result.kind === 'unknown') {
        beepError(settings.beepOn);
        setUnknownCode(code);
        return;
      }
      handleFound(result.product, result.weightGrams, result.priceOverridePaise);
    },
    [handleFound, settings.beepOn]
  );

  // USB / Bluetooth keyboard-wedge scanners type code + Enter
  useWedgeScanner((code) => void handleScan(code));

  const onboarding = useOnboardingNeeded();
  const pendingSync = usePendingSyncCount();

  const navItems = [
    { key: 'scan', icon: ScanLine, label: L.scan, badge: 0 },
    { key: 'cart', icon: ShoppingCart, label: L.cart, badge: cartCount },
    { key: 'products', icon: Package, label: L.products, badge: 0 },
    { key: 'reports', icon: BarChart3, label: L.reports, badge: 0 },
    { key: 'settings', icon: SettingsIcon, label: L.settings, badge: 0 },
  ] as const;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ScanLine className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight">{settings.storeName}</p>
              <p className="text-[11px] text-muted-foreground leading-tight">{L.appTagline}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-1 text-[11px] font-medium text-secondary-foreground"
              title="Local-first storage — cloud sync arrives in Phase 2"
            >
              <CloudOff className="h-3 w-3" aria-hidden="true" />
              {pendingSync > 0 ? `↻ ${pendingSync} ${L.pendingSync}` : L.synced}
            </span>
          </div>
        </div>
      </header>

      {/* Active view */}
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-3">
        {view === 'scan' && <ScanView onManualScan={(code) => void handleScan(code)} onOpenWizard={() => navigate('wizard')} />}
        {view === 'cart' && <CartView />}
        {view === 'payment' && <PaymentView />}
        {view === 'receipt' && <ReceiptView />}
        {view === 'products' && <ProductsView />}
        {view === 'wizard' && <BarcodeWizard />}
        {view === 'reports' && <ReportsView />}
        {view === 'settings' && <SettingsView />}
      </main>

      {/* Bottom nav */}
      <nav
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        aria-label="Primary"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-5">
          {navItems.map((item) => {
            const active = view === item.key || (view === 'payment' && item.key === 'cart') || (view === 'receipt' && item.key === 'scan') || (view === 'wizard' && item.key === 'products');
            return (
              <button
                key={item.key}
                onClick={() => navigate(item.key)}
                className={`relative flex h-14 min-w-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <item.icon className="h-5 w-5" aria-hidden="true" />
                <span className="leading-none">{item.label.split(' / ')[0]}</span>
                {item.badge > 0 && (
                  <span className="absolute right-1/2 top-1 translate-x-4 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global dialogs */}
      <WeightPrompt
        state={weightPrompt}
        onClose={() => setWeightPrompt(null)}
        taxInclusive={settings.taxInclusive}
      />

      <Dialog open={unknownCode !== null} onOpenChange={(open) => !open && setUnknownCode(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{L.unknownCode}</DialogTitle>
            <DialogDescription>
              No product matches <span className="font-mono font-semibold text-foreground">{unknownCode}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => {
                usePos.getState().setPendingBarcode(unknownCode);
                setUnknownCode(null);
                navigate('products');
                setTimeout(() => usePos.getState().setEditingProduct('NEW'), 50);
              }}
            >
              {L.addProduct}
            </Button>
            <Button variant="secondary" onClick={() => { setUnknownCode(null); setAdHocOpen(true); }}>
              Quick ad-hoc item / तुरंत बिल में जोड़ें
            </Button>
            <Button variant="ghost" onClick={() => setUnknownCode(null)}>
              {L.cancel}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AdHocDialog open={adHocOpen} onClose={() => setAdHocOpen(false)} />

      <OnboardingSheet ready={onboarding.ready} needed={onboarding.needed} onDismiss={onboarding.dismiss} />
    </div>
  );
}
