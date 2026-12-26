import type { FrameSource } from './contracts';
import type { Playback } from '../audio/AlertAudio';
import type { Region } from '../domain/regions';
import { PurpleDiamondDetector, type RuneDetector } from './runeDetector';
import { RuneTracker } from '../domain/RuneTracker';
type RunePlayback = 'loading' | 'playing' | 'muted' | 'cancelled' | 'retrying' | 'failed';
interface RuneDetection {
  state: 'idle' | 'absent' | 'confirming' | 'present' | 'occluded' | 'error';
  playback?: RunePlayback;
  error?: string;
}
export type RuneStatus = RuneDetection | { state: 'cooldown'; playback: 'played'; remainingSeconds: number };
interface RuneNotification {
  controller: AbortController;
  playback: RunePlayback;
  attempts: number;
  retryAt: number;
  error?: string;
}
const MAX_ATTEMPTS = 3;
const RETRY_MS = 1000;
const COOLDOWN_MS = 5 * 60 * 1000;
export const IDLE_RUNE: RuneStatus = { state: 'idle' };
export class RuneSession {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private tracker = new RuneTracker();
  private notification?: RuneNotification;
  private state: RuneDetection['state'] = 'idle';
  constructor(
    private source: FrameSource,
    private region: Region,
    private live: boolean,
    private publish: (s: RuneStatus) => void,
    private alert: (signal: AbortSignal) => Promise<Playback>,
    private detector: RuneDetector = new PurpleDiamondDetector(),
  ) {}
  start() { this.read(); }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.clearNotification();
  }

  private clearNotification() {
    this.notification?.controller.abort();
    this.notification = undefined;
  }

  private scheduleRead() {
    if (!this.live || this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.read, 500);
  }

  private beginCooldown() {
    this.notification = undefined;
    this.tracker = new RuneTracker();
    this.state = 'idle';
    // Use a deadline so throttled timers in background tabs do not extend the wait.
    const until = performance.now() + COOLDOWN_MS;
    const tick = () => {
      if (this.stopped) return;
      const remainingMs = until - performance.now();
      if (remainingMs <= 0) {
        this.read();
        return;
      }
      const remainingSeconds = Math.ceil(remainingMs / 1000);
      const nextTickMs = remainingMs - (remainingSeconds - 1) * 1000;
      this.timer = setTimeout(tick, Math.ceil(nextTickMs));
      this.publish({ state: 'cooldown', playback: 'played', remainingSeconds });
    };
    tick();
  }

  private report() {
    if (this.stopped) return;
    const current = this.notification;
    if (this.state === 'present' && current) {
      this.publish({ state: 'present', playback: current.playback, error: current.error });
    } else {
      this.publish({ state: this.state });
    }
  }

  private async play(current: RuneNotification) {
    const { signal } = current.controller;
    current.attempts++;
    current.playback = 'loading';
    current.error = undefined;
    this.report();
    try {
      const result = await this.alert(signal);
      if (signal.aborted) return;
      if (result.state === 'started') {
        clearTimeout(this.timer);
        current.playback = 'playing';
        this.report();
        const outcome = await result.finished;
        if (signal.aborted) return;
        if (outcome === 'played') {
          this.beginCooldown();
          return;
        }
        current.playback = outcome;
      } else {
        current.playback = result.state;
      }
    } catch (error) {
      if (signal.aborted) return;
      current.playback = current.attempts < MAX_ATTEMPTS ? 'retrying' : 'failed';
      current.error = error instanceof Error ? error.message : '룬 알림음 재생 실패';
      current.retryAt = performance.now() + RETRY_MS;
    }
    this.report();
    this.scheduleRead();
  }

  private read = () => {
    if (this.stopped) return;
    try {
      const frame = this.source.read(this.region);
      if (frame) {
        if (frame.image.width * frame.image.height > 1000000) throw new Error('미니맵 영역이 너무 큽니다. 지도 부분만 지정해 주세요.');
        const match = this.detector.detect(frame.image, this.tracker.trackedCenter);
        if (!this.live) {
          this.publish({ state: match && match !== 'occluded' ? 'present' : 'absent' });
          return;
        }
        if (match === 'occluded') {
          this.tracker.update('occluded', frame.timestampMs);
          this.state = 'occluded';
        } else {
          const center = match ? { x: match.x + (match.width - 1) / 2, y: match.y + (match.height - 1) / 2 } : undefined;
          const result = this.tracker.update(!!match, frame.timestampMs, center);
          this.state = result.confirming ? 'confirming' : result.present ? 'present' : 'absent';
          if (result.alert || !result.present) this.clearNotification();
          if (result.alert) {
            this.notification = { controller: new AbortController(), attempts: 0, retryAt: 0, playback: 'loading' };
          }
        }
        // Retry only on a fresh positive observation of the same confirmed rune.
        const current = this.notification;
        const retryDue = current?.playback === 'retrying' && performance.now() >= current.retryAt;
        if (match && this.state === 'present' && current && (current.attempts === 0 || retryDue)) {
          void this.play(current);
        } else {
          this.report();
        }
      } else if (this.state === 'idle') {
        this.publish(IDLE_RUNE);
      }
      this.scheduleRead();
    } catch (error) {
      this.publish({ state: 'error', error: error instanceof Error ? error.message : '룬 분석 실패' }); this.stop();
    }
  };
}
