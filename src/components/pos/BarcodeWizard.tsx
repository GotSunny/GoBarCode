'use client';

// Custom barcode wizard — spec §4.3 (core differentiator).
// 1. Item details -> 2. Barcode (Code-128 / weight-embedded EAN-13, live preview)
// -> 3. Label sheet -> Save + print.
import { useEffect, useMemo, useState } from 'react';
import { usePos } from '@/store/pos';
import { db, enqueueSync, nextSku, getSettings } from '@/lib/db';
import { encodePayload, LABEL_SIZES } from '@/lib/barcode';
import { parseRupeesToPaise, formatPaise, formatBasisPrice } from '@/lib/money';
import { barcodeToSvg } from '@/lib/barcode';
import { L } from '@/lib/i18n';
import { markOnboarded } from '@/hooks/use-pos';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, ArrowRight, Printer, TriangleAlert, CheckCircle2, MonitorSmartphone } from 'lucide-react';
import LabelSheet, { type LabelData } from './LabelSheet';
import BarcodeShowOverlay from './BarcodeShowOverlay';
import type { BarcodeEncodeMode, LabelOptions, PriceBasis, Product } from '@/lib/types';

const MODES: Array<{ value: BarcodeEncodeMode; title: string; desc: string; recommended?: boolean }> = [
  { value: 'sku_only', title: 'SKU only', desc: 'Recommended — price can change later without reprinting labels', recommended: true },
  { value: 'sku_price', title: 'SKU + price', desc: 'Price locked into the label — for fixed-price packs & stalls' },
  { value: 'ean13_weight', title: 'Weight-embedded EAN-13', desc: 'For pre-weighed packs (prefix 2 in-store code)' },
];

