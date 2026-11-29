'use client';

// Scan screen (primary) — spec §5.1: camera viewfinder, manual entry, live cart preview,
// always-visible View Bill bar. Scanning continues while the cart preview is open.
//
// Camera scanning reliability notes (screen-to-screen scanning is the hardest case):
//  - request the highest available video resolution (bar modules are only a few px
//    when photographing a phone/laptop screen at 1280px; 1920px + zoom helps a lot)
//  - native BarcodeDetector on Chrome/Android; ZXing fallback with TRY_HARDER +
//    ALSO_INVERTED hints for iOS Safari / Firefox / low-contrast captures
//  - torch + optical zoom controls when the device exposes them
//  - a code must leave the frame before it can re-fire, so a barcode resting in
//    view cannot machine-gun qty++ (AppShell's 1.5 s duplicate window stays intact)
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DecodeHintType } from '@zxing/library';
import { usePos, cartTotals } from '@/store/pos';
import { L, SCAN_TIPS } from '@/lib/i18n';
import { formatPaise, formatQty } from '@/lib/money';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScanLine, Camera, CameraOff, Keyboard, QrCode, Eye, Flashlight, FlashlightOff, HelpCircle } from 'lucide-react';

const FORMATS = [
  'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'codabar', 'qr_code', 'data_matrix',
];

/** A detected code must have been OUT of frame for at least this long before it can fire again. */
const REFIRE_GAP_MS = 600;
const MIN_EMIT_INTERVAL_MS = 1200;

interface ZXControls { stop(): void }

interface ZoomCaps { min: number; max: number; step: number }

