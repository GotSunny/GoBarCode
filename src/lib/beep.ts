// Audio feedback — WebAudio only, no asset files (spec §4.1)
let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, durationMs: number, delayMs = 0, gain = 0.08) {
  const audio = getCtx();
  if (!audio) return;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.frequency.value = freq;
  osc.type = 'sine';
  const t0 = audio.currentTime + delayMs / 1000;
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000);
  osc.connect(g).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + durationMs / 1000);
}

/** Success: one 60 ms beep + green flash is the primary signal (spec §4.1) */
export function beepSuccess(on: boolean) {
  if (on) tone(880, 60);
}

/** Duplicate scan: double beep, "Qty -> 2" */
export function beepDuplicate(on: boolean) {
  if (!on) return;
  tone(880, 60);
  tone(880, 60, 90);
}

/** Unknown barcode: single low beep */
export function beepError(on: boolean) {
  if (on) tone(220, 140, 0, 0.1);
}
