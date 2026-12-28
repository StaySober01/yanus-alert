import { HuntTracker, type HuntSample, type HuntTracking, type ProgressMode } from '../domain/HuntTracker';
import type { Region } from '../domain/regions';
import type { FrameSource } from './contracts';
import { huntSample } from './huntImage';

export interface HuntStatus {
  state: 'idle' | 'unreadable' | 'observing' | 'error';
  sample?: HuntSample;
  tracking?: HuntTracking;
  error?: string;
}
export const IDLE_HUNT: HuntStatus = { state: 'idle' };

export class HuntSession {
  private tracker = new HuntTracker();
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(
    private source: FrameSource,
    private region: Region,
    private mode: ProgressMode,
    private live: boolean,
    public delaySeconds: number,
    private publish: (status: HuntStatus) => void,
    private alert: () => void,
  ) {}

  start() { this.read(); }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private read = () => {
    if (this.stopped) return;
    try {
      const frame = this.source.read(this.region);
      const sample = frame ? huntSample(frame.image, this.mode) : null;
      const tracking = this.live ? this.tracker.update(sample, frame?.timestampMs ?? performance.now(), this.delaySeconds) : undefined;
      if (sample) this.publish({ state: 'observing', sample, tracking });
      else this.publish({ state: 'unreadable' });
      if (tracking?.alert && !this.stopped) this.alert();
      if (this.live && !this.stopped) this.timer = setTimeout(this.read, 200);
    } catch (error) {
      this.publish({ state: 'error', error: error instanceof Error ? error.message : '사냥 상태 판독 실패' });
      this.stop();
    }
  };
}
