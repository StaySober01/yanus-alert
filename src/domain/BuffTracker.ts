import { DEFAULT_BUFF_ALERT_DELAY_SECONDS, DEFAULT_BUFF_MIN_NUMBER, validBuffAlertDelaySeconds, validBuffMinNumber } from './alertTiming';

export type BuffPhase = 'waiting' | 'armed' | 'missing' | 'alerted';
export interface BuffTracking {
  phase: BuffPhase;
  remainingMs: number;
  alert: boolean;
}

/** Only a captured frame without digits counts towards the delay. */
export class BuffTracker {
  private phase: BuffPhase = 'waiting';
  private missingSince: number | null = null;
  private lastAt = -Infinity;
  private minNumber = DEFAULT_BUFF_MIN_NUMBER;
  private peak: number | null = null;
  private delayMs = DEFAULT_BUFF_ALERT_DELAY_SECONDS * 1000;

  setMinNumber(value: number) {
    if (!validBuffMinNumber(value)) return;
    this.minNumber = value;
    // Preserve an armed countdown only if this cycle also met the new threshold.
    if (this.peak !== null && this.peak < value) {
      this.peak = null;
      this.missingSince = null;
      this.phase = 'waiting';
    }
  }

  setAlertDelaySeconds(seconds: number) {
    // Keep the original disappearance time and the once-per-cycle alert state.
    if (validBuffAlertDelaySeconds(seconds)) this.delayMs = Math.round(seconds * 1000);
  }

  update(value: number | 'unreadable' | null, at: number): BuffTracking {
    let alert = false;
    if (Number.isFinite(at) && at > this.lastAt) {
      this.lastAt = at;
      if (value !== null) {
        this.missingSince = null;
        if (typeof value === 'number' && value >= this.minNumber) {
          this.peak = Math.max(this.peak ?? value, value);
        }
        this.phase = this.peak === null ? 'waiting' : 'armed';
      } else if (this.phase === 'armed' || this.phase === 'missing') {
        this.missingSince ??= at;
        this.phase = 'missing';
        if (at - this.missingSince >= this.delayMs) {
          this.phase = 'alerted';
          this.peak = null;
          this.missingSince = null;
          alert = true;
        }
      }
    }
    const remainingMs = this.missingSince === null ? 0 : Math.max(0, this.delayMs - (this.lastAt - this.missingSince));
    return { phase: this.phase, remainingMs, alert };
  }
}
