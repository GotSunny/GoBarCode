# ScanBill — Barcode Scanning Billing & POS (web PWA)

Implementation of the ScanBill spec v1.0 for the web, **MVP Phase 1 + custom barcode labels**.
Offline-first, money in integer paise, UPI payment QR defaulting to **`volcos@axl`**.

## What ships in this build

| Area | Status |
|------|--------|
| Scan (camera `BarcodeDetector` + `@zxing/browser` fallback, manual entry, USB/Bluetooth keyboard-wedge buffer) | Done |
| Product catalog CRUD + fuzzy search (fuse.js), CSV-ready schema | Done |
| Custom barcode wizard (Code-128 via bwip-js, SKU-only / SKU+price / weight-embedded EAN-13) + printable A4 label sheet | Done |
| Cart with per-kg / per-100g / per-litre / per-metre / per-piece math (integer paise, half-up) | Done |
| Editable final total with reason chips + manager PIN above threshold, audit row on the sale | Done |
| Cash payment (tendered/change) + dynamic UPI QR (pa=`volcos@axl`, `am`, `tr`, `tn`, `cu=INR`) with manual confirm + optional UTR | Done |
| Receipt: 58 mm thermal print stylesheet + A4 PDF (jsPDF, GST breakup CGST/SGST, amount in words) | Done |
| Day book report (by payment method) | Done |
| Settings (store info, UPI ID validation, payee name, manager PIN/threshold, demo loader, JSON backup) | Done |
| Offline-first IndexedDB (Dexie) + sync-queue stub for Phase 2 Supabase | Done |
| English + Hindi bilingual labels | Done |

## Project structure

```
src/
├─ app/
│  ├─ layout.tsx            # shell + Sonner toaster
│  ├─ page.tsx              # mounts AppShell (single visible route)
│  └─ globals.css           # warm-retail theme tokens, print CSS (thermal + labels)
├─ components/
│  ├─ pos/
│  │  ├─ AppShell.tsx       # nav, scan pipeline, unknown-code dialog
│  │  ├─ ScanView.tsx       # camera + manual + cart preview + View Bill bar
│  │  ├─ WeightPrompt.tsx   # loose-item weight entry with working shown
│  │  ├─ AdHocDialog.tsx    # quick ad-hoc item
│  │  ├─ CartView.tsx       # lines, bill discount, totals
│  │  ├─ PaymentView.tsx    # cash + UPI QR + editable total (PIN)
│  │  ├─ ReceiptView.tsx    # thermal receipt print + A4 PDF + share
│  │  ├─ ProductsView.tsx   # list + product form
│  │  ├─ BarcodeWizard.tsx  # 3-step custom barcode flow
│  │  ├─ LabelSheet.tsx     # A4 label grid (38×25 / 50×30 / 40×30 mm)
│  │  ├─ ReportsView.tsx    # day book + sync status
│  │  ├─ SettingsView.tsx   # store, UPI, behaviour, data
│  │  └─ OnboardingSheet.tsx# first run: store + UPI ID (prefilled volcos@axl)
│  └─ ui/                   # shadcn/ui primitives
├─ hooks/use-pos.ts         # live Dexie queries, wedge scanner, onboarding
├─ lib/
│  ├─ types.ts              # domain types (Paise = integer)
│  ├─ money.ts              # formatting, ₹ parsing, rupees-to-words
│  ├─ pricing.ts            # basis factors, line total, tax portions
│  ├─ upi.ts                # buildUpiUri (spec §15.1), QR render, app deep links
│  ├─ barcode.ts            # SKU gen, Code-128/EAN-13 encode-decode, SVG render
│  ├─ scan.ts               # scan resolution tree (spec §4.1)
│  ├─ sale.ts               # totals, invoice numbering, finalize transaction
│  ├─ receipt.ts            # A4 PDF generation (jsPDF + autotable)
│  ├─ db.ts                 # Dexie schema + sync queue + settings
│  ├─ seed.ts               # optional 15-item demo catalog
│  ├─ i18n.ts               # English + Hindi strings
│  └─ beep.ts               # WebAudio feedback
├─ store/pos.ts             # Zustand (cart draft persisted for crash recovery)
└─ types/global.d.ts        # BarcodeDetector ambient types
```

## UPI payment QR (the core requirement)

- Built exactly per spec §4.6.3/§15.1: `upi://pay?pa=volcos@axl&pn=...&am=487.00&cu=INR&tn=Bill INV-26-00001&tr=INV2600001`
- `pa` validated against `^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$` — default `volcos@axl`, editable in Settings > UPI.
- QR rendered at 512 px, error-correction M, 4-module quiet zone; amount + bill number are shown **outside** the QR; UPI ID + amount repeated as plain text (screenshot-safe).
- Invoice number is reserved when the payment screen opens so `tr` carries the real bill reference.
- Manual confirm + optional UTR (v1 honesty rule, spec §9.4). GPay/PhonePe/Paytm deep links and WhatsApp share included.

## Scanning a barcode off a screen (camera vs screen physics)

Scanning a barcode shown on a phone/laptop screen is the hardest case for any camera
(moiré, glare, fixed-focus webcams). ScanBill handles it as follows:

- **Show to camera** — every custom barcode can be displayed fullscreen on pure white
  (wizard step 2 "Show big", save screen, and a per-product button in Products). The
  overlay runs a **self-test** that rasterizes the SVG and decodes it back
  (BarcodeDetector, ZXing fallback) and shows "Verified scannable on this device".
- **Camera pipeline** — 1920×1080 ideal constraints, native BarcodeDetector on
  Chrome/Android, ZXing fallback with `TRY_HARDER` + explicit format whitelist on
  iOS/Firefox, torch + zoom controls when the device exposes them, live resolution chip.
- **Frame-out dedup** — a code must leave the frame for ≥600 ms before it can fire
  again, so a barcode resting in view cannot machine-gun qty++.
- **Rules of thumb** (also shown in-app under the viewfinder):
  1. Brightness 100% on both devices; tilt the screen to kill glare.
  2. 15–30 cm distance, code inside the white frame.
  3. A **phone camera reads a laptop screen far better than the reverse** — open the
     code on the laptop ("Show to camera"), scan with the phone.
  4. For daily billing, **print labels** and use a USB scanner gun — any keyboard-wedge
     scanner works out of the box (types code + Enter, no drivers needed).
  5. Worst case: type the code in Scan → manual entry.

## Roadmap

- **Phase 2 (Weeks 5–7)** — Supabase auth + catalog/sales sync (drain the existing `syncQueue`), hold/resume bills, returns/credit notes, shift open/close + Z-report, WhatsApp bill share upgrades, low-stock alerts.
- **Phase 3 (Weeks 8–10)** — Razorpay/Cashfree dynamic QR + webhook auto-verification, Bluetooth ESC/POS printer, cash drawer, weighing scale.
- **Phase 4** — PWA service worker installability, Capacitor Android build, Hindi strings expansion, performance pass.

## Local notes

- Invoice numbers: `INV-{yy}-{seq}` from a gap-free local counter. Strict multi-device gap-free numbering is reconciled during Phase 2 sync.
- Demo catalog (15 items) is **not** seeded by default — Settings > Data > "Load demo catalog".
- Camera scanning needs HTTPS/permission; manual entry and wedge scanners work everywhere.
