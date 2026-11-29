'use client';

// Products list + add/edit — spec §4.2. Custom barcodes live in the wizard (§4.3).
import { useEffect, useMemo, useState } from 'react';
import { usePos } from '@/store/pos';
import { useProducts } from '@/hooks/use-pos';
import { db, enqueueSync, nextSku } from '@/lib/db';
import { formatPaise, parseRupeesToPaise, formatBasisPrice, formatQty } from '@/lib/money';
import { toast } from 'sonner';
import Fuse from 'fuse.js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, Plus, QrCode, Pencil, PackageSearch, MonitorSmartphone } from 'lucide-react';
import BarcodeShowOverlay from './BarcodeShowOverlay';
import type { Product, PriceBasis } from '@/lib/types';

const BASIS_ITEMS: Array<{ value: PriceBasis; label: string }> = [
  { value: 'per_piece', label: 'Per piece / प्रति पीस' },
  { value: 'per_kg', label: 'Per kg / किलो' },
  { value: 'per_100g', label: 'Per 100 g / 100 ग्राम' },
  { value: 'per_litre', label: 'Per litre / लीटर' },
  { value: 'per_metre', label: 'Per metre / मीटर' },
];

const L_ADD = 'Add product / उत्पाद जोड़ें';
const L_WIZARD = 'Custom barcode / कस्टम कोड';

