import { afterEach, expect, it, vi } from 'vitest';
import { RuneSession } from './RuneSession';
import type { FrameSource } from './contracts';
import type { Playback } from '../audio/AlertAudio';
import type { RuneMatch } from './runeDetector';
const region = { x: 0, y: 0, width: 0.1, height: 0.1 };
afterEach(() => vi.useRealTimers());
it('uses the selected crop, alerts once in live mode, and stops all polling', () => {
  vi.useFakeTimers(); let timestampMs = 0;
  const source = { read: vi.fn(() => ({ image: { width: 10, height: 10 } as ImageData, timestampMs: timestampMs += 500 })) };
  const detector = { detect: vi.fn(() => ({ x: 0, y: 0, width: 7, height: 7, score: 1 })) };
  const alert = vi.fn(async () => ({ state: 'muted' as const })); const session = new RuneSession(source, region, true, vi.fn(), alert, detector);
  session.start(); vi.advanceTimersByTime(3000);
  expect(source.read).toHaveBeenCalledWith(region); expect(alert).toHaveBeenCalledTimes(1);
  session.stop(); const count = source.read.mock.calls.length; vi.advanceTimersByTime(5000);
  expect(source.read).toHaveBeenCalledTimes(count);
});

const rune: RuneMatch = { x: 10, y: 20, width: 7, height: 7, score: 1 };
const played: Playback = { state: 'started', finished: Promise.resolve('played') };
function liveSession() {
  vi.useFakeTimers();
  const detect = vi.fn<() => RuneMatch | 'occluded' | null>(() => rune);
  const play = vi.fn<(signal: AbortSignal) => Promise<Playback>>().mockResolvedValue(played);
  const publish = vi.fn();
  const read = vi.fn<FrameSource['read']>(() => ({
    image: { width: 100, height: 100 } as ImageData, timestampMs: performance.now(),
  }));
  const session = new RuneSession({ read }, region, true, publish, play, { detect });
  session.start();
  return { session, read, detect, play, publish };
}

it.each([10, 60])('stops scanning for five minutes, then requires three fresh hits at x=%i', async x => {
  const { session, read, detect, play, publish } = liveSession();
  await vi.advanceTimersByTimeAsync(1000);
  expect(play).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenLastCalledWith({ state: 'cooldown', playback: 'played', remainingSeconds: 300 });
  detect.mockReturnValue({ ...rune, x });
  await vi.advanceTimersByTimeAsync(299999);
  expect(read).toHaveBeenCalledTimes(3);
  expect(detect).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenLastCalledWith({ state: 'cooldown', playback: 'played', remainingSeconds: 1 });
  await vi.advanceTimersByTimeAsync(1);
  expect(detect).toHaveBeenCalledTimes(4);
  expect(detect).toHaveBeenLastCalledWith(expect.anything(), undefined);
  expect(publish).toHaveBeenLastCalledWith({ state: 'confirming' });
  await vi.advanceTimersByTimeAsync(999);
  expect(play).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(play).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenLastCalledWith({ state: 'cooldown', playback: 'played', remainingSeconds: 300 });
  session.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('resumes even if the first frame is unavailable and stays silent until a rune appears', async () => {
  const { session, read, detect, play, publish } = liveSession();
  await vi.advanceTimersByTimeAsync(1000);
  read.mockReturnValueOnce(null);
  detect.mockReturnValue(null);
  await vi.advanceTimersByTimeAsync(300000);
  expect(publish).toHaveBeenLastCalledWith({ state: 'idle' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(publish).toHaveBeenLastCalledWith({ state: 'absent' });
  expect(play).toHaveBeenCalledTimes(1);
  detect.mockReturnValue(rune);
  await vi.advanceTimersByTimeAsync(1500);
  expect(play).toHaveBeenCalledTimes(2);
  session.stop();
});

it('cancels the old countdown when the minimap is reselected and scans the new crop immediately', async () => {
  const { session, read, detect, play, publish } = liveSession();
  await vi.advanceTimersByTimeAsync(60000);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'cooldown' }));
  session.stop();
  const crop = { ...region, x: 0.3 };
  const replacement = new RuneSession({ read }, crop, true, publish, play, { detect });
  replacement.start();
  expect(read).toHaveBeenLastCalledWith(crop);
  expect(publish).toHaveBeenLastCalledWith({ state: 'confirming' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(play).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(240000);
  expect(read).toHaveBeenCalledTimes(6);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'cooldown', remainingSeconds: 60 }));
  replacement.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('retries a failed load and starts the full cooldown only after playback finishes', async () => {
  const { session, play, publish, detect } = liveSession();
  let end!: (outcome: 'played') => void;
  const finished = new Promise<'played'>(resolve => { end = resolve; });
  play.mockRejectedValueOnce(new Error('MP3 unavailable')).mockResolvedValueOnce({ state: 'started', finished });
  await vi.advanceTimersByTimeAsync(1000);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'present', playback: 'retrying' }));
  await vi.advanceTimersByTimeAsync(999);
  expect(play).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  detect.mockReturnValue({ ...rune, x: 60 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'playing' }));
  end('played');
  await vi.advanceTimersByTimeAsync(3000);
  expect(publish).toHaveBeenLastCalledWith({ state: 'cooldown', playback: 'played', remainingSeconds: 297 });
  expect(play).toHaveBeenCalledTimes(2);
  session.stop();
});

