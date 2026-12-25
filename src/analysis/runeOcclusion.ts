import type { Point } from '../domain/regions';
import { components } from './runeComponents';
import type { RuneMatch } from './runeDetector';
import type { Pixels } from './yanusLocator';

// Native minimap pixels: a 25-pixel purple diamond, black border and white rim.
const CORE_RADIUS = 3;
const RIM_RADIUS = CORE_RADIUS + 2;
const CORE_PIXELS = 25;
const PLAYER_RADIUS = 5.3;
const SEARCH_RADIUS = Math.ceil(PLAYER_RADIUS + CORE_RADIUS);

function covered(x: number, y: number, player: Point) {
  return (x - player.x) ** 2 + (y - player.y) ** 2 <= PLAYER_RADIUS ** 2;
}

// Yellow terrain must not by itself prevent the tracker from rearming.
function hasDarkRing({ width, height, data }: Pixels, center: Point) {
  let count = 0, dark = 0;
  for (let y = Math.max(0, Math.ceil(center.y - 4)); y <= Math.min(height - 1, center.y + 4); y++) {
    for (let x = Math.max(0, Math.ceil(center.x - 4)); x <= Math.min(width - 1, center.x + 4); x++) {
      const distance2 = (x - center.x) ** 2 + (y - center.y) ** 2;
      if (distance2 < 9 || distance2 > 16) continue;
      const i = (y * width + x) * 4;
      count++;
      if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 100) dark++;
    }
  }
  return count >= 10 && dark / count >= 0.75;
}

function* players(image: Pixels) {
  const { width, height, data } = image;
  const yellow = new Uint8Array(width * height);
  for (let p = 0; p < yellow.length; p++) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
    yellow[p] = +(r > 215 && g >= 195 && b < 70 && Math.abs(r - g) < 55);
  }
  for (const { left, top, w, h, queue } of components(yellow, width, height, 4)) {
    if (queue.length < 17 || queue.length > 32 || w < 4 || w > 7 || h < 4 || h > 7) continue;
    const player = { x: left + (w - 1) / 2, y: top + (h - 1) / 2 };
    if (hasDarkRing(image, player)) yield player;
  }
}

function runePurple(data: Pixels['data'], i: number) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  return r >= 155 && b >= 180 && b - r > 8 && r - g > 25;
}

function partialScore({ width, data }: Pixels, cx: number, cy: number, player: Point) {
  if (covered(cx, cy, player) || !runePurple(data, (cy * width + cx) * 4)) return 0;
  let visible = 0, purple = 0, border = 0, black = 0, rim = 0, white = 0;
  for (let dy = -RIM_RADIUS; dy <= RIM_RADIUS; dy++) {
    const span = RIM_RADIUS - Math.abs(dy);
    for (let dx = -span; dx <= span; dx++) {
      const x = cx + dx, y = cy + dy;
      if (covered(x, y, player)) continue;
      const i = (y * width + x) * 4, distance = Math.abs(dx) + Math.abs(dy);
      if (distance <= CORE_RADIUS) {
        visible++;
        if (runePurple(data, i)) purple++;
      } else if (distance === CORE_RADIUS + 1) {
        border++;
        if (data[i] < 75 && data[i + 1] < 65 && data[i + 2] < 100) black++;
      } else {
        rim++;
        if (Math.min(data[i], data[i + 1], data[i + 2]) > 140) white++;
      }
    }
  }
  // Require real overlap, and sufficient independent evidence on all three layers.
  if (visible === CORE_PIXELS || visible < CORE_PIXELS * 0.6 || border < 8 || rim < 8) return 0;
  if (purple / visible < 0.8 || black / border < 0.85 || white / rim < 0.8) return 0;
  return (purple / visible + black / border + white / rim) / 3;
}

function overlapsRune(center: Point, player: Point) {
  for (let dy = -CORE_RADIUS; dy <= CORE_RADIUS; dy++) {
    const span = CORE_RADIUS - Math.abs(dy);
    for (let dx = -span; dx <= span; dx++) {
      if (covered(center.x + dx, center.y + dy, player)) return true;
    }
  }
  return false;
}

export function findOccludedRune(image: Pixels, tracked?: Point): RuneMatch | 'occluded' | null {
  let best: RuneMatch | null = null;
  let obscured = false;
  for (const player of players(image)) {
    if (tracked && overlapsRune(tracked, player)) obscured = true;
    const left = Math.max(RIM_RADIUS, Math.ceil(player.x - SEARCH_RADIUS));
    const top = Math.max(RIM_RADIUS, Math.ceil(player.y - SEARCH_RADIUS));
    const right = Math.min(image.width - 1 - RIM_RADIUS, player.x + SEARCH_RADIUS);
    const bottom = Math.min(image.height - 1 - RIM_RADIUS, player.y + SEARCH_RADIUS);
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const score = partialScore(image, x, y, player);
      if (score > (best?.score ?? 0)) {
        best = { x: x - CORE_RADIUS, y: y - CORE_RADIUS, width: 7, height: 7, score, partial: true };
      }
    }
  }
  return best ?? (obscured ? 'occluded' : null);
}
