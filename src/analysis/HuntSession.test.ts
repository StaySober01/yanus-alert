import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HuntSession } from './HuntSession';
import { huntSample } from './huntImage';
import { automaticHuntRegion, huntSearchRegion } from './huntRegion';
import { HuntTracker, type ProgressMode } from '../domain/HuntTracker';
import { pixelRegion, validRegion } from '../domain/regions';

const size = { width: 1920, height: 1080 };

function crop(width: number, height: number, color: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set([...color(x, y), 255], (y * width + x) * 4);
  }
  return { width, height, data } as ImageData;
}
const dark = [30, 30, 30];
const white = [255, 255, 255];
const exp = (digit: number, noise = 0) => crop(64, 10, (x, y) => {
  if (x === 0) return [noise, noise, noise];
  return y > 0 && y < 9 && (x % 8 === 2 || (digit && x === 48)) ? white : dark;
});
const mana = (width: number) => crop(100, 12, x => x < width ? [30, 160, 225] : dark);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(mode: ProgressMode, image: ImageData, live = true) {
  const input = { image: image as ImageData | null };
  const source = { read: vi.fn(() => input.image && { image: input.image, timestampMs: performance.now() }) };
  const publish = vi.fn(), alert = vi.fn();
  const session = new HuntSession(source, size, mode, live, 2, publish, alert);
  session.start();
  return { input, source, publish, alert, session };
}