export default function BarcodeWizard() {
  const navigate = usePos((s) => s.navigate);
  const setSettingsStore = usePos((s) => s.setSettings);

  // step 1 — details
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [taxRate, setTaxRate] = useState('0');
  const [basis, setBasis] = useState<PriceBasis>('per_kg');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');

  // step 2 — barcode
  const [sku, setSku] = useState('');
  const [encodeMode, setEncodeMode] = useState<BarcodeEncodeMode>('sku_only');
  const [packWeight, setPackWeight] = useState('');
  const [skuTouched, setSkuTouched] = useState(false);

  // step 3 — label
  const [opts, setOpts] = useState<LabelOptions>({
    sizeMm: '38x25',
    showName: true,
    showPrice: true,
    showUnit: true,
    showDate: true,
    showStore: true,
    copies: 24,
  });

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ product: Product; payload: string; symbology: 'code128' | 'ean13' } | null>(null);
  const [printing, setPrinting] = useState<LabelData | null>(null);
  const [storeName, setStoreName] = useState('');
  const [showToCamera, setShowToCamera] = useState<{ payload: string; symbology: 'code128' | 'ean13'; title: string } | null>(null);

  // auto SKU + store name on mount
  useEffect(() => {
    void (async () => {
      const s = await getSettings();
      setStoreName(s.storeName);
      if (!skuTouched) setSku(await nextSku());
    })();
  }, [skuTouched]);

  const pricePaise = parseRupeesToPaise(price);
  const priceValid = pricePaise !== null && pricePaise > 0;
  const detailsValid = name.trim().length > 0 && priceValid;

  const encoded = useMemo(() => {
    if (!sku) return null;
    try {
      return encodePayload(encodeMode, sku, pricePaise ?? 0, Number(packWeight) || 0);
    } catch {
      return null;
    }
  }, [sku, encodeMode, pricePaise, packWeight]);

  const previewSvg = useMemo(() => {
    if (!encoded) return '';
    try {
      return barcodeToSvg(encoded.payload, encoded.symbology, { height: 12, scale: 3 });
    } catch {
      return '';
    }
  }, [encoded]);

  const priceLabel = pricePaise ? formatBasisPrice(pricePaise, basis) : '';
  const unitLabel = basis === 'per_piece' ? 'per piece' : basis === 'per_kg' ? 'per kg' : basis === 'per_100g' ? 'per 100g' : basis === 'per_litre' ? 'per litre' : 'per metre';

  async function save(printAfter: boolean) {
    if (!detailsValid || !encoded || saving) return;
    setSaving(true);
    try {
      // SKU uniqueness
      const digits = sku.replace(/\D/g, '');
      const all = await db.products.toArray();
      if (all.some((p) => p.sku.replace(/\D/g, '') === digits)) {
        toast.error(`SKU ${sku} already exists — pick another`);
        setSaving(false);
        return;
      }
      const now = new Date().toISOString();
      const basisInfo =
        basis === 'per_kg' || basis === 'per_100g'
          ? { unitType: 'weight' as const, baseUnit: 'g' as const }
          : basis === 'per_litre'
            ? { unitType: 'volume' as const, baseUnit: 'ml' as const }
            : basis === 'per_metre'
              ? { unitType: 'length' as const, baseUnit: 'cm' as const }
              : { unitType: 'piece' as const, baseUnit: 'pc' as const };
      const stockNum = stock.trim() === '' ? null : Number(stock);
      const product: Product = {
        id: crypto.randomUUID(),
        name: name.trim(),
        shortName: name.trim().slice(0, 20),
        sku,
        barcodes: [encoded.payload],
        category: category.trim() || undefined,
        unitType: basisInfo.unitType,
        baseUnit: basisInfo.baseUnit,
        priceBasis: basis,
        price: pricePaise as number,
        taxRate: (Number(taxRate) || 0) as Product['taxRate'],
        stockQty: stockNum,
        lowStockAt: 10,
        isLoose: basis !== 'per_piece',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      await db.products.put(product);
      await db.barcodes.put({ code: encoded.payload, productId: product.id });
      await enqueueSync('product', 'upsert', product);
      markOnboarded();
      toast.success(`${product.name} saved — scan code ${encoded.payload}`);
      setSaved({ product, payload: encoded.payload, symbology: encoded.symbology });
      setSaving(false);
      if (printAfter) doPrint(opts.copies);
    } catch (e) {
      setSaving(false);
      toast.error(e instanceof Error ? e.message : 'Save failed');
    }
  }

  function doPrint(copies: number) {
    if (!saved) return;
    setPrinting({
      storeName,
      productName: saved.product.name,
      sku: saved.product.sku,
      priceLabel,
      unitLabel,
      payload: saved.payload,
      symbology: saved.symbology,
      options: { ...opts, copies },
    });
  }

  // trigger print after the sheet mounts
  useEffect(() => {
    if (printing) {
      const t = window.setTimeout(() => {
        window.print();
        setPrinting(null);
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [printing]);

  const nextFromDetails = () => setStep(2);
  const nextFromBarcode = () => setStep(3);

  if (saved) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-accent px-4 py-3">
          <CheckCircle2 className="h-7 w-7 text-primary" aria-hidden="true" />
          <div>
            <p className="font-bold">Product saved / उत्पाद सेव हुआ</p>
            <p className="text-xs text-muted-foreground">
              {saved.product.name} · SKU {saved.product.sku} · code <span className="font-mono">{saved.payload}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
          <p className="text-sm font-semibold">Test & print / टेस्ट और प्रिंट</p>
          <Button className="h-11" onClick={() => setShowToCamera({ payload: saved.payload, symbology: saved.symbology, title: saved.product.name })}>
            <MonitorSmartphone className="mr-2 h-4 w-4" aria-hidden="true" /> {L.showToCamera}
          </Button>
          <p className="text-xs text-muted-foreground">
            Shows the code full-screen on pure white — scan it with another device's camera to test. For daily billing, print labels and use a scanner gun.
          </p>
          <div className="flex items-center gap-2">
            <Input
              className="h-11 w-28"
              value={String(opts.copies)}
              onChange={(e) => setOpts({ ...opts, copies: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })}
              inputMode="numeric"
              aria-label="Number of copies"
            />
            <span className="text-sm text-muted-foreground">copies (max 500)</span>
          </div>
          <Button variant="outline" className="h-11" onClick={() => doPrint(opts.copies)}>
            <Printer className="mr-2 h-4 w-4" aria-hidden="true" /> Print label sheet (A4)
          </Button>
        </div>
        <Button variant="outline" className="h-11" onClick={() => navigate('products')}>
          Back to products / वापस
        </Button>
        {printing && <LabelSheet data={printing} />}
        {showToCamera && <BarcodeShowOverlay {...showToCamera} onClose={() => setShowToCamera(null)} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* step indicator */}
      <div className="flex items-center gap-2 text-xs font-medium">
        {['Details', 'Barcode', 'Label'].map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <span className={`flex h-6 w-6 items-center justify-center rounded-full ${step === i + 1 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'}`}>
              {i + 1}
            </span>
            <span className={step === i + 1 ? 'text-foreground' : 'text-muted-foreground'}>{s}</span>
            {i < 2 && <span className="text-muted-foreground">→</span>}
          </div>
        ))}
      </div>

      {step === 1 && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div>
            <Label htmlFor="cw-name">Item name / नाम *</Label>
            <Input id="cw-name" className="mt-1 h-11" value={name} onChange={(e) => setName(e.target.value)} placeholder="Basmati Rice (loose)" autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cw-cat">Category</Label>
              <Input id="cw-cat" className="mt-1 h-11" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Rice" />
            </div>
            <div>
              <Label htmlFor="cw-tax">GST %</Label>
              <Select value={taxRate} onValueChange={setTaxRate}>
                <SelectTrigger id="cw-tax" className="mt-1 h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['0', '5', '12', '18'].map((r) => <SelectItem key={r} value={r}>{r}%</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="cw-basis">Unit type / दर</Label>
            <Select value={basis} onValueChange={(v) => setBasis(v as PriceBasis)}>
              <SelectTrigger id="cw-basis" className="mt-1 h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="per_piece">Per piece / प्रति पीस</SelectItem>
                <SelectItem value="per_kg">Per kg / किलो</SelectItem>
                <SelectItem value="per_100g">Per 100 g / 100 ग्राम</SelectItem>
                <SelectItem value="per_litre">Per litre / लीटर</SelectItem>
                <SelectItem value="per_metre">Per metre / मीटर</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cw-price">Selling price (₹) *</Label>
              <Input id="cw-price" className="mt-1 h-11" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={basis === 'per_kg' ? '120' : '60'} />
            </div>
            <div>
              <Label htmlFor="cw-stock">Stock ({basis === 'per_kg' || basis === 'per_100g' ? 'g' : basis === 'per_litre' ? 'ml' : basis === 'per_metre' ? 'cm' : 'pc'})</Label>
              <Input id="cw-stock" className="mt-1 h-11" value={stock} onChange={(e) => setStock(e.target.value)} inputMode="numeric" placeholder="blank = untracked" />
            </div>
          </div>
          <Button className="h-11" disabled={!detailsValid} onClick={nextFromDetails}>
            Next / आगे <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Button>
        </section>
      )}

      {step === 2 && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div>
            <Label htmlFor="cw-sku">SKU / कोड (auto, must be unique)</Label>
            <Input
              id="cw-sku"
              className="mt-1 h-11 font-mono"
              value={sku}
              onChange={(e) => {
                setSku(e.target.value.toUpperCase());
                setSkuTouched(true);
              }}
            />
          </div>

          <RadioGroup value={encodeMode} onValueChange={(v) => setEncodeMode(v as BarcodeEncodeMode)} className="gap-2">
            {MODES.map((m) => (
              <div key={m.value} className="flex items-start gap-3 rounded-xl border p-3">
                <RadioGroupItem value={m.value} id={`mode-${m.value}`} className="mt-1" />
                <div className="min-w-0">
                  <Label htmlFor={`mode-${m.value}`} className="text-sm font-semibold">
                    {m.title} {m.recommended && <span className="ml-1 rounded-full bg-accent px-1.5 py-0.5 text-[10px] text-accent-foreground">recommended</span>}
                  </Label>
                  <p className="text-xs text-muted-foreground">{m.desc}</p>
                </div>
              </div>
            ))}
          </RadioGroup>

          {encodeMode === 'ean13_weight' && (
            <div>
              <Label htmlFor="cw-weight">Pack weight (g) — locked into the EAN-13</Label>
              <Input id="cw-weight" className="mt-1 h-11" value={packWeight} onChange={(e) => setPackWeight(e.target.value)} inputMode="numeric" placeholder="500" />
            </div>
          )}

          {encoded && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-4">
              <div
                className="max-w-full overflow-hidden bg-white p-2 [&_svg]:h-auto [&_svg]:max-w-full"
                dangerouslySetInnerHTML={{ __html: previewSvg }}
                aria-hidden="true"
              />
              <p className="font-mono text-xs text-muted-foreground">{encoded.payload}</p>
              <Button size="sm" variant="outline" onClick={() => setShowToCamera({ payload: encoded.payload, symbology: encoded.symbology, title: name || 'Preview' })}>
                <MonitorSmartphone className="mr-1.5 h-4 w-4" aria-hidden="true" /> {L.showBig}
              </Button>
            </div>
          )}

          {encoded?.warning && (
            <p className="flex gap-2 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {encoded.warning}
            </p>
          )}

          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setStep(1)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" /> Back
            </Button>
            <Button className="h-11 flex-1" disabled={!encoded} onClick={nextFromBarcode}>
              Next / आगे <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      )}

      {step === 3 && encoded && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cw-size">Label size / नाप</Label>
              <Select value={opts.sizeMm} onValueChange={(v) => setOpts({ ...opts, sizeMm: v as LabelOptions['sizeMm'] })}>
                <SelectTrigger id="cw-size" className="mt-1 h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.keys(LABEL_SIZES).map((s) => (
                    <SelectItem key={s} value={s}>{s.replace('x', ' × ')} mm</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="cw-copies">Copies / कॉपी</Label>
              <Input
                id="cw-copies"
                className="mt-1 h-11"
                value={String(opts.copies)}
                onChange={(e) => setOpts({ ...opts, copies: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })}
                inputMode="numeric"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {([['showName', 'Name'], ['showPrice', 'Price'], ['showUnit', 'Unit'], ['showDate', 'Date'], ['showStore', 'Store name']] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                <Checkbox
                  checked={opts[key]}
                  onCheckedChange={(c) => setOpts({ ...opts, [key]: c === true })}
                  aria-label={`Show ${label}`}
                />
                {label}
              </label>
            ))}
          </div>

          {/* Single-label preview */}
          <div className="mx-auto flex flex-col items-center gap-1 rounded-xl border-2 border-dashed px-6 py-3">
            {opts.showStore && <p className="text-[10px] font-bold">{storeName}</p>}
            {opts.showName && <p className="max-w-40 truncate text-xs">{name}</p>}
            {previewSvg && (
              <div className="max-w-full bg-white [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: previewSvg }} aria-hidden="true" />
            )}
            <p className="font-mono text-[10px] tracking-wider">{sku}</p>
            {(opts.showPrice || opts.showUnit || opts.showDate) && (
              <p className="text-[10px]">
                {[opts.showPrice ? priceLabel : '', opts.showUnit ? unitLabel : '', opts.showDate ? new Date().toLocaleDateString('en-IN') : ''].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>

          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setStep(2)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" /> Back
            </Button>
            <Button className="h-11 flex-1" disabled={saving} onClick={() => void save(false)}>
              Save product / सेव
            </Button>
            <Button className="h-11 flex-1" disabled={saving} onClick={() => void save(true)}>
              <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" /> Save & print
            </Button>
          </div>
        </section>
      )}

      {showToCamera && <BarcodeShowOverlay {...showToCamera} onClose={() => setShowToCamera(null)} />}
    </div>
  );
}