export default function ScanView({
  onManualScan,
  onOpenWizard,
}: {
  onManualScan: (code: string) => void;
  onOpenWizard: () => void;
}) {
  const cart = usePos((s) => s.cart);
  const billDiscount = usePos((s) => s.billDiscountPaise);
  const navigate = usePos((s) => s.navigate);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<number | null>(null);
  const zxRef = useRef<ZXControls | null>(null);
  const [cameraState, setCameraState] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const [manual, setManual] = useState('');
  const [resolution, setResolution] = useState('');
  const [torchOn, setTorchOn] = useState(false);
  const [torchAvail, setTorchAvail] = useState(false);
  const [zoom, setZoom] = useState<ZoomCaps | null>(null);
  const [zoomValue, setZoomValue] = useState(1);

  // Frame-out dedup: same code re-fires only after it disappeared from the frame.
  const emitState = useRef({ code: '', t: 0, clearedAt: 0 });
  const onScanProp = useRef(onManualScan);
  useEffect(() => {
    onScanProp.current = onManualScan;
  }, [onManualScan]);

  const emit = useCallback((code: string) => {
    const now = Date.now();
    const st = emitState.current;
    if (code === st.code) {
      const sinceEmit = now - st.t;
      const wasOutOfFrame = st.clearedAt > st.t + REFIRE_GAP_MS;
      if (sinceEmit < MIN_EMIT_INTERVAL_MS || !wasOutOfFrame) return;
    }
    st.code = code;
    st.t = now;
    onScanProp.current(code);
  }, []);

  const totals = cartTotals(cart, billDiscount);

  useEffect(() => () => stopCamera(), []);

  function stopCamera() {
    if (loopRef.current) window.clearTimeout(loopRef.current);
    loopRef.current = null;
    zxRef.current?.stop();
    zxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraState('off');
    setTorchOn(false);
    setTorchAvail(false);
    setZoom(null);
    setResolution('');
  }

  async function startCamera() {
    setCameraState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('No video element');
      video.srcObject = stream;
      await video.play();
      setCameraState('on');

      // torch / zoom when the camera supports them (phone rear cams do)
      const track = stream.getVideoTracks()[0];
      if (track?.getCapabilities) {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          torch?: boolean;
          zoom?: { min: number; max: number; step?: number };
        };
        if (caps.torch) setTorchAvail(true);
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          const min = caps.zoom.min;
          const max = caps.zoom.max;
          setZoom({ min, max, step: caps.zoom.step || (max - min) / 10 });
          setZoomValue((track.getSettings().zoom as number | undefined) ?? min);
        }
      }

      if (typeof window !== 'undefined' && window.BarcodeDetector) {
        // Primary: native BarcodeDetector (Chrome/Edge/Android WebView)
        const detector = new window.BarcodeDetector({ formats: FORMATS });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const found = await detector.detect(videoRef.current);
            if (found.length > 0) {
              emit(found[0].rawValue);
            } else {
              emitState.current.clearedAt = Date.now();
            }
          } catch {
            /* frame not ready — ignore */
          }
          loopRef.current = window.setTimeout(() => void tick(), 120);
        };
        void tick();
      } else {
        // Fallback: @zxing/browser (iOS Safari, Firefox)
        const [{ BrowserMultiFormatReader }, zx] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        const hints = new Map<DecodeHintType, unknown>();
        hints.set(zx.DecodeHintType.POSSIBLE_FORMATS, [
          zx.BarcodeFormat.CODE_128, zx.BarcodeFormat.EAN_13, zx.BarcodeFormat.EAN_8,
          zx.BarcodeFormat.UPC_A, zx.BarcodeFormat.UPC_E, zx.BarcodeFormat.CODE_39,
          zx.BarcodeFormat.ITF, zx.BarcodeFormat.CODABAR, zx.BarcodeFormat.QR_CODE,
          zx.BarcodeFormat.DATA_MATRIX,
        ]);
        hints.set(zx.DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(
          hints as Map<DecodeHintType, any>,
          { delayBetweenScanAttempts: 80, delayBetweenScanSuccess: 400 }
        );
        const controls = await reader.decodeFromVideoElement(video, (result) => {
          const text = result?.getText?.();
          if (text) {
            emit(text);
          } else {
            emitState.current.clearedAt = Date.now();
          }
        });
        zxRef.current = controls as unknown as ZXControls;
      }
    } catch (e) {
      setCameraState('error');
      toast.error(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'Camera permission denied. Manual entry and USB scanners still work.'
          : 'Camera unavailable — use manual entry or a USB scanner.'
      );
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] } as unknown as MediaTrackConstraints);
      setTorchOn((v) => !v);
    } catch {
      toast.error('Torch not available on this camera');
    }
  }

  async function applyZoom(v: number) {
    setZoomValue(v);
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ zoom: v }] } as unknown as MediaTrackConstraints);
    } catch {
      /* zoom vanished — ignore */
    }
  }

  const cameraLive = cameraState === 'on';

  return (
    <div className="flex flex-col gap-4">
      {/* Viewfinder */}
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm" aria-label="Barcode scanner">
        <div className="relative aspect-[4/3] w-full bg-[oklch(0.25_0.02_55)]">
          <video
            ref={videoRef}
            className={`h-full w-full object-cover ${cameraLive ? '' : 'hidden'}`}
            playsInline
            muted
            aria-label="Camera preview"
          />
          {!cameraLive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-secondary-foreground">
              <ScanLine className="h-10 w-10 opacity-70" aria-hidden="true" />
              <p className="text-sm">{cameraState === 'error' ? 'Camera not available' : 'Camera is off'}</p>
              {cameraState !== 'starting' && (
                <Button onClick={() => void startCamera()} variant="secondary" size="sm">
                  <Camera className="mr-1.5 h-4 w-4" aria-hidden="true" /> Start camera / कैमरा चालू करें
                </Button>
              )}
              {cameraState === 'starting' && <p className="text-xs">Starting…</p>}
            </div>
          )}
          {/* ROI frame */}
          {cameraLive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-24 w-56 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
            </div>
          )}
          {/* live status + camera controls */}
          {cameraLive && (
            <>
              <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-2">
                <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-1 text-[10px] font-medium text-white">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  {L.scanning.split(' / ')[0]}
                </span>
                {resolution && (
                  <span className="rounded-full bg-black/60 px-2 py-1 font-mono text-[10px] text-white/80">{resolution}</span>
                )}
              </div>
              <div className="absolute right-2 top-2 flex flex-col items-end gap-2">
                {torchAvail && (
                  <button
                    onClick={() => void toggleTorch()}
                    className={`flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white ${torchOn ? 'text-amber-300' : ''}`}
                    aria-label={torchOn ? 'Turn torch off' : 'Turn torch on'}
                    aria-pressed={torchOn}
                  >
                    {torchOn ? <Flashlight className="h-5 w-5" aria-hidden="true" /> : <FlashlightOff className="h-5 w-5" aria-hidden="true" />}
                  </button>
                )}
              </div>
              {zoom && (
                <div className="absolute inset-x-4 bottom-2">
                  <input
                    type="range"
                    className="h-11 w-full accent-white"
                    min={zoom.min}
                    max={zoom.max}
                    step={zoom.step}
                    value={zoomValue}
                    onChange={(e) => void applyZoom(Number(e.target.value))}
                    aria-label="Camera zoom"
                  />
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
          <p className="text-xs text-muted-foreground">{L.scanHint}</p>
          <div className="flex gap-2">
            {cameraLive ? (
              <Button size="sm" variant="outline" onClick={stopCamera}>
                <CameraOff className="mr-1 h-4 w-4" aria-hidden="true" /> Stop
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={onOpenWizard}>
              <QrCode className="mr-1 h-4 w-4" aria-hidden="true" /> {L.customBarcode.split(' / ')[0]}
            </Button>
          </div>
        </div>
        {/* Troubleshooting tips */}
        <details className="border-t bg-accent/70 px-3 py-2 text-xs">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-accent-foreground select-none">
            <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {L.scanTrouble}
          </summary>
          <ul className="mt-2 space-y-1 text-accent-foreground/90">
            {SCAN_TIPS.map((tip) => (
              <li key={tip}>• {tip}</li>
            ))}
          </ul>
        </details>
      </section>

      {/* Manual entry */}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const code = manual.trim();
          if (!code) return;
          onManualScan(code);
          setManual('');
        }}
      >
        <Input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder={L.enterCode}
          aria-label={L.enterCode}
          className="h-11 flex-1 font-mono"
          inputMode="text"
        />
        <Button type="submit" className="h-11 min-w-[44px]">
          <Keyboard className="mr-1 h-4 w-4" aria-hidden="true" /> Add / जोड़ें
        </Button>
      </form>

      {/* Cart preview */}
      <section className="rounded-2xl border bg-card shadow-sm" aria-label="Cart preview">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">
            {L.cart} ({cart.length})
          </p>
          <p className="text-sm font-bold">{formatPaise(totals.payable)}</p>
        </div>
        <div className="scroll-slim max-h-44 overflow-y-auto">
          {cart.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              Cart is empty — scan or type a code / कार्ट खाली है
            </p>
          ) : (
            cart.map((line) => (
              <div key={line.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{line.nameSnapshot}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {line.baseUnit === 'pc' ? `× ${line.quantityBase}` : formatQty(line.quantityBase, line.baseUnit)}
                </span>
                <span className="shrink-0 font-medium">{formatPaise(line.lineTotal)}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Sticky View Bill bar */}
      <div className="sticky bottom-16 z-10">
        <Button
          className="h-12 w-full text-base font-semibold shadow-lg"
          disabled={cart.length === 0}
          onClick={() => navigate('cart')}
        >
          <Eye className="mr-2 h-5 w-5" aria-hidden="true" />
          {L.viewBill.split(' / ')[0]} {formatPaise(totals.payable)}
        </Button>
      </div>
    </div>
  );
}
