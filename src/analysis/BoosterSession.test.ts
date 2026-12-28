import { afterEach, expect, it, vi } from 'vitest';
import { readBooster } from './boosterTimer';
import { BoosterSession } from './BoosterSession';

afterEach(() => { vi.useRealTimers(); });

// Synthetic seven-segment display. No game footage or text assets are needed.
function display(value: string, scale = 1, label = true) {
  const width = 456 * scale, height = 234 * scale;
  const data = new Uint8ClampedArray(width * height * 4);
  function rect(x: number, y: number, w: number, h: number, white = false) {
    for (let row = y * scale; row < (y + h) * scale; row++) {
      for (let col = x * scale; col < (x + w) * scale; col++) {
        data.set(white ? [230, 230, 230, 255] : [248, 186, 40, 255], (row * width + col) * 4);
      }
    }
  }
  if (label) for (let x = 130; x < 185; x += 8) rect(x, 70, 3, 11, true);
  rect(248, 94, 5, 5);
  const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  for (const [i, digit] of [...value.padStart(4)].entries()) {
    if (digit === ' ') continue;
    const x = [212, 232, 264, 285][i];
    for (const line of segments[Number(digit)]) {
      if (line === 'a') rect(x - 5, 69, 11, 4, true);
      if (line === 'g') rect(x - 5, 82, 11, 4);
      if (line === 'd') rect(x - 5, 95, 11, 4);
      if (line === 'b' || line === 'c') rect(x + 5, line === 'b' ? 73 : 86, 4, 9);
      if (line === 'e' || line === 'f') rect(x - 8, line === 'f' ? 73 : 86, 4, 9);
    }
  }
  return { width, height, data } as ImageData;
}

it.each(['8034', '1234', '5678', '901', '001', '000'])('reads seconds and hundredths %s at different UI scales', text => {
  for (const scale of [1, 2]) expect(readBooster(display(text, scale))?.centiseconds).toBe(Number(text));
});

it('rejects unrelated digits with no timer label or no yellow decimal point', () => {
  expect(readBooster(display('1234', 1, false))).toBeNull();
  const image = display('8888');
  for (let row = 94; row <= 98; row++) image.data.fill(0, (row * image.width + 248) * 4, (row * image.width + 253) * 4);
  expect(readBooster(image)).toBeNull();
});

it('plays once per countdown, ignores a stalled or black capture, and stops synchronously', () => {
  vi.useFakeTimers();
  let image: ImageData | null = display('060');
  const source = { read: vi.fn(() => image && { image, timestampMs: performance.now() }) };
  const publish = vi.fn(), alert = vi.fn();
  const session = new BoosterSession(source, { width: 1920, height: 1080 }, true, publish, alert);
  session.start();
  image = display('040');
  vi.advanceTimersByTime(200);
  expect(publish.mock.lastCall?.[0]).toMatchObject({ phase: 'active', seconds: 1 });
  image = display('000');
  vi.advanceTimersByTime(2000);
  expect(alert).toHaveBeenCalledOnce();
  image = display('500');
  vi.advanceTimersByTime(200);
  image = display('480');
  vi.advanceTimersByTime(200);
  image = null;
  vi.advanceTimersByTime(1600);
  image = display('000');
  image.data.fill(0);
  vi.advanceTimersByTime(1600);
  expect(alert).toHaveBeenCalledOnce();
  image.data.fill(160);
  vi.advanceTimersByTime(1000);
  expect(alert).toHaveBeenCalledTimes(2);
  session.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('reports a still image once without scheduling an alert', () => {
  vi.useFakeTimers();
  const source = { read: vi.fn(() => ({ image: display('2389'), timestampMs: 0 })) };
  const publish = vi.fn(), alert = vi.fn();
  const session = new BoosterSession(source, { width: 1920, height: 1080 }, false, publish, alert);
  session.start();
  vi.advanceTimersByTime(30000);
  expect(source.read).toHaveBeenCalledOnce();
  expect(publish.mock.lastCall?.[0]).toMatchObject({ phase: 'image', seconds: 24 });
  expect(alert).not.toHaveBeenCalled();
  session.stop();
});
