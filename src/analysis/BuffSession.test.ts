import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BuffSession } from './BuffSession';
import type { TimerReader } from './LocalTimerReader';

const region = { x: 0.8, y: 0, width: 0.02, height: 0.03 };
const blank = { width: 20, height: 20, data: new Uint8ClampedArray(1600) } as ImageData;
const visible = { ...blank, data: blank.data.slice() };
for (let y = 7; y <= 12; y++) visible.data.set([255, 245, 0, 255], (y * 20 + 10) * 4);
const reading = { seconds: 20, confidence: 90, raw: '20', separatorInferred: false };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(live = true, recognize: TimerReader['read'] = async () => reading) {
  const input = { image: visible as ImageData | null };
  const source = { read: vi.fn(() => input.image && { image: input.image, timestampMs: performance.now() }) };
  const reader = { read: vi.fn(recognize), close: vi.fn() };
  const alert = vi.fn(), publish = vi.fn();
  const session = new BuffSession(source, region, live, publish, alert, reader);
  session.start();
  return { input, source, reader, alert, publish, session };
}

it('uses only the selected area, waits two seconds from the first empty frame and stops', async () => {
  const { input, source, reader, alert, session } = setup();
  expect(source.read).toHaveBeenCalledWith(region);
  input.image = blank;
  await vi.advanceTimersByTimeAsync(2249);
  expect(alert).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(alert).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(4000);
  expect(alert).toHaveBeenCalledOnce();
  expect(reader.read).toHaveBeenCalledOnce();
  session.stop();
  expect(reader.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('applies the live minimum independently from the disappearance delay', async () => {
  const { input, alert, session, publish } = setup();
  session.setMinNumber(21);
  session.setAlertDelaySeconds(0.5);
  await vi.advanceTimersByTimeAsync(250);
  expect(publish.mock.lastCall?.[0].tracking.phase).toBe('waiting');
  input.image = blank;
  await vi.advanceTimersByTimeAsync(1000);
  expect(alert).not.toHaveBeenCalled();
  session.setMinNumber(20);
  input.image = visible;
  await vi.advanceTimersByTimeAsync(250);
  expect(publish.mock.lastCall?.[0].tracking.phase).toBe('armed');
  input.image = blank;
  await vi.advanceTimersByTimeAsync(749);
  expect(alert).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(alert).toHaveBeenCalledOnce();
  session.stop();
});

it('checks the frame at the configured deadline between regular polls', async () => {
  const { input, alert, session, publish } = setup();
  session.setAlertDelaySeconds(0.1);
  input.image = blank;
  await vi.advanceTimersByTimeAsync(250);
  expect(publish.mock.lastCall?.[0].tracking.remainingMs).toBe(100);
  await vi.advanceTimersByTimeAsync(99);
  expect(alert).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(alert).toHaveBeenCalledOnce();
  session.stop();
});

it('applies a new delay to a running session without losing a pending alert', async () => {
  const { input, alert, session, publish } = setup();
  input.image = blank;
  await vi.advanceTimersByTimeAsync(1250);
  session.setAlertDelaySeconds(3.1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(publish.mock.lastCall?.[0].tracking.remainingMs).toBe(1100);
  expect(alert).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1100);
  expect(alert).toHaveBeenCalledOnce();
  session.stop();
});

it('does not count unreadable digits or missing capture frames as disappearance', async () => {
  const { input, reader, alert, publish, session } = setup();
  input.image = blank;
  await vi.advanceTimersByTimeAsync(1750);
  reader.read.mockResolvedValue(null);
  input.image = visible;
  await vi.advanceTimersByTimeAsync(2500);
  expect(publish.mock.lastCall?.[0].tracking.phase).toBe('armed');
  input.image = blank;
  await vi.advanceTimersByTimeAsync(1500);
  input.image = null;
  await vi.advanceTimersByTimeAsync(3000);
  input.image = blank;
  await vi.advanceTimersByTimeAsync(2000);
  expect(alert).not.toHaveBeenCalled();
  session.stop();
  await vi.advanceTimersByTimeAsync(3000);
  expect(alert).not.toHaveBeenCalled();
});

it('reuses only identical successful glyphs and still checks every poll and alert deadline', async () => {
  const { input, reader, source, session, alert } = setup();
  session.setAlertDelaySeconds(0.1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(source.read).toHaveBeenCalledTimes(5);
  expect(reader.read).toHaveBeenCalledOnce();
  input.image = { ...visible, data: visible.data.slice() };
  input.image.data.set([240, 235, 0, 255], (9 * 20 + 11) * 4);
  reader.read.mockResolvedValueOnce(null);
  await vi.advanceTimersByTimeAsync(750);
  expect(reader.read).toHaveBeenCalledTimes(3);
  input.image = blank;
  await vi.advanceTimersByTimeAsync(349);
  expect(alert).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(alert).toHaveBeenCalledOnce();
  input.image = visible;
  await vi.advanceTimersByTimeAsync(250);
  expect(reader.read).toHaveBeenCalledTimes(4);
  session.stop();
});

it('reads a still image once without arming or scheduling audio', async () => {
  const { source, publish, alert, session } = setup(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(source.read).toHaveBeenCalledOnce();
  expect(publish.mock.lastCall?.[0]).toMatchObject({ state: 'visible', reading, tracking: undefined });
  expect(alert).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  session.stop();
});

it('ignores OCR completing after the area is changed or detection stops', async () => {
  let finish!: (value: typeof reading) => void;
  const { session, alert, publish } = setup(true, () => new Promise(resolve => { finish = resolve; }));
  session.stop();
  finish(reading);
  await vi.advanceTimersByTimeAsync(3000);
  expect(publish).toHaveBeenCalledOnce();
  expect(alert).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
