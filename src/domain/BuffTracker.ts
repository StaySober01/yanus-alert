import { DEFAULT_BUFF_ALERT_DELAY_SECONDS, validBuffAlertDelaySeconds } from './alertTiming';

export const BUFF_MIN_NUMBER = 20;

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
  private delayMs = DEFAULT_BUFF_ALERT_DELAY_SECONDS * 1000;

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
        if (this.phase === 'alerted') this.phase = 'waiting';
        if (this.phase === 'missing' || (typeof value === 'number' && value >= BUFF_MIN_NUMBER)) this.phase = 'armed';
      } else if (this.phase === 'armed' || this.phase === 'missing') {
        this.missingSince ??= at;
        this.phase = 'missing';
        if (at - this.missingSince >= this.delayMs) {
          this.phase = 'alerted';
          this.missingSince = null;
          alert = true;
        }
      }
    }
    const remainingMs = this.missingSince === null ? 0 : Math.max(0, this.delayMs - (this.lastAt - this.missingSince));
    return { phase: this.phase, remainingMs, alert };
  }
}
