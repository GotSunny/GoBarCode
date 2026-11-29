// Minimal ambient types for the native BarcodeDetector API (Chrome/Edge/Android WebView)
interface DetectedBarcode {
  rawValue: string;
  format: string;
}

declare class BarcodeDetector {
  constructor(options?: { formats?: string[] });
  detect(
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap | ImageDataBlob
  ): Promise<DetectedBarcode[]>;
  static getSupportedFormats(): Promise<string[]>;
}

interface ImageDataBlob {
  width: number;
  height: number;
  data: Uint8ClampedArray | BufferSource;
}

interface Window {
  BarcodeDetector?: typeof BarcodeDetector;
}
