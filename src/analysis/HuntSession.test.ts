import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HuntSession } from './HuntSession';
import { huntSample } from './huntImage';
import { HuntTracker, type ProgressMode } from '../domain/HuntTracker';

const region = { x: 0.45, y: 0.95, width: 0.1, height: 0.02 };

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
  const session = new HuntSession(source, region, mode, live, 2, publish, alert);
  session.start();
  return { input, source, publish, alert, session };
}

it('waits for sustained EXP digit changes, ignores edge noise and only alerts once per stop', () => {
  const { input, source, publish, alert, session } = setup('experience', exp(0));
  expect(source.read).toHaveBeenCalledWith(region);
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

it('recognizes the current and maximum MP separately at native size', () => {
  const text = [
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
  const image = crop(40, 11, (x,y) => text[y - 1]?.[x] === '#' ? white : dark);
  expect(huntSample(image, 'mana')).toEqual({ kind: 'mana', value: 10, maximum: 20 });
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
  expect(source.read).toHaveBeenCalledOnce();
  expect(publish.mock.lastCall?.[0]).toMatchObject({ state: 'observing', tracking: undefined });
  expect(alert).not.toHaveBeenCalled();
  session.stop();
});
