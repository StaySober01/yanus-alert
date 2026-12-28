import { BoosterTracker, type BoosterPhase } from '../domain/BoosterTracker';
import type { FrameSize, Region } from '../domain/regions';
import { boosterSearchRegion, readBooster } from './boosterTimer';
import type { FrameSource } from './contracts';

export interface BoosterStatus {
  phase: BoosterPhase | 'idle' | 'error' | 'image';
  region: Region | null;
  seconds?: number;
  error?: string;
}

export const IDLE_BOOSTER: BoosterStatus = { phase: 'idle', region: null };

// Ignore black loading frames. Sample a grid instead of scanning the whole
// crop when the timer is absent (the normal state for most of a hunt).
function isBlank({ data, width, height }: ImageData) {
  let visible = 0;
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
    const i = (y * width + x) * 4;
    if (Math.max(data[i], data[i + 1], data[i + 2]) > 48 && ++visible >= 5) return false;
  }
  return true;
}

export class BoosterSession {
  private tracker = new BoosterTracker();
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private region: Region | null = null;
  private search: Region;

  constructor(
    private source: FrameSource,
    size: FrameSize,
    private live: boolean,
    private publish: (status: BoosterStatus) => void,
    private alert: () => void,
  ) { this.search = boosterSearchRegion(size); }

  start() { this.read(); }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private read = () => {
    if (this.stopped) return;
    try {
      const frame = this.source.read(this.search);
      if (!frame) {
        this.tracker.update('unreadable', performance.now());
      } else {
        const { image, timestampMs } = frame;
        const panel = readBooster(image);
        const value = panel?.centiseconds;
        const observation = value ?? (panel || isBlank(image) ? 'unreadable' : 'missing');
        const result = this.live ? this.tracker.update(observation, timestampMs) : { phase: 'image' as const, alert: false };
        if (panel && value != null) {
          const crop = frame.sourceRegion ?? this.search;
          const b = panel.bounds;
          const w = crop.width / image.width, h = crop.height / image.height;
          // Keep the preview stable across sub-pixel changes in the decimal point.
          const x = crop.x + b.x * w, y = crop.y + b.y * h;
          if (!this.region || Math.abs(x - this.region.x) > 6 * w || Math.abs(y - this.region.y) > 4 * h) {
            this.region = { x, y, width: b.width * w, height: b.height * h };
          }
        } else if (result.phase !== 'active') this.region = null;
        this.publish({ phase: result.phase, region: this.region, seconds: value == null ? undefined : Math.ceil(value / 100) });
        if (result.alert && !this.stopped) this.alert();
      }
      if (this.live && !this.stopped) this.timer = setTimeout(this.read, 200);
    } catch (error) {
      this.publish({ phase: 'error', region: null, error: error instanceof Error ? error.message : '부스터 판독 실패' });
      this.stop();
    }
  };
}
