import type { FrameSize, Region } from '../domain/regions';
import type { Pixels } from './yanusLocator';

export function boosterSearchRegion({ width, height }: FrameSize): Region {
  // The game UI can stay at native scale even when the window size changes.
  const scale = Math.min(3, Math.max(1.5, height / 1080 + 0.25));
  const w = Math.min(width, Math.ceil(304 * scale));
  return { x: (width - w) / (2 * width), y: 0, width: w / width, height: Math.min(1, 156 * scale / height) };
}

// Seven segments clockwise from the top, then the middle. The first segment
// fades to white. All offsets are relative to the yellow decimal point.
const DIGITS = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
const SEGMENTS = [
  [0, -26, 1], [6.5, -19, 0], [6.5, -6, 0], [0, 0, 1],
  [-6.5, -6, 0], [-6.5, -19, 0], [0, -13, 1],
];
const CENTERS = [-38, -18, 14, 35];

export interface BoosterTimer {
  bounds: Region;
  centiseconds: number | null;
}

function yellow(data: Pixels['data'], i: number) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  return r > 138 && g > 94 && r - b > 54 && g - b > 16 && r >= g - 12;
}

function readPanel(frame: Pixels, x: number, y: number, scale: number) {
  const { data, width } = frame;
  function light(dx: number, dy: number) {
    const i = (Math.round(y + dy * scale) * width + Math.round(x + dx * scale)) * 4;
    return Math.min(data[i], data[i + 1] * 1.3);
  }
  // Black gaps around the dot and inside the two lobes of every digit.
  if (light(-5, 0) > 115 || light(0, -6) > 115 || light(0, -17) > 115) return null;
  for (const center of CENTERS) {
    if (light(center, -19) > 115 || light(center, -6) > 115) return null;
  }

  // The left part of the panel contains the small white clock and label.
  let white = 0, dark = 0;
  for (let dy = -26; dy <= -15; dy += 2) for (let dx = -120; dx < -60; dx += 2) {
    const i = (Math.round(y + dy * scale) * width + Math.round(x + dx * scale)) * 4;
    if (Math.min(data[i], data[i + 1], data[i + 2]) > 145) white++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 112) dark++;
  }
  if (white < 6 || dark < 65) return null;

  let value = 0, score = 0;
  for (const center of CENTERS) {
    let bits = 0;
    for (const [index, [dx, dy, horizontal]] of SEGMENTS.entries()) {
      const sx = center + dx, u = horizontal ? 2.5 : 0, v = horizontal ? 0 : 2.5;
      const brightness = (light(sx - u, dy - v) + light(sx, dy) + light(sx + u, dy + v)) / 3;
      if (brightness >= 132) bits |= 1 << index;
      score += Math.abs(brightness - 132);
    }
    if (center === CENTERS[0] && !bits) continue;
    const digit = DIGITS.indexOf(bits);
    if (digit < 0) return { score: 0, centiseconds: null };
    value = value * 10 + digit;
  }
  return { score, centiseconds: value };
}

export function readBooster(frame: Pixels): BoosterTimer | null {
  const { width, height, data } = frame;
  let best: BoosterTimer | null = null;
  let bestScore = -1;
  // Scan a narrow strip just right of center. A square dot between the
  // seconds and hundredths anchors the display even with a window title bar.
  const right = Math.min(width - 1, Math.ceil(width / 2) + 88);
  for (let y = 30; y < height - 5; y++) for (let x = Math.floor(width / 2); x < right; x++) {
    if (!yellow(data, (y * width + x) * 4)) continue;
    const start = x;
    while (x < right && yellow(data, (y * width + x) * 4)) x++;
    const w = x - start;
    if (w < 2 || w > 18) continue;
    const cx = (start + x - 1) / 2;
    let top = y, bottom = y;
    const column = Math.round(cx);
    while (top > y - 12 && yellow(data, ((top - 1) * width + column) * 4)) top--;
    while (bottom < Math.min(height - 1, y + 12) && yellow(data, ((bottom + 1) * width + column) * 4)) bottom++;
    const h = bottom - top + 1;
    if (Math.floor((top + bottom) / 2) !== y || h < 2 || h > 18 || Math.abs(w - h) > 1 + w * 0.3) continue;
    const cy = (top + bottom) / 2;
    for (let step = 20; step <= 120; step++) {
      const scale = step / 40;
      if (Math.abs(cx - width / 2 - 22 * scale) > 7 + scale * 3 ||
          Math.abs((w + h) / 2 - 5 * scale) > 1.8 + scale ||
          cy < 48 * scale || cy > 140 * scale + 50 ||
          cx < 131 * scale || cx + 72 * scale > width || cy + 16 * scale > height) continue;
      const result = readPanel(frame, cx, cy, scale);
      if (!result || result.score <= bestScore) continue;
      bestScore = result.score;
      best = {
        centiseconds: result.centiseconds,
        bounds: { x: cx - 131 * scale, y: cy - 39 * scale, width: 203 * scale, height: 55 * scale },
      };
    }
  }
  return best;
}