it('waits for sustained EXP digit changes, ignores edge noise and only alerts once per stop', () => {
  const { input, source, publish, alert, session } = setup('experience', exp(0));
  expect(source.read).toHaveBeenNthCalledWith(1, huntSearchRegion(size));
  expect(source.read).toHaveBeenNthCalledWith(2, publish.mock.lastCall?.[0].region);
  input.image = exp(0, 164);
  vi.advanceTimersByTime(3000);
  input.image = exp(1);
  vi.advanceTimersByTime(200);
  input.image = exp(0);
  vi.advanceTimersByTime(3000);
  expect(alert).not.toHaveBeenCalled();
  expect(publish.mock.lastCall?.[0].tracking.phase).toBe('waiting');
  input.image = exp(1);
  vi.advanceTimersByTime(2399);
  expect(alert).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(alert).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(4000);
  expect(alert).toHaveBeenCalledOnce();
  input.image = exp(0);
  vi.advanceTimersByTime(2400);
  expect(alert).toHaveBeenCalledTimes(2);
  session.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('uses decreases in MP and does not rearm or extend the deadline on recovery', () => {
  const { input, alert, session } = setup('mana', mana(75));
  input.image = mana(95);
  vi.advanceTimersByTime(3200);
  expect(alert).not.toHaveBeenCalled();
  input.image = mana(70);
  vi.advanceTimersByTime(1200);
  input.image = mana(80);
  vi.advanceTimersByTime(1200);
  expect(alert).toHaveBeenCalledOnce();
  input.image = mana(100);
  vi.advanceTimersByTime(4000);
  expect(alert).toHaveBeenCalledOnce();
  input.image = mana(85);
  vi.advanceTimersByTime(2400);
  expect(alert).toHaveBeenCalledTimes(2);
  session.stop();
});

// 10 / 20 in the game's MP font.
const mpText = [
  '.#...###.....#...###...###.',
  '##..#...#....#..#...#.#...#',
  '.#..#...#....#..#...#.#...#',
  '.#..#...#...#.......#.#...#',
  '.#..#...#...#......#..#...#',
  '.#..#...#...#.....#...#...#',
  '.#..#...#..#.....#....#...#',
  '.#..#...#..#....#.....#...#',
  '.#...###...#....#####..###.',
];

it('recognizes the current and maximum MP separately at native size', () => {
  const image = crop(40, 11, (x,y) => mpText[y - 1]?.[x] === '#' ? white : dark);
  expect(huntSample(image, 'mana')).toEqual({ kind: 'mana', value: 10, maximum: 20 });
});

it.each([
  // Game width, height, UI scale, horizontal gauge offset, left/right/bottom padding.
  [1024, 768, 1, 5, 3, 3, 3],
  [1280, 720, 1, -38, 3, 1, 2],
  [1366, 768, 1, 5, 28, 5, 37],
  [1920, 1200, 1, 5, 0, 18, 23],
  [2560, 1440, 2, -76, 13, 5, 29],
  [2560, 1600, 2, -71, 5, 12, 0],
])('locates offset MP independently of window padding at %i × %i', (w,h,scale,offset,left,right,bottom) => {
  const width = w + left + right, height = h + bottom + 1;
  const frame = { width, height };
  const search = pixelRegion(huntSearchRegion(frame), width, height);
  const pixel = (x: number, y: number) => {
    const dx = Math.floor((x - left - w / 2 - offset) / scale);
    const dy = Math.floor((y - height + bottom) / scale) + 26;
    if (Math.abs(dx) > 98) return white;
    if (Math.abs(dy + 21) <= 8) return [230, 60, 120];
    if (Math.abs(dy) > 8) return dark;
    if (mpText[dy + 4]?.[dx + 13] === '#') return white;
    if (dx === 5) return [210, 248, 249]; // cyan highlight across the digits
    return dx < 5 ? [40, 165, 220] : dark;
  };
  const hud = crop(search.width, search.height, (x,y) => pixel(x + search.x, y + search.y));
  const box = pixelRegion(automaticHuntRegion(frame, 'mana', hud), width, height);
  expect(box.width).toBe(210 * scale);
  expect(Math.abs(box.x + box.width / 2 - (left + w / 2 + offset))).toBeLessThanOrEqual(4 * scale);
  const image = crop(box.width, box.height, (x,y) => pixel(x + box.x, y + box.y));
  expect(huntSample(image, 'mana')).toEqual({ kind: 'mana', value: 10, maximum: 20 });
});

it('does not report blue hotkeys covering the MP digits as mana', () => {
  const image = crop(210, 22, (x, y) => x < 50 || (x + y) % 4 ? [40, 165, 220] : white);
  expect(huntSample(image, 'mana')).toBeNull();
});

it('reads a three-place EXP percentage and omits it when the percent sign is cropped out', () => {
  const text = [
    '.#..#####.....#####..#####..#####...#....#',
    '##..#.........#......#......#......#.#..#.',
    '.#..#.........#......#......#.......#..#..',
    '.#...###.......###....###....###......#...',
    '.#......#.........#......#......#....#..#.',
    '.#..#...#.....#...#..#...#..#...#...#..#.#',
    '.#...###...#...###....###....###...#....#.',
  ];
  const image = (width: number) => crop(width, 13, (x, y) => text[y - 2]?.[x] === '#' ? white : dark);
  expect(huntSample(image(45), 'experience')).toMatchObject({ kind: 'experience', percent: '15.555' });
  expect(huntSample(image(34), 'experience')).toMatchObject({ kind: 'experience', percent: undefined });
});

it('distinguishes small EXP digits blended with the yellow bar from an empty bar', () => {
  const bar = (digits: boolean) => crop(140, 9, (x, y) =>
    digits && x % 5 === 1 && y > 2 && y < 7 ? [205, 216, 105] : [217, 243, 0]);
  expect(huntSample(bar(true), 'experience')?.kind).toBe('experience');
  expect(huntSample(bar(false), 'experience')).toBeNull();
});

it('does not compare digit values to pixel widths or cancel an armed timer when the MP display changes', () => {
  const tracker = new HuntTracker();
  const mp = (value: number) => ({ kind: 'mana' as const, value, maximum: 2000 });
  tracker.update(mp(1800), 0, 2);
  tracker.update(mp(1760), 200, 2);
  tracker.update(mp(1760), 400, 2);
  const bar = huntSample(mana(88), 'mana');
  expect(tracker.update(bar, 1000, 2)).toMatchObject({ phase: 'watching', remainingMs: 1400 });
  expect(tracker.update(bar, 2400, 2).alert).toBe(true);
  tracker.update(mp(1900), 2600, 2);
  expect(tracker.update(mp(1900), 2800, 2).phase).toBe('alerted');
  expect(tracker.update(mp(1900), 6000, 2).phase).toBe('waiting');
});

it('continues tracking consumption while the MP digits flash on alternating frames', () => {
  const tracker = new HuntTracker();
  for (let i = 0; i < 40; i++) {
    const sample = i % 2 === 0
      ? { kind: 'mana' as const, value: 1000 - i * 10, maximum: 1000 }
      : huntSample(mana(100 - i), 'mana');
    const status = tracker.update(sample, i * 200, 2);
    expect(status.alert).toBe(false);
    if (i >= 5) expect(status.phase).toBe('watching');
  }
});

it.each([null, mana(0)])('does not alert when the MP area becomes unavailable', unavailable => {
  const { input, alert, session } = setup('mana', mana(80));
  input.image = mana(70);
  vi.advanceTimersByTime(600);
  input.image = unavailable;
  vi.advanceTimersByTime(4000);
  input.image = mana(50);
  vi.advanceTimersByTime(3000);
  expect(alert).not.toHaveBeenCalled();
  session.stop();
});

it('applies delay changes and cancels pending checks on stop', () => {
  const { input, session, alert } = setup('experience', exp(0));
  input.image = exp(1);
  vi.advanceTimersByTime(1600);
  session.delaySeconds = 1;
  vi.advanceTimersByTime(200);
  expect(alert).toHaveBeenCalledOnce();
  input.image = exp(0);
  vi.advanceTimersByTime(600);
  session.stop();
  vi.advanceTimersByTime(4000);
  expect(alert).toHaveBeenCalledOnce();
});

it('keeps a still image silent and does not poll it', () => {
  const { source, publish, alert, session } = setup('experience', exp(0), false);
  vi.advanceTimersByTime(4000);
  expect(source.read).toHaveBeenCalledTimes(2); // Locate the HUD once, then sample the selected row.
  expect(publish.mock.lastCall?.[0]).toMatchObject({ state: 'observing', tracking: undefined });
  expect(alert).not.toHaveBeenCalled();
  session.stop();
});

it.each([
  [1920, 1080, 1], [2560, 1440, 1], [3440, 1440, 1.5], [1201, 681, 0.625], [3840, 2160, 2],
])('keeps EXP and MP separate at %i × %i with a %f scale HUD', (width, height, scale) => {
  const frame = { width, height };
  const search = pixelRegion(huntSearchRegion(frame), width, height);
  const hud = crop(search.width, search.height, (x, y) => {
    const bottom = (search.height - y - 0.5) / scale;
    if (Math.abs(x - search.width / 2) > 96 * scale) return dark;
    if (Math.abs(bottom - 48) < 8.5) return [230, 60, 120];
    if (Math.abs(bottom - 27) < 8.5) return [40, 165, 220];
    return dark;
  });
  const region = (mode: ProgressMode) => {
    const r = automaticHuntRegion(frame, mode, hud);
    expect(validRegion(r)).toBe(true);
    const px = pixelRegion(r, width, height);
    expect(Math.abs(px.x + px.width / 2 - width / 2)).toBeLessThanOrEqual(0.5);
    expect(px.width).toBeGreaterThanOrEqual(192 * scale);
    return px;
  };
  const exp = region('experience'), mp = region('mana');
  expect(exp.y + exp.height).toBe(height);
  expect(exp.height).toBeGreaterThanOrEqual(11 * scale);
  expect(mp.y + mp.height).toBeLessThanOrEqual(exp.y);
  expect(height - mp.y).toBeLessThan(42 * scale); // HP digits stay above the crop.
  expect(height - mp.y).toBeGreaterThanOrEqual(32 * scale);
  expect(height - mp.y - mp.height).toBeLessThanOrEqual(21 * scale);
});

it('locates native MP without a pink HP bar and falls back to screen scale without either gauge', () => {
  const frame = { width: 3840, height: 2160 };
  const locate = (hud: ImageData) => pixelRegion(automaticHuntRegion(frame, 'mana', hud), frame.width, frame.height);
  const mpOnly = crop(192, 160, (_, y) => y >= 124 && y < 141 ? [40, 165, 220] : dark);
  expect(locate(mpOnly)).toEqual({ x: 1815, y: 2122, width: 210, height: 22 });
  expect(locate(crop(192, 160, () => dark))).toEqual({ x: 1710, y: 2084, width: 420, height: 44 });
});

it('retries after the stream becomes ready and keeps using the published crop', () => {
  const { source, input, publish, session } = setup('experience', exp(0));
  input.image = null;
  vi.advanceTimersByTime(400);
  expect(publish.mock.lastCall?.[0].state).toBe('unreadable');
  input.image = exp(1);
  vi.advanceTimersByTime(200);
  expect(source.read).toHaveBeenCalledWith(huntSearchRegion(size));
  const { region } = publish.mock.lastCall?.[0];
  expect(pixelRegion(region, size.width, size.height)).toEqual({ x: 848, y: 1066, width: 224, height: 14 });
  source.read.mockClear();
  vi.advanceTimersByTime(1000);
  expect(source.read).toHaveBeenCalledTimes(5);
  expect(source.read).toHaveBeenLastCalledWith(region);
  session.stop();
});
