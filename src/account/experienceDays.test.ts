import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { client } from './client';
import { watchExperienceDays } from './experienceDays';

vi.mock('./client', () => ({ client: { rpc: vi.fn() } }));
const rpc = vi.mocked(client.rpc);
const start = '2025-12-29', today = '2026-12-28', yesterday = '2026-12-27';
const initial = [{ day: start, earned: '10' }, { day: today, earned: '20' }];
const result = (data = initial) => ({
  data, error: null, success: true as const, count: null, status: 200, statusText: 'OK',
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval, clearInterval }));
  rpc.mockReset().mockResolvedValue(result());
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('refreshes saved days only, skips unrelated dates and reconciles other devices', async () => {
  const publish = vi.fn();
  const watch = watchExperienceDays(start, today, today, publish);
  await vi.advanceTimersByTimeAsync(0);
  expect(rpc).toHaveBeenCalledWith('experience_days', { p_start: start, p_end: today });
  watch.saved(new Set(['2025-12-28']));
  expect(rpc).toHaveBeenCalledOnce();
  rpc.mockResolvedValue(result([{ day: today, earned: '9007199254740993' }]));
  watch.saved(new Set([today]));
  await vi.advanceTimersByTimeAsync(0);
  expect(rpc).toHaveBeenLastCalledWith('experience_days', { p_start: today, p_end: today });
  expect(publish).toHaveBeenLastCalledWith({ [start]: 10n, [today]: 9007199254740993n });
  const previous = publish.mock.lastCall![0];
  await vi.advanceTimersByTimeAsync(30_000);
  expect(publish.mock.lastCall![0]).toBe(previous);
  rpc.mockResolvedValue(result([{ day: yesterday, earned: '40' }]));
  await vi.advanceTimersByTimeAsync(270_000);
  expect(rpc).toHaveBeenLastCalledWith('experience_days', { p_start: start, p_end: today });
  expect(publish).toHaveBeenLastCalledWith({ [yesterday]: 40n });
  watch.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('queues writes during initial load and ignores replies after the period closes', async () => {
  const publish = vi.fn();
  const watch = watchExperienceDays(start, today, today, publish);
  watch.saved(new Set([today]));
  watch.saved(new Set([yesterday]));
  expect(rpc).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(0);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith('experience_days', { p_start: yesterday, p_end: today });
  window.dispatchEvent(new Event('focus'));
  expect(rpc).toHaveBeenCalledTimes(2);
  watch.saved(new Set([today]));
  expect(rpc).toHaveBeenCalledTimes(3);
  watch.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(publish).toHaveBeenCalledTimes(2);
});

it('defers a hidden calendar refresh until focus without refetching unchanged days', async () => {
  const watch = watchExperienceDays(start, today, today, vi.fn());
  await vi.advanceTimersByTimeAsync(0);
  vi.stubGlobal('document', { hidden: true });
  watch.saved(new Set([today]));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(rpc).toHaveBeenCalledOnce();
  vi.stubGlobal('document', { hidden: false });
  window.dispatchEvent(new Event('focus'));
  expect(rpc).toHaveBeenLastCalledWith('experience_days', { p_start: today, p_end: today });
  watch.stop();
});

it('avoids polling today for a past year, and recovers from failure with a full read', async () => {
  const publish = vi.fn();
  rpc.mockRejectedValueOnce(new Error('offline'));
  const watch = watchExperienceDays(start, yesterday, today, publish);
  await vi.advanceTimersByTimeAsync(0);
  expect(publish).toHaveBeenLastCalledWith(null);
  rpc.mockResolvedValue(result([{ day: start, earned: '5' }]));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(publish).toHaveBeenLastCalledWith({ [start]: 5n });
  watch.saved(new Set([today]));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(rpc).toHaveBeenCalledTimes(2);
  watch.stop();
});
