export type BoosterPhase = 'waiting' | 'confirming' | 'active' | 'ended';
type Reading = { value: number; at: number };

// A missing timer, an unreadable timer, and a visible 0.00 have different meanings.
export class BoosterTracker {
  private previous?: Reading;
  private armed = false;
  private ended = false;
  private missingSince?: number;
  private misses = 0;
  private lastAt = -Infinity;

  private get phase(): BoosterPhase {
    return this.armed ? 'active' : this.previous ? 'confirming' : this.ended ? 'ended' : 'waiting';
  }

  private finish() {
    this.previous = undefined;
    this.armed = false;
    this.ended = true;
    return { phase: this.phase, alert: true };
  }

  update(value: number | 'missing' | 'unreadable', at: number) {
    if (!Number.isFinite(at) || at <= this.lastAt) return { phase: this.phase, alert: false };
    this.lastAt = at;
    if (value !== 'missing') {
      this.misses = 0;
      this.missingSince = undefined;
    }

    const previous = this.previous;
    if (value === 'missing') {
      if (!this.armed) this.previous = undefined;
      else {
        this.missingSince ??= at;
        // A brief overlay or one missed decimal point is not an expiration.
        if (++this.misses >= 5 && at - this.missingSince >= 750) return this.finish();
      }
    } else if (value === 0) {
      // Do not alert when sharing begins with an already expired panel.
      if (this.armed && previous && previous.value * 10 - (at - previous.at) <= 500) return this.finish();
      if (!this.armed) this.previous = undefined;
    } else if (value !== 'unreadable') {
      if (previous) {
        const elapsed = at - previous.at;
        const fall = (previous.value - value) * 10;
        if (fall > 0 && Math.abs(elapsed - fall) <= 350) this.armed = true;
        else if (this.armed && value < previous.value && fall > elapsed + 500) {
          // Reject a missing tens digit instead of advancing the deadline.
          return { phase: this.phase, alert: false };
        }
      }
      this.previous = { value, at };
    }
    return { phase: this.phase, alert: false };
  }
}
