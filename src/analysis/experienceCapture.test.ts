import { afterEach, expect, it, vi } from 'vitest';
import { captureExperience } from './experienceCapture';
import { huntSample, readExperience } from './huntImage';
import { automaticHuntRegion, huntSearchRegion } from './huntRegion';
import { pixelRegion } from '../domain/regions';
import { HuntTracker } from '../domain/HuntTracker';
import { HudSampler } from './HudSampler';
import { HuntSession } from './HuntSession';

function line(text: string) {
  const letters: Record<string, number[]> = {
    '0': [14,17,17,17,17,17,14], '1': [1,3,1,1,1,1,1], '2': [14,17,1,2,4,8,31],
    '4': [2,6,10,18,31,2,2], ',': [0,0,0,0,0,1,2], '.': [0,0,0,0,0,0,1],
    '%': [33,82,36,8,18,37,66], '[': [3,2,2,2,2,2,3], ']': [3,1,1,1,1,1,3],
    '~': [64,160,64,16,32,71,159], // left part of the percent sign and cursor
    ' ': [0,0,0,0,0,0,0],
  };
  const width = text.length * 9, height = 14;
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [index, char] of [...text].entries()) {
    for (const [row, bits] of letters[char].entries()) {
      for (let i = 0; i < 8; i++) if (bits & (1 << i)) {
        data.set([255, 255, 165, 255], ((row + 3) * width + index * 9 + 7 - i) * 4);
      }
    }
  }
  return { width, height, data } as ImageData;
}

afterEach(() => { vi.useRealTimers(); });

it.each([1, 2, 3])('finds a %ix EXP line with uneven margins even without HP or MP', scale => {
  const size = { width: 1280 * scale + 81, height: 720 * scale + 47 };
  const search = pixelRegion(huntSearchRegion(size), size.width, size.height);
  const lineImage = line('1,000,100[10.001%]');
  const data = new Uint8ClampedArray(search.width * search.height * 4);
  const left = Math.floor((search.width - lineImage.width * scale) / 2) + 37;
  const top = search.height - 39 - lineImage.height * scale;
  for (let y = 0; y < lineImage.height * scale; y++) for (let x = 0; x < lineImage.width * scale; x++) {
    const i = (Math.floor(y / scale) * lineImage.width + Math.floor(x / scale)) * 4;
    data.set(lineImage.data.subarray(i, i + 4), ((top + y) * search.width + left + x) * 4);
  }
  const region = automaticHuntRegion(size, 'experience', { ...search, data });
  const box = pixelRegion(region, size.width, size.height);
  const pixels = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const start = ((box.y - search.y + y) * search.width + box.x - search.x) * 4;
    pixels.set(data.subarray(start, start + box.width * 4), y * box.width * 4);
  }
  const image = { ...box, data: pixels };
  expect(readExperience(image)).toEqual({ value: 1000100n, percent: 10001 });
  expect(huntSample(image, 'experience')).toMatchObject({ value: 1000100n, percent: '10.001' });
});

it('requires all digits under the EXP tooltip and ignores hover as a hunting event', () => {
  const normal = line('14,000[10.000%]');
  const hover = line('14,000[10.000~ ');
  expect(readExperience(hover)).toEqual({ value: 14000n, percent: 10000 });
  expect(readExperience(line('14,000[10.00~'))).toBeNull();
  expect(readExperience(line('14,00[10.000~'))).toBeNull();
  const tracker = new HuntTracker();
  tracker.update(huntSample(normal, 'experience'), 0, 1);
  const sample = huntSample(hover, 'experience');
  expect(sample).toMatchObject({ kind: 'experience', value: 14000n, percent: '10.000' });
  tracker.update(sample, 200, 1);
  expect(tracker.update(sample, 400, 1).phase).toBe('waiting');
});

it('ignores the fill highlight and separates yellow video noise from white strokes', () => {
  const image = line('14,000[10.000%]');
  for (let y = 2; y < 11; y++) image.data.set([255, 255, 255, 255], (y * image.width) * 4);
  image.data.set([210, 210, 100, 255], (6 * image.width + 12) * 4);
  expect(readExperience(image)).toEqual({ value: 14000n, percent: 10000 });
});

it('shares a simultaneous EXP read without coupling polling, alert deadlines or shutdown', () => {
  vi.useFakeTimers();
  const size = { width: 1920, height: 1080 };
  let image = line('1,000,000[10.000%]');
  const read = vi.fn(() => ({ image, timestampMs: performance.now() }));
  const hud = new HudSampler({ read });
  const report = vi.fn(), status = vi.fn(), alert = vi.fn();
  const stop = captureExperience(hud, size, report);
  const hunt = new HuntSession(hud, size, 'experience', true, 1, status, alert);
  hunt.start();
  expect(read).toHaveBeenCalledTimes(2); // locate the HUD and capture the strip once
  read.mockClear();
  vi.advanceTimersByTime(500);
  image = line('1,000,100[10.001%]');
  vi.advanceTimersByTime(500);
  expect(read).toHaveBeenCalledTimes(6); // 200, 400, 500, 600, 800, 1000
  expect(status).toHaveBeenCalledTimes(6);
  vi.advanceTimersByTime(500);
  expect(report.mock.calls.map(([result]) => result.gain)).toEqual([0n, 0n, 100n]);
  stop();
  vi.advanceTimersByTime(299);
  expect(alert).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(alert).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(2000);
  expect(report).toHaveBeenCalledTimes(3);
  hunt.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('reads a pixel-doubled experience bar on a large display', () => {
  const source = line('1,000,100[10.001%]');
  const data = new Uint8ClampedArray(448 * 28 * 4);
  for (let y = 0; y < 28; y++) for (let x = 0; x < source.width * 2; x++) {
    const offset = (Math.floor(y / 2) * source.width + Math.floor(x / 2)) * 4;
    data.set(source.data.subarray(offset, offset + 4), (y * 448 + x + 64) * 4);
  }
  expect(readExperience({ data, width: 448, height: 28 })).toEqual({ value: 1000100n, percent: 10001 });
});
it('reads the complete integer with separators and rejects malformed, cropped and percentage-only lines', () => {
  expect(readExperience(line('14,000,000,000,000,001[20.140%]'))).toEqual({ value: 14000000000000001n, percent: 20140 });
  for (const text of ['14,00[10.000%]', '[10.000%]', '14,000[10.000%', '14,000[110.000%]']) {
    expect(readExperience(line(text))).toBeNull();
  }
});

it('acquires the bottom row, counts only confirmed increases, and cancels polling on stop', () => {
  vi.useFakeTimers();
  let image = line('1,000,000[10.000%]');
  const read = vi.fn(() => ({ image, timestampMs: 0 }));
  const report = vi.fn();
  const stop = captureExperience({ read }, { width: 1920, height: 1080 }, report);
  vi.advanceTimersByTime(500);
  image = line('1,000,100[10.001%]');
  vi.advanceTimersByTime(1000);
  expect(report.mock.calls.map(call => call[0].gain)).toEqual([0n, 0n, 100n]);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
