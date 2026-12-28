import { HuntTracker, type HuntSample, type HuntTracking, type ProgressMode } from '../domain/HuntTracker';
import type { FrameSize, Region } from '../domain/regions';
import type { FrameSource } from './contracts';
import { huntSample } from './huntImage';
import { automaticHuntRegion, huntSearchRegion } from './huntRegion';

export interface HuntStatus {
  state: 'idle' | 'unreadable' | 'observing' | 'error';
  region: Region | null;
  sample?: HuntSample;
  tracking?: HuntTracking;
  error?: string;
}
export const IDLE_HUNT: HuntStatus = { state: 'idle', region: null };

export class HuntSession {
  private tracker = new HuntTracker();
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private region: Region | null = null;

  constructor(
    private source: FrameSource,
    private size: FrameSize,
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
      // Keep the crop stable across readings. Reacquire after a hidden HUD or a loading screen.
      if (!this.region) {
        const hud = this.source.read(huntSearchRegion(this.size));
        if (hud) this.region = automaticHuntRegion(this.size, this.mode, hud.image);
      }
      const frame = this.region && this.source.read(this.region);
      const sample = frame ? huntSample(frame.image, this.mode) : null;
      const tracking = this.live ? this.tracker.update(sample, frame?.timestampMs ?? performance.now(), this.delaySeconds) : undefined;
      if (sample) this.publish({ state: 'observing', region: this.region, sample, tracking });
      else {
        this.publish({ state: 'unreadable', region: this.region });
        this.region = null;
      }
      if (tracking?.alert && !this.stopped) this.alert();
      if (this.live && !this.stopped) this.timer = setTimeout(this.read, 200);
    } catch (error) {
      this.publish({ state: 'error', region: null, error: error instanceof Error ? error.message : '사냥 상태 판독 실패' });
      this.stop();
    }
  };
}
