import type { Point } from './regions';

// One native rune width. Small localization changes must not start a new cycle.
const NEW_RUNE_DISTANCE = 7;
interface Streak { count: number; since: number }

export class RuneTracker {
  private present = false;
  private lastTime = -Infinity;
  private center?: Point;
  private candidate?: Streak & { center?: Point };
  private missing?: Streak;

  get trackedCenter() { return this.center; }

  update(found: boolean | 'occluded', now: number, center?: Point) {
    if (!Number.isFinite(now) || now <= this.lastTime) return this.status(false);
    this.lastTime = now;
    if (found === 'occluded') {
      this.missing = undefined;
      this.candidate = undefined;
      return this.status(false);
    }
    if (!found) {
      this.candidate = undefined;
      if (this.present) {
        this.missing ??= { since: now, count: 0 };
        this.missing.count++;
        if (this.missing.count >= 5 && now - this.missing.since >= 2000) {
          this.present = false;
          this.center = undefined;
          this.missing = undefined;
        }
      }
      return this.status(false);
    }

    // Keep the old confirmed center during occlusion and while verifying a replacement.
    this.missing = undefined;
    const distant = center && this.center && Math.hypot(center.x - this.center.x, center.y - this.center.y) >= NEW_RUNE_DISTANCE;
    if (this.present && !distant) {
      this.candidate = undefined;
      return this.status(false);
    }

    const anchor = this.candidate?.center;
    if (!this.candidate || (anchor && center && (Math.abs(center.x - anchor.x) > 1 || Math.abs(center.y - anchor.y) > 1))) {
      this.candidate = { center, since: now, count: 0 };
    }
    this.candidate.count++;
    if (this.candidate.count < 3 || now - this.candidate.since < 800) return this.status(false);
    this.present = true;
    this.center = this.candidate.center;
    this.candidate = undefined;
    return this.status(true);
  }

  private status(alert: boolean) {
    return { present: this.present, confirming: !!(this.candidate || this.missing), alert };
  }
}
