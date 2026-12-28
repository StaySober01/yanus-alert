import type { Region } from '../domain/regions';
import { BuffTracker, type BuffTracking } from '../domain/BuffTracker';
import { LocalTimerReader, type TimerReader } from './LocalTimerReader';
import { buffTimerImage } from './buffTimerImage';
import { parseBuffNumber, type TimerReading } from './timerReading';
import type { FrameSource } from './contracts';

export interface BuffStatus {
  state: 'idle' | 'reading' | 'visible' | 'clipped' | 'absent' | 'error';
  reading?: TimerReading | null;
  tracking?: BuffTracking;
  error?: string;
}
export const IDLE_BUFF: BuffStatus = { state: 'idle' };
const POLL_MS = 250;

export class BuffSession {
  private tracker = new BuffTracker();
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private last?: { width: number; ink: Uint8ClampedArray; wideLayout: boolean; reading: TimerReading };

  constructor(
    private source: FrameSource,
    private region: Region,
    private live: boolean,
    private publish: (status: BuffStatus) => void,
    private alert: () => void,
    private reader: TimerReader = new LocalTimerReader(parseBuffNumber),
  ) {}

  setMinNumber(value: number) {
    this.tracker.setMinNumber(value);
  }

  setAlertDelaySeconds(seconds: number) {
    this.tracker.setAlertDelaySeconds(seconds);
  }

  start() {
    this.publish({ state: 'reading' });
    void this.read();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    this.reader.close();
  }

  private read = async () => {
    if (this.stopped) return;
    try {
      const frame = this.source.read(this.region);
      if (!frame) {
        this.last = undefined;
        // A stalled capture is not evidence that the number disappeared.
        this.tracker.update('unreadable', performance.now());
        this.timer = setTimeout(this.read, POLL_MS);
        return;
      }
      const { width, height } = frame.image;
      if (width < 4 || height < 4 || width > 160 || height > 160) {
        throw new Error('쿨타임 아이콘 하나 또는 숫자만 가로·세로 4~160픽셀로 지정해 주세요.');
      }
      const digits = buffTimerImage(frame.image);
      let reading: TimerReading | null = null;
      const last = this.last;
      this.last = undefined;
      if (digits && !digits.clipped) {
        const { ink, width, wideLayout } = digits;
        const same = last && last.width === width && last.wideLayout === wideLayout &&
          last.ink.length === ink.length && ink.every((value, i) => value === last.ink[i]);
        reading = same ? last.reading : await this.reader.read(digits.image, wideLayout);
        if (reading) this.last = { width, ink, wideLayout, reading };
      }
      if (this.stopped) return;
      let nextPollMs = POLL_MS;
      if (this.live && performance.now() - frame.timestampMs > 5000) {
        this.last = undefined;
        this.tracker.update('unreadable', performance.now());
      } else {
        // A failed OCR read with visible yellow glyphs cancels the absence timer.
        const value = digits ? reading?.seconds ?? 'unreadable' : null;
        const tracking = this.live ? this.tracker.update(value, frame.timestampMs) : undefined;
        // Recheck the frame at the deadline even when the delay is shorter than one poll.
        if (tracking?.phase === 'missing') nextPollMs = Math.min(POLL_MS, Math.ceil(tracking.remainingMs));
        const state = !digits ? 'absent' : digits.clipped ? 'clipped' : 'visible';
        this.publish({ state, reading, tracking });
        if (tracking?.alert && !this.stopped) this.alert();
      }
      if (this.live && !this.stopped) this.timer = setTimeout(this.read, nextPollMs);
    } catch (error) {
      if (!this.stopped) this.publish({ state: 'error', error: error instanceof Error ? error.message : '쿨타임 숫자 판독 실패' });
      this.stop();
    }
  };
}
