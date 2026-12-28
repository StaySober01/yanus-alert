import { sameRegion, type Region } from '../domain/regions';
import type { Frame, FrameSource } from './contracts';

type Read = (source: FrameSource) => void;
interface Poll { interval: number; due: number; read: Read }

// The alert and account have independent trackers and HUD reacquisition rules.
// Share pixels only during one sampling pass, never across different deadlines.
export class HudSampler {
  private polls = new Set<Poll>();
  private timer?: ReturnType<typeof setTimeout>;
  private origin = 0;
  private initial?: FrameSource;

  constructor(readonly source: FrameSource) {}

  watch(interval: number, read: Read) {
    const now = performance.now();
    if (!this.polls.size) this.origin = now;
    const due = this.origin + (Math.floor((now - this.origin) / interval) + 1) * interval;
    const poll = { interval, due, read };
    this.polls.add(poll);
    // Effects joining in the same turn can also share the initial HUD lookup.
    if (!this.initial) {
      this.initial = this.sharedSource();
      queueMicrotask(() => { this.initial = undefined; });
    }
    read(this.initial);
    this.schedule();
    return () => {
      this.polls.delete(poll);
      this.schedule();
    };
  }

  private schedule() {
    clearTimeout(this.timer);
    let next = Infinity;
    for (const poll of this.polls) next = Math.min(next, poll.due);
    if (next < Infinity) this.timer = setTimeout(this.tick, Math.max(0, Math.ceil(next - performance.now())));
  }

  private sharedSource(): FrameSource {
    const frames: { region: Region; frame: Frame | null }[] = [];
    return {
      read: region => {
        if (!region) return this.source.read();
        const cached = frames.find(entry => sameRegion(entry.region, region));
        if (cached) return cached.frame;
        const frame = this.source.read(region);
        frames.push({ region, frame });
        return frame;
      },
    };
  }

  private tick = () => {
    const now = performance.now();
    const source = this.polls.size > 1 ? this.sharedSource() : this.source;
    for (const poll of this.polls) {
      if (poll.due > now) continue;
      // A throttled tab must not confirm activity with back-to-back catch-up reads.
      poll.due = now - poll.due >= poll.interval / 2 ? now + poll.interval : poll.due + poll.interval;
      poll.read(source);
    }
    this.schedule();
  };
}
