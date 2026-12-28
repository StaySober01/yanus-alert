import { afterEach, expect, it, vi } from 'vitest';
import { captureExperience } from './experienceCapture';
import { readExperience } from './huntImage';

function line(text: string) {
  const letters: Record<string, number[]> = {
    '0': [14,17,17,17,17,17,14], '1': [1,3,1,1,1,1,1], '2': [14,17,1,2,4,8,31],
    '4': [2,6,10,18,31,2,2], ',': [0,0,0,0,0,1,2], '.': [0,0,0,0,0,0,1],
    '%': [33,82,36,8,18,37,66], '[': [3,2,2,2,2,2,3], ']': [3,1,1,1,1,1,3],
  };
  const width = text.length * 9, height = 14;
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [index, char] of [...text].entries()) {
    for (const [row, bits] of letters[char].entries()) {
      for (let i = 0; i < 7; i++) if (bits & (1 << i)) {
        data.set([255, 255, 165, 255], ((row + 3) * width + index * 9 + 7 - i) * 4);
      }
    }
  }
  return { width, height, data } as ImageData;
}

afterEach(() => { vi.useRealTimers(); });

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
