import { enlargeTimer } from './timerImage';
import type { Pixels } from './yanusLocator';

/** A single selected icon or its number strip. No Yanus template is required. */
export function buffTimerImage(frame: Pixels) {
  const { width, height, data } = frame;
  const strip = height <= 14 || width > height * 1.3;
  const top = strip ? 0 : Math.floor(height * 0.28);
  const rows = strip ? height : Math.ceil(height * 0.53);
  const ink = new Uint8ClampedArray(width * rows);
  let peak = 0, strongPixels = 0, strongRows = 0, edgePixels = 0;
  for (let y = 0; y < rows; y++) {
    const previous = strongPixels;
    for (let x = 0; x < width; x++) {
      const i = ((y + top) * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const yellow = Math.min(r, g) - b;
      if (Math.min(r, g) <= 70 || Math.abs(r - g) >= 50) continue;
      ink[y * width + x] = yellow;
      if (yellow > 175 && (x === 0 || x === width - 1 || y + top === 0 || y + top === height - 1)) edgePixels++;
      // Ignore decorative gold borders and isolated specks when deciding presence.
      if (x >= width * 0.2 && x < width * 0.8 && yellow >= 60 && Math.abs(r - g) <= 22 && b < 100) {
        strongPixels++;
        peak = Math.max(peak, yellow);
      }
    }
    if (strongPixels > previous) strongRows++;
  }
  if (strongPixels < 4 || strongRows < 3) return null;
  // A cut-off stroke can turn a low number into a different, high-confidence number.
  if (edgePixels >= 2) return { clipped: true } as const;

  // At native size the digits are much brighter than the art behind them.
  // Reduced captures need the faint edges to distinguish adjacent digits.
  let left = width, right = -1;
  for (let i = 0; i < ink.length; i++) {
    ink[i] = peak > 175 ? (ink[i] - 115) * 2.6 : (ink[i] - 15) * 4;
    if (ink[i] > 80) {
      left = Math.min(left, i % width);
      right = Math.max(right, i % width);
    }
  }
  const span = right - left + 1;
  return {
    clipped: false as const,
    width, ink,
    // Enlarge only when the exact glyph mask requires another OCR pass.
    get image() { return enlargeTimer(ink, width, rows, span > width * 0.3); },
    wideLayout: span > width * 0.65 && span > strongRows * 2,
  };
}
