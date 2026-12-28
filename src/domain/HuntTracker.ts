export const HUNT_MODES = ['experience', 'mana', 'cooldown'] as const;
export type HuntMode = typeof HUNT_MODES[number];
export type ProgressMode = Exclude<HuntMode, 'cooldown'>;
export type HuntSample =
  | { kind: 'experience'; mask: Uint8Array; ink: number; percent?: string; value?: bigint }
  | { kind: 'mana' | 'bar'; value: number; maximum: number };

export interface HuntTracking {
  phase: 'waiting' | 'watching' | 'alerted';
  remainingMs: number;
  alert: boolean;
}

function compare(previous: HuntSample, sample: HuntSample) {
  if (previous.kind === 'experience' && sample.kind === 'experience') {
    if (previous.mask.length !== sample.mask.length) return 'reset';
    if (sample.value !== undefined && sample.value === previous.value) return 'same';
    let delta = 0;
    for (let i = 0; i < previous.mask.length; i++) {
      if (Math.abs(previous.mask[i] - sample.mask[i]) === 2) delta++;
    }
    return delta >= Math.max(3, Math.min(previous.ink, sample.ink) * 0.012) ? 'activity' : 'same';
  }
  if (sample.kind === 'experience' || previous.kind === 'experience') return 'reset';
  if (previous.maximum !== sample.maximum) return 'reset';
  if (sample.value === previous.value) return 'same';
  return sample.value < previous.value ? 'activity' : 'recovery';
}

/** Arm only on observed progress. A recovery becomes the next baseline, never a cast. */
export class HuntTracker {
  // The MP display can flash and alternate between readable digits and a visible fill.
  // Compare each unit with its own recent history while sharing the inactivity timer.
  private history = new Map<HuntSample['kind'], {
    baseline: HuntSample; at: number; candidate?: 'activity' | 'recovery';
  }>();
  private lastAt = -Infinity;
  private lastActivity: number | null = null;
  private alerted = false;

  private reset() {
    this.history.clear();
    this.lastActivity = null;
    this.alerted = false;
  }

  private status(now: number, delaySeconds: number, confirmed: boolean): HuntTracking {
    if (this.lastActivity === null) return { phase: 'waiting', remainingMs: 0, alert: false };
    const remainingMs = Math.max(0, this.lastActivity + delaySeconds * 1000 - now);
    const alert = !this.alerted && !remainingMs && confirmed;
    if (alert) this.alerted = true;
    return { phase: this.alerted ? 'alerted' : 'watching', remainingMs, alert };
  }

  update(sample: HuntSample | null, now: number, delaySeconds: number): HuntTracking {
    const waiting = { phase: 'waiting', remainingMs: 0, alert: false } as const;
    if (!Number.isFinite(now) || now <= this.lastAt) return waiting;
    if (!sample || now - this.lastAt > 2500) this.reset();
    this.lastAt = now;
    if (!sample) return waiting;
    const previous = this.history.get(sample.kind);
    if (!previous || now - previous.at > 2500) {
      this.history.set(sample.kind, { baseline: sample, at: now });
      return this.status(now, delaySeconds, false);
    }
    const change = compare(previous.baseline, sample);
    if (change === 'reset') {
      this.reset();
      this.history.set(sample.kind, { baseline: sample, at: now });
      return waiting;
    }

    // Require two observations on the same side of the baseline to reject one-frame noise.
    previous.at = now;
    if (change === 'same') previous.candidate = undefined;
    else if (change === previous.candidate) {
      previous.baseline = sample;
      previous.candidate = undefined;
      if (change === 'activity') {
        this.lastActivity = now;
        this.alerted = false;
      }
    } else previous.candidate = change;

    return this.status(now, delaySeconds, previous.candidate !== 'activity');
  }
}
