import type { ProgressMode } from '../domain/HuntTracker';
import type { FrameSize, Region } from '../domain/regions';
import type { Pixels } from './yanusLocator';

function strip(size: FrameSize, center: number, bottom: number, width: number, height: number): Region {
  const w = Math.min(size.width, Math.round(width));
  const h = Math.min(size.height, Math.round(height));
  const x = Math.max(0, Math.min(size.width - w, Math.floor(center - w / 2)));
  const y = Math.max(0, Math.min(size.height, Math.round(bottom)) - h);
  // Keep both edges inside the intended pixels when pixelRegion rounds outwards.
  return {
    x: (x + 0.01) / size.width,
    y: (y + 0.01) / size.height,
    width: (w - 0.02) / size.width,
    height: (h - 0.02) / size.height,
  };
}

export function huntSearchRegion(size: FrameSize) {
  // Include the left end of both gauges even when the hotkeys push them left.
  const scale = Math.min(2, Math.max(1, size.height / 1080));
  return strip(size, size.width / 2, size.height, 480 * scale, 160 * scale);
}

// The EXP line stays centered in the game window, independently of the
// gauges. Its seven rows of glyphs repeat at integer UI scales.
function experienceLine({ data, width, height }: Pixels, gauge?: { centerY: number; scale: number }) {
  function bright(x: number, y: number) {
    const i = (y * width + x) * 4;
    return data[i] >= 200 && data[i + 1] >= 200 && data[i + 2] >= 96;
  }

  // With a gauge anchor the line can only be below MP. This excludes
  // hotkey labels and the white HP/MP digits even on noisy video frames.
  const limit = gauge ? gauge.centerY + 11 * gauge.scale : height - 112;
  let rows = 0;
  for (let y = height - 1; y >= Math.max(0, limit); y--) {
    let strokes = 0, white = false;
    for (let x = 0; x < width; x++) {
      const next = bright(x, y);
      if (next && !white) strokes++;
      white = next;
    }
    if (strokes >= 6) {
      rows++;
      continue;
    }
    const scale = rows / 7;
    rows = 0;
    if (scale !== 1 && scale !== 2 && scale !== 3) continue;

    const bottom = y + 1 + 9 * scale;
    if (gauge && Math.abs(bottom - gauge.centerY - 26 * scale) > 4 * scale) continue;

    // Find the text span, skipping isolated highlights on the fill.
    let start = -1, end = -1;
    for (let x = 0; x < width; x++) {
      // Commas and the decimal point only have ink on the last rows.
      let row = 1;
      while (row <= 7 * scale && !bright(x, y + row)) row += scale;
      if (row > 7 * scale) continue;
      if (start < 0 || x - end > 10 * scale) {
        if (end - start >= 32 * scale) break;
        start = x;
      }
      end = x;
    }
    if (end - start >= 32 * scale && end - start <= 212 * scale) {
      return { center: (start + end + 1) / 2, bottom, scale };
    }
  }
}

interface Band { hp: boolean; left: number; centerY: number; height: number; width: number }

// Collect solid rectangles, not the total number of pink/blue pixels on each
// row. The left edge stays fixed as HP and MP drain and digits split the fill.
function gaugeBands({ data, width, height }: Pixels, hp: boolean) {
  const bands: Band[] = [];
  const lengths = new Uint16Array(width);
  for (let y = 0; y <= height; y++) {
    let run = 0, depth = 0;
    for (let x = 0; x <= width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const fill = x < width && y < height && (hp
        ? r > 155 && r - g > 65 && r - b > 34 && b > g + 12
        : b > 145 && b - r > 55 && g > 125 && b >= g - 35);
      const ended = !fill && x < width ? lengths[x] : 0;
      if (ended !== depth) {
        if (run >= 10 && depth >= 6 && depth <= 53) {
          bands.push({ hp, left: x - run, centerY: y - depth / 2, height: depth, width: run });
        }
        run = 0;
        depth = ended;
      }
      run++;
      if (x < width) lengths[x] = fill ? lengths[x] + 1 : 0;
    }
  }
  return bands;
}

function gaugePosition(hud: Pixels) {
  const hp = gaugeBands(hud, true), mp = gaugeBands(hud, false);
  let best, score = -Infinity;
  // At native size the gauges are 197 x 17 with their centers 21 px apart.
  // Measure scale from the gauges themselves, never from the window border.
  for (const band of [...hp, ...mp]) {
    const pair = band.hp && mp.find(m => Math.abs(m.left - band.left) <= 4 &&
      Math.abs(m.height - band.height) <= 3 && Math.abs(m.centerY - band.centerY - 21 * m.height / 17) <= 3);
    let scale = pair ? (pair.centerY - band.centerY) / 21 : band.height / 17;
    if (Math.abs(scale - Math.round(scale)) < 0.08) scale = Math.round(scale);
    const centerY = pair ? pair.centerY : band.centerY + (band.hp ? 21 * scale : 0);
    const centerX = band.left + 98.5 * scale;
    const shift = Math.abs(centerX - hud.width / 2);
    if (shift > 84 * scale || centerY > hud.height - 15 * scale) continue;
    const quality = (pair ? 200 : 0) + Math.min(60, band.width / scale) - shift / scale;
    if (quality > score) {
      score = quality;
      best = { centerX: shift <= 4 * scale ? hud.width / 2 : centerX, centerY, scale };
    }
  }
  return best;
}

export function automaticHuntRegion(size: FrameSize, mode: ProgressMode, hud: Pixels): Region {
  const x = Math.floor((size.width - hud.width) / 2), y = size.height - hud.height;
  const gauge = gaugePosition(hud);
  if (mode === 'experience') {
    const line = experienceLine(hud, gauge);
    if (line) return strip(size, x + line.center, y + line.bottom, 224 * line.scale, 14 * line.scale);
  }
  const scale = gauge?.scale ?? Math.min(3, Math.max(0.4, size.height / 1080));
  const centerY = gauge ? y + gauge.centerY : size.height - 27 * scale;
  return mode === 'experience'
    ? strip(size, size.width / 2, centerY + 27 * scale, 224 * scale, 14 * scale)
    : strip(size, gauge ? x + gauge.centerX : size.width / 2, centerY + 11 * scale, 210 * scale, 22 * scale);
}