export default function ProductsView() {
  const products = useProducts();
  const navigate = usePos((s) => s.navigate);
  const editingId = usePos((s) => s.editingProductId);
  const setEditingProduct = usePos((s) => s.setEditingProduct);
  const pendingBarcode = usePos((s) => s.pendingBarcode);
  const setPendingBarcode = usePos((s) => s.setPendingBarcode);
  const [query, setQuery] = useState('');

  // open the "new product" dialog when routed from an unknown barcode scan
  useEffect(() => {
    if (editingId === 'NEW') setEditingProduct(null);
  }, [editingId, setEditingProduct]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProductState] = useState<Product | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState<string>('');
  const [showCode, setShowCode] = useState<{ payload: string; symbology: 'code128' | 'ean13'; title: string } | null>(null);

  function openNew() {
    setEditingProductState(null);
    setPrefillBarcode(pendingBarcode ?? '');
    setPendingBarcode(null);
    setFormOpen(true);
  }

  const fuse = useMemo(() => {
    const list = products ?? [];
    return new Fuse(list, {
      keys: ['name', 'sku', 'barcodes'],
      threshold: 0.35,
      ignoreLocation: true,
    });
  }, [products]);

  const visible = query.trim() ? fuse.search(query.trim()).map((r) => r.item) : (products ?? []);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 flex-1" onClick={openNew}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> {L_ADD}
        </Button>
        <Button variant="secondary" className="h-11 flex-1" onClick={() => navigate('wizard')}>
          <QrCode className="mr-1.5 h-4 w-4" aria-hidden="true" /> {L_WIZARD}
        </Button>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          className="h-11 pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name / SKU / barcode…"
          aria-label="Search products"
        />
      </div>

      {!products ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed py-12 text-center">
          <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            No products yet. Add your first product, or create a custom barcode for loose goods.
          </p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="scroll-slim max-h-[60vh] overflow-y-auto">
            {visible.map((p) => {
              const low = p.stockQty !== null && p.stockQty !== undefined && p.lowStockAt !== undefined && p.stockQty <= p.lowStockAt;
              return (
                <div key={p.id} className="flex items-center gap-2 border-b px-3 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatBasisPrice(p.price, p.priceBasis)} · {p.sku}
                      {p.barcodes.length > 0 && ` · ${p.barcodes[0]}`}
                    </p>
                  </div>
                  {low && (
                    <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                      Low / कम ({formatQty(p.stockQty ?? 0, p.baseUnit)})
                    </span>
                  )}
                  {p.barcodes.length > 0 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label={`Show barcode for ${p.name}`}
                      title="Show to camera / कैमरे को दिखाएँ"
                      onClick={() => setShowCode({ payload: p.barcodes[0], symbology: symbologyFor(p.barcodes[0]), title: p.name })}
                    >
                      <MonitorSmartphone className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Edit ${p.name}`}
                    onClick={() => {
                      setEditingProductState(p);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ProductFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editingProduct}
        prefillBarcode={prefillBarcode}
      />

      {showCode && <BarcodeShowOverlay {...showCode} onClose={() => setShowCode(null)} />}
    </div>
  );
}

/** 13-digit numeric codes render as EAN-13, everything else as Code-128. */
function symbologyFor(code: string): 'code128' | 'ean13' {
  return /^\d{13}$/.test(code) ? 'ean13' : 'code128';
}

// ---------- form ----------
function ProductFormDialog({
  open,
  onClose,
  editing,
  prefillBarcode,
}: {
  open: boolean;
  onClose: () => void;
  editing: Product | null;
  prefillBarcode: string;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        {open && (
          <ProductForm
            key={editing?.id ?? `new-${prefillBarcode}`}
            editing={editing}
            prefillBarcode={prefillBarcode}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProductForm({
  editing,
  prefillBarcode,
  onClose,
}: {
  editing: Product | null;
  prefillBarcode: string;
  onClose: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [category, setCategory] = useState(editing?.category ?? '');
  const [basis, setBasis] = useState<PriceBasis>(editing?.priceBasis ?? 'per_piece');
  const [price, setPrice] = useState(editing ? String(editing.price / 100) : '');
  const [taxRate, setTaxRate] = useState(editing ? String(editing.taxRate) : '0');
  const [barcode, setBarcode] = useState(editing ? (editing.barcodes[0] ?? '') : prefillBarcode);
  const [stock, setStock] = useState(
    editing && editing.stockQty !== null && editing.stockQty !== undefined ? String(editing.stockQty) : ''
  );
  const [lowStockAt, setLowStockAt] = useState(
    editing && editing.lowStockAt !== undefined ? String(editing.lowStockAt) : ''
  );
  const [mrp, setMrp] = useState(editing?.mrp ? String(editing.mrp / 100) : '');
  const [saving, setSaving] = useState(false);

  const pricePaise = parseRupeesToPaise(price);
  const valid = name.trim().length > 0 && pricePaise !== null && pricePaise > 0;

  async function save() {
    if (!valid || saving) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const basisInfo = basisInfoFor(basis);
      const barcodes = barcode.trim() ? [barcode.trim()] : [];
      // barcode uniqueness across products
      for (const code of barcodes) {
        const existing = await db.barcodes.get(code);
        if (existing && existing.productId !== editing?.id) {
          toast.error(`Barcode ${code} already belongs to another product`);
          setSaving(false);
          return;
        }
      }
      const stockNum = stock.trim() === '' ? null : Number(stock);
      const id = editing?.id ?? crypto.randomUUID();
      const product: Product = {
        id,
        name: name.trim(),
        shortName: name.trim().slice(0, 20),
        sku: editing?.sku ?? (await nextSku()),
        barcodes: editing ? Array.from(new Set([...editing.barcodes, ...barcodes])) : barcodes,
        category: category.trim() || undefined,
        unitType: basisInfo.unitType,
        baseUnit: basisInfo.baseUnit,
        priceBasis: basis,
        price: pricePaise as number,
        mrp: parseRupeesToPaise(mrp) ?? undefined,
        taxRate: (Number(taxRate) || 0) as Product['taxRate'],
        stockQty: stockNum === null ? null : stockNum,
        lowStockAt: lowStockAt.trim() === '' ? undefined : Number(lowStockAt),
        isLoose: basis !== 'per_piece',
        isActive: true,
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.products.put(product);
      if (!editing) {
        for (const code of barcodes) await db.barcodes.put({ code, productId: id });
        await enqueueSync('product', 'upsert', product);
      } else {
        for (const code of barcodes) {
          if (!editing.barcodes.includes(code)) await db.barcodes.put({ code, productId: id });
        }
        await enqueueSync('product', 'upsert', product);
      }
      toast.success(`${product.name} saved`);
      setSaving(false);
      onClose();
    } catch (e) {
      setSaving(false);
      toast.error(e instanceof Error ? e.message : 'Save failed');
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit product / बदलें' : L_ADD}</DialogTitle>
        <DialogDescription>Prices are stored in paise internally — enter rupees here.</DialogDescription>
      </DialogHeader>
      <div className="scroll-slim flex max-h-[65vh] flex-col gap-3 overflow-y-auto pr-1">
        <div>
          <Label htmlFor="pf-name">Name / नाम *</Label>
          <Input id="pf-name" className="mt-1 h-11" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!editing} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pf-cat">Category</Label>
            <Input id="pf-cat" className="mt-1 h-11" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Rice, Dairy…" />
          </div>
          <div>
            <Label htmlFor="pf-tax">GST %</Label>
            <Select value={taxRate} onValueChange={setTaxRate}>
              <SelectTrigger id="pf-tax" className="mt-1 h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['0', '5', '12', '18'].map((r) => (
                  <SelectItem key={r} value={r}>{r}%</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Label htmlFor="pf-basis">Price basis / दर</Label>
          <Select value={basis} onValueChange={(v) => setBasis(v as PriceBasis)}>
            <SelectTrigger id="pf-basis" className="mt-1 h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              {BASIS_ITEMS.map((b) => (
                <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pf-price">Selling price (₹) *</Label>
            <Input id="pf-price" className="mt-1 h-11" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={basis === 'per_kg' ? '120' : '62'} />
          </div>
          <div>
            <Label htmlFor="pf-mrp">MRP (₹)</Label>
            <Input id="pf-mrp" className="mt-1 h-11" value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" placeholder="optional" />
          </div>
        </div>
        <div>
          <Label htmlFor="pf-bc">Barcode (scan or type)</Label>
          <Input id="pf-bc" className="mt-1 h-11 font-mono" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN / Code-128 value" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pf-stock">Stock qty ({basisInfoFor(basis).baseUnit})</Label>
            <Input id="pf-stock" className="mt-1 h-11" value={stock} onChange={(e) => setStock(e.target.value)} inputMode="numeric" placeholder="blank = untracked" />
          </div>
          <div>
            <Label htmlFor="pf-low">Low-stock alert at</Label>
            <Input id="pf-low" className="mt-1 h-11" value={lowStockAt} onChange={(e) => setLowStockAt(e.target.value)} inputMode="numeric" placeholder="10" />
          </div>
        </div>
        <Button className="h-11" disabled={!valid || saving} onClick={() => void save()}>
          Save / सहेजें
        </Button>
      </div>
    </>
  );
}

function basisInfoFor(basis: PriceBasis): { unitType: Product['unitType']; baseUnit: Product['baseUnit'] } {
  switch (basis) {
    case 'per_kg':
    case 'per_100g':
      return { unitType: 'weight', baseUnit: 'g' };
    case 'per_litre':
      return { unitType: 'volume', baseUnit: 'ml' };
    case 'per_metre':
      return { unitType: 'length', baseUnit: 'cm' };
    default:
      return { unitType: 'piece', baseUnit: 'pc' };
  }
}
