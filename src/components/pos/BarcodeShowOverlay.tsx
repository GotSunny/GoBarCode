'use client';

// Fullscreen "Show to camera" display — spec §4.3 companion flow.
// Shows a barcode as LARGE as the screen allows on pure white, so another
// device's camera (phone or laptop) or a handheld scanner can read it straight
// off this screen. Includes an on-device self-test that proves the rendered
// code actually decodes, plus tips for the camera-vs-screen physics
// (brightness, distance, glare, moiré).
import { useEffect, useMemo, useRef, useState } from 'react';
import { barcodeToSvg } from '@/lib/barcode';
import { L } from '@/lib/i18n';
import { X, CheckCircle2, Sun } from 'lucide-react';

interface WakeLockSentinel {
  release(): Promise<void>;
}

export default function BarcodeShowOverlay({
  payload,
  symbology,
  title,
  onClose,
}: {
  payload: string;
  symbology: 'code128' | 'ean13';
  title?: string;
  onClose: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [selfTest, setSelfTest] = useState<'pending' | 'pass' | 'fail'>('pending');
  const [value, setValue] = useState<string>('');

  // Fluid (viewBox-only) SVG stretched to the full container width —
  // much larger module size than the wizard's inline preview. Falls back to
  // Code-128 if the requested symbology rejects the payload (e.g. a typed
  // 13-digit code with a bad EAN check digit).
  const svg = useMemo(() => {
    const render = (sym: 'code128' | 'ean13') =>
      barcodeToSvg(payload, sym, { height: 22, scale: 6, padding: 16, fluid: true });
    try {
      return render(symbology);
    } catch {
      try {
        return render('code128');
      } catch {
        return '';
      }
    }
  }, [payload, symbology]);

  // Escape to close + body scroll lock + keep the screen awake while showing
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    let lock: WakeLockSentinel | null = null;
    const requestLock = () => {
      if (!('wakeLock' in navigator)) return;
      (navigator as Navigator & { wakeLock: { request(t: 'screen'): Promise<WakeLockSentinel> } })
        .wakeLock.request('screen')
        .then((l) => {
          lock = l;
        })
        .catch(() => {});
    };
    requestLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      document.body.style.overflow = prevOverflow;
      void lock?.release().catch(() => {});
    };
  }, [onClose]);

  // Self-test: rasterize our own SVG on a canvas and decode it back with the
  // same engines the scanner uses (native BarcodeDetector, else ZXing).
  // Proves the displayed code is valid — if this passes but the camera still
  // fails, the problem is optics (brightness / glare / distance / focus).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const svgEl = wrapRef.current?.querySelector('svg');
      if (!svgEl) return;
      try {
        const vb = svgEl.viewBox.baseVal;
        const xml = new XMLSerializer().serializeToString(svgEl);
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('svg load'));
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
        });
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = Math.round((1200 * vb.height) / vb.width);
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('no 2d ctx');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        let got: string | null = null;
        if (typeof window !== 'undefined' && window.BarcodeDetector) {
          const d = new window.BarcodeDetector({ formats: ['code_128', 'ean_13'] });
          const found = await d.detect(c);
          if (found.length > 0) got = found[0].rawValue;
        }
        if (!got) {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          got = reader.decodeFromCanvas(c).getText();
        }
        if (cancelled) return;
        setValue(got);
        setSelfTest(got === payload ? 'pass' : 'fail');
      } catch {
        if (!cancelled) setSelfTest('fail');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [payload]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-white text-black"
      role="dialog"
      aria-modal="true"
      aria-label="Show barcode to camera"
    >
      {/* header */}
      <div className="flex items-center justify-between gap-3 px-4 pt-4">
        <p className="truncate text-sm font-semibold">{L.showToCamera.split(' / ')[0]}</p>
        <button
          onClick={onClose}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-black/15"
          aria-label="Close"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* the code, as big as the screen allows */}
      <div ref={wrapRef} className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-4 py-2">
        {title && <p className="max-w-full truncate text-lg font-bold sm:text-xl">{title}</p>}
        {svg && (
          <div
            className="w-full max-w-2xl [&_svg]:h-auto [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
            aria-hidden="true"
          />
        )}
        <p className="break-all text-center font-mono text-2xl font-bold tracking-wider sm:text-3xl">{payload}</p>
        {selfTest === 'pass' && (
          <p className="flex items-center gap-1.5 rounded-full bg-black/5 px-3 py-1 text-xs font-medium">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {L.verified} {value !== payload ? `(${value})` : ''}
          </p>
        )}
        {selfTest === 'fail' && (
          <p className="text-xs font-medium text-red-700">Self-test failed on this device — please report a bug</p>
        )}
        <p className="max-w-md text-center text-xs text-black/60">{L.typeIfFail}</p>
      </div>

      {/* tips */}
      <div
        className="shrink-0 border-t border-black/10 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3"
      >
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
          <Sun className="h-4 w-4" aria-hidden="true" /> Scanning a screen? / स्क्रीन स्कैन कर रहे हैं?
        </p>
        <ul className="space-y-0.5 text-[11px] leading-snug text-black/70">
          <li>• Set brightness 100% on this screen and tilt slightly to kill glare / ब्राइटनेस 100%, चमक से बचें</li>
          <li>• Hold the other camera 15–30 cm away, steady / दूसरा कैमरा 15–30 सेमी दूर स्थिर रखें</li>
          <li>• A phone camera reads this laptop screen far better than the reverse / फोन से लैपटॉप स्क्रीन पढ़ें</li>
        </ul>
      </div>
    </div>
  );
}
