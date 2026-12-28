import type { ProgressMode } from '../domain/HuntTracker';
import type { FrameSize, Region } from '../domain/regions';
import type { Pixels } from './yanusLocator';

// Distances from the bottom edge at the game's native UI scale.
function bottomCenter(size: FrameSize, width: number, top: number, bottom = 0): Region {
  const w = Math.min(size.width, Math.round(width));
  const y = Math.max(0, size.height - Math.round(top));
  const h = Math.max(1, size.height - Math.round(bottom) - y);
  // Keep both edges inside the intended pixels when pixelRegion rounds outwards.
  return {
    x: (Math.floor((size.width - w) / 2) + 0.01) / size.width,
    y: (y + 0.01) / size.height,
    width: (w - 0.02) / size.width,
    height: (h - 0.02) / size.height,
  };
}

export function huntSearchRegion(size: FrameSize) {
  return bottomCenter(size, 192, 160);
}

// HUD scaling can be independent of capture resolution. The pink HP and blue MP
// bars are 17 px tall, centered about 48 and 27 px above the bottom respectively.
function gaugeScale({ width, height, data }: Pixels, gauge: 'hp' | 'mp') {
  const center = gauge === 'hp' ? 48 : 27;
  let rows = 0;
  for (let y = height - 1; y >= 0; y--) {
    let fill = 0;
    for (let x = 0; x < width / 2; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const matches = gauge === 'hp'
        ? r > 155 && r - g > 65 && r - b > 34 && b > g + 12
        : b > 145 && b - r > 55 && g > 125 && b >= g - 35;
      if (matches) fill++;
    }
    if (fill >= 12) {
      rows++;
    } else if (rows) {
      const scale = (height - y - 1 - rows / 2) / center;
      if (scale >= 0.4 && scale <= 3 && Math.abs(rows / scale - 17) <= 5) {
        return Math.abs(scale - 1) < 0.07 ? 1 : scale;
      }
      rows = 0;
    }
  }
}

export function automaticHuntRegion(size: FrameSize, mode: ProgressMode, hud: Pixels): Region {
  const scale = gaugeScale(hud, 'hp') ?? gaugeScale(hud, 'mp') ?? Math.min(3, Math.max(0.4, size.height / 1080));
  // Leave a gap between the two crops so MP changes cannot arm EXP tracking.
  return mode === 'experience'
    ? bottomCenter(size, 224 * scale, 14 * scale)
    : bottomCenter(size, 210 * scale, 38 * scale, 16 * scale);
}
