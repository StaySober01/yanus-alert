import type { Region } from '../domain/regions';

export interface Pixels { width: number; height: number; data: Uint8ClampedArray | Uint8Array }
export interface LocatedIcon { bounds: Region; score: number }
export interface LocateResult { icon: LocatedIcon | null; ambiguous: boolean; candidates: number }
export interface IconLocator { locate(frame: Pixels): LocateResult }
interface Sample { dx: number; dy: number; value: number }
interface Pattern { width: number; height: number; coarse: Sample[]; fine: Sample[] }

/** Sample-based baseline, not a trained classifier. Scores are correlations, not probabilities. */
export const ICON_WIDTHS = [17, 18, 19, 20, 22, 24, 26, 29, 32, 36, 40, 44, 48, 58];
const MIN_SCORE = 0.78;
function intensity(data: Pixels['data'], index: number) { return (data[index] + data[index + 1] + data[index + 2]) / 3; }
function samples(template: Pixels, width: number, height: number, step: number): Sample[] {
  const result: Sample[] = [];
  if (width < 29) {
    // Antialias when reducing the reference; repeated original pixels do not match a reduced screenshot.
    for (let y = 2; y < height - 2; y += step === 1 ? 1 : 2) for (let x = 2; x < width - 2; x += step === 1 ? 1 : 2) {
      if (y >= height * 0.3 && y < height * 0.8) continue;
      const sx = (x + 0.5) * template.width / width - 0.5, sy = (y + 0.5) * template.height / height - 0.5;
      const rx = template.width / width, ry = template.height / height;
      let sum = 0, weights = 0;
      for (let iy = Math.max(0, Math.ceil(sy - ry)); iy <= Math.min(template.height - 1, Math.floor(sy + ry)); iy++) for (let ix = Math.max(0, Math.ceil(sx - rx)); ix <= Math.min(template.width - 1, Math.floor(sx + rx)); ix++) {
        const weight = (1 - Math.abs(ix - sx) / rx) * (1 - Math.abs(iy - sy) / ry);
        sum += intensity(template.data, (iy * template.width + ix) * 4) * weight; weights += weight;
      }
      result.push({ dx: x, dy: y, value: sum / weights });
    }
    return result;
  }
  for (let y = 2; y < template.height - 2; y += step) for (let x = 2; x < template.width - 2; x += step) {
    // Observed timer/outline occupies the central band. UI outer borders are excluded too.
    if (y >= 10 && y < 25 && x >= 5 && x < 25) continue;
    result.push({ dx: Math.floor((x + 0.5) * width / template.width), dy: Math.floor((y + 0.5) * height / template.height), value: intensity(template.data, (y * template.width + x) * 4) });
  }
  return result;
}
// Template statistics do not change between candidate positions.
function compile(points: Sample[], stride: number) {
  const offsets = Int32Array.from(points, p => p.dy * stride + p.dx);
  const values = Float64Array.from(points, p => p.value);
  let sum = 0, squares = 0;
  for (const v of values) { sum += v; squares += v * v; }
  return { offsets, values, sum, variance: squares - sum * sum / points.length };
}
function correlation(gray: Float32Array, start: number, pattern: ReturnType<typeof compile>): number {
  const { offsets, values, sum, variance } = pattern;
  let a = 0, aa = 0, ab = 0;
  const n = offsets.length;
  for (let i = 0; i < n; i++) {
    const value = gray[start + offsets[i]];
    a += value; aa += value * value; ab += value * values[i];
  }
  const denominator = (aa - a * a / n) * variance;
  return denominator > 1 ? (ab - a * sum / n) / Math.sqrt(denominator) : 0;
}
function overlap(a: Region, b: Region) {
  const area = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return area / Math.min(a.width * a.height, b.width * b.height);
}

// A tile owns matches whose top-left pixel is in the tile. Keep *all* matches,
// including suppressed ones, so moving or duplicate icons still compete globally.
const TILE = 32;
class SearchGrid {
  private columns: number;
  private tiles: LocatedIcon[][];
  private dirty: Uint8Array;
  private gray: Float32Array;
  private yellow: Uint32Array;
  private previous: Uint16Array;
  private patterns;
  private reach: number;

  constructor(readonly width: number, readonly height: number, patterns: Pattern[]) {
    this.columns = Math.ceil(width / TILE);
    this.tiles = Array.from({ length: this.columns * Math.ceil(height / TILE) }, () => []);
    this.dirty = new Uint8Array(this.tiles.length);
    this.gray = new Float32Array(width * height);
    this.yellow = new Uint32Array((width + 1) * (height + 1));
    this.previous = new Uint16Array(width * height).fill(0xffff);
    this.patterns = patterns.map(p => ({
      width: p.width, height: p.height, coarse: compile(p.coarse, width), fine: compile(p.fine, width),
    }));
    this.reach = Math.ceil((Math.max(...patterns.map(p => Math.max(p.width, p.height))) - 1) / TILE);
  }

