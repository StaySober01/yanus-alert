import { afterEach, expect, it, vi } from 'vitest';
import { watchCrops } from './watchCrops';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('paints only visible thumbnails, resumes immediately and ignores queued callbacks after stop', () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  const yanus = {} as HTMLCanvasElement, rune = {} as HTMLCanvasElement;
  let notify!: (entries: { target: HTMLCanvasElement; isIntersecting: boolean }[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof notify) { notify = callback; }
    observe() {}
    disconnect = disconnect;
  });
  const paint = vi.fn();
  const stop = watchCrops([yanus, rune], paint);
  expect(vi.getTimerCount()).toBe(0);
  notify([{ target: yanus, isIntersecting: true }]);
  vi.advanceTimersByTime(500);
  expect(paint).toHaveBeenCalledTimes(3);
  for (const [canvas] of paint.mock.calls) expect(canvas).toBe(yanus);
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  notify([{ target: yanus, isIntersecting: false }, { target: rune, isIntersecting: true }]);
  vi.advanceTimersByTime(2000);
  expect(paint).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(paint.mock.lastCall![0]).toBe(rune);
  stop();
  notify([{ target: yanus, isIntersecting: true }]);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