it('resumes scanning without cooldown when a started sound is cancelled', async () => {
  const { session, detect, play, publish } = liveSession();
  play.mockResolvedValueOnce({ state: 'started', finished: Promise.resolve('cancelled') });
  await vi.advanceTimersByTimeAsync(1000);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'cancelled' }));
  detect.mockReturnValue({ ...rune, x: 60 });
  await vi.advanceTimersByTimeAsync(1500);
  expect(play).toHaveBeenCalledTimes(2);
  session.stop();
});

it('ignores playback completion after the session was stopped', async () => {
  const { session, play, publish } = liveSession();
  let end!: (outcome: 'played') => void;
  play.mockResolvedValueOnce({ state: 'started', finished: new Promise(resolve => { end = resolve; }) });
  await vi.advanceTimersByTimeAsync(1000);
  session.stop();
  const reports = publish.mock.calls.length;
  end('played');
  await vi.advanceTimersByTimeAsync(300000);
  expect(publish).toHaveBeenCalledTimes(reports);
  expect(vi.getTimerCount()).toBe(0);
});

it('caps failures at three attempts per confirmed rune and gives a new location its own attempts', async () => {
  const { session, detect, play, publish } = liveSession();
  play.mockRejectedValue(new Error('audio blocked'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(play).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenLastCalledWith({ state: 'present', playback: 'failed', error: 'audio blocked' });
  detect.mockReturnValue({ ...rune, x: 60 });
  play.mockResolvedValue(played);
  await vi.advanceTimersByTimeAsync(1500);
  expect(play).toHaveBeenCalledTimes(4);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'played' }));
  session.stop();
});

it('pauses retries during occlusion or absence and cancels them on disappearance', async () => {
  const { session, detect, play, publish } = liveSession();
  play.mockRejectedValueOnce(new Error('load failed'));
  await vi.advanceTimersByTimeAsync(1000);
  detect.mockReturnValue('occluded');
  await vi.advanceTimersByTimeAsync(5000);
  detect.mockReturnValue(null);
  await vi.advanceTimersByTimeAsync(5000);
  expect(play).toHaveBeenCalledTimes(1);
  expect(play.mock.calls[0][0].aborted).toBe(true);
  expect(publish).toHaveBeenLastCalledWith({ state: 'absent' });
  session.stop();
});

it('resumes a deferred retry on the same rune and cancels a later retry on stop', async () => {
  const { session, detect, play, publish } = liveSession();
  play.mockRejectedValue(new Error('temporary failure'));
  await vi.advanceTimersByTimeAsync(1000);
  detect.mockReturnValue('occluded');
  await vi.advanceTimersByTimeAsync(3000);
  expect(play).toHaveBeenCalledTimes(1);
  detect.mockReturnValue(rune);
  await vi.advanceTimersByTimeAsync(500);
  expect(play).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'retrying' }));
  session.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(play).toHaveBeenCalledTimes(2);
});

it.each(['muted', 'cancelled'] as const)('does not retry or mark %s audio as played', async state => {
  const { session, play, publish } = liveSession();
  play.mockResolvedValue({ state });
  await vi.advanceTimersByTimeAsync(8000);
  expect(play).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'present', playback: state }));
  session.stop();
});

it('cancels a stale load on replacement and ignores its late failure', async () => {
  const { session, detect, play, publish } = liveSession();
  let rejectOld!: (error: Error) => void;
  play.mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject; }));
  await vi.advanceTimersByTimeAsync(4000);
  expect(play).toHaveBeenCalledTimes(1);
  detect.mockReturnValue({ ...rune, x: 60 });
  await vi.advanceTimersByTimeAsync(1500);
  expect(play.mock.calls[0][0].aborted).toBe(true);
  expect(play).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'played' }));
  rejectOld(new Error('stale'));
  await vi.advanceTimersByTimeAsync(1500);
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ playback: 'played' }));
  session.stop();
  const count = publish.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5000);
  expect(publish).toHaveBeenCalledTimes(count);
  expect(play).toHaveBeenCalledTimes(2);
});
it('reports a positive image without playing sound or scheduling analysis', () => {
  vi.useFakeTimers(); const alert = vi.fn(), publish = vi.fn();
  const session = new RuneSession({ read: () => ({ image: { width: 10, height: 10 } as ImageData, timestampMs: 0 }) }, region, false, publish, alert, { detect: () => ({ x: 0, y: 0, width: 7, height: 7, score: 1 }) });
  session.start(); expect(publish).toHaveBeenCalledWith({ state: 'present' }); expect(alert).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
});