  search(data: Pixels['data']) {
    const { gray, yellow, width, height, previous, columns, dirty } = this;
    const stride = width + 1;
    dirty.fill(0);
    for (let y = 0; y < height; y++) {
      let row = 0;
      const tileRow = Math.floor(y / TILE) * columns;
      for (let x = 0; x < width; x++) {
        const pixel = y * width + x, index = pixel * 4;
        const r = data[index], g = data[index + 1], b = data[index + 2];
        const isYellow = Number(r > 95 && g > 90 && b < 140 && Math.min(r, g) - b > 35);
        row += isYellow;
        yellow[(y + 1) * stride + x + 1] = yellow[y * stride + x + 1] + row;
        // Exact representation of both inputs to matching, without a hash collision.
        const key = (r + g + b) * 2 + isYellow;
        if (key === previous[pixel]) continue;
        previous[pixel] = key;
        gray[pixel] = (r + g + b) / 3;
        dirty[tileRow + Math.floor(x / TILE)] = 1;
      }
    }

    // Also invalidate every possible origin of an icon straddling a changed tile.
    // Ascending order means newly marked earlier tiles never propagate again.
    for (let i = 0; i < dirty.length; i++) {
      if (!dirty[i]) continue;
      const left = Math.min(i % columns, this.reach);
      for (let j = i; j >= 0 && j >= i - columns * this.reach; j -= columns) dirty.fill(1, j - left, j + 1);
    }
    const matches: LocatedIcon[] = [];
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (dirty[i]) {
        tile.length = 0;
        this.scan(i % columns * TILE, Math.floor(i / columns) * TILE, tile);
      }
      for (const match of tile) matches.push(match);
    }
    return matches;
  }

  private scan(x0: number, y0: number, matches: LocatedIcon[]) {
    const { gray, yellow, width, height } = this;
    const stride = width + 1;
    for (const pattern of this.patterns) {
      const { width: w, height: h } = pattern;
      const x1 = Math.min(x0 + TILE - 1, width - w), y1 = Math.min(y0 + TILE - 1, height - h);
      if (x1 < x0 || y1 < y0) continue;
      const left = Math.floor(w * 0.2), right = Math.ceil(w * 0.8);
      const top = Math.floor(h * 0.3), bottom = Math.ceil(h * 0.8);
      const minYellow = Math.max(2, Math.round(w * h * 0.005));
      const maxYellow = w * h * 0.3;
      // A tile with too little yellow cannot contain a numbered icon at this scale.
      const total = yellow[(y1 + bottom) * stride + x1 + right] - yellow[(y0 + top) * stride + x1 + right]
        - yellow[(y1 + bottom) * stride + x0 + left] + yellow[(y0 + top) * stride + x0 + left];
      if (total < minYellow) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const count = yellow[(y + bottom) * stride + x + right] - yellow[(y + top) * stride + x + right] - yellow[(y + bottom) * stride + x + left] + yellow[(y + top) * stride + x + left];
        if (count < minYellow || count > maxYellow) continue;
        if (correlation(gray, y * width + x, pattern.coarse) < 0.58) continue;
        const score = correlation(gray, y * width + x, pattern.fine);
        if (score >= MIN_SCORE) matches.push({ bounds: { x, y, width: w, height: h }, score });
      }
    }
  }
}

export class YanusLocator implements IconLocator {
  private patterns: Pattern[];
  constructor(template: Pixels) {
    if (template.width !== 29 || template.height !== 32) throw new Error('지원하는 솔 야누스 기준 이미지는 29 × 32 픽셀입니다.');
    this.patterns = ICON_WIDTHS.map(width => {
      const height = Math.round(width * template.height / template.width);
      return { width, height, coarse: samples(template, width, height, 3), fine: samples(template, width, height, 1) };
    });
  }
  private grid?: SearchGrid;
  locate({ width, height, data }: Pixels): LocateResult {
    if (!this.grid || this.grid.width !== width || this.grid.height !== height) {
      this.grid = new SearchGrid(width, height, this.patterns);
    }
    const matches = this.grid.search(data);
    // Preserve the full scan's tie order (scale, row, column).
    matches.sort((a, b) => b.score - a.score || a.bounds.width - b.bounds.width ||
      a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x);
    const unique: LocatedIcon[] = [];
    for (const match of matches) if (!unique.some(other => overlap(other.bounds, match.bounds) > 0.4)) unique.push(match);
    const ambiguous = unique.length > 1 && unique[0].score - unique[1].score < 0.06;
    return { icon: ambiguous ? null : unique[0] ?? null, ambiguous, candidates: unique.length };
  }
}
