import type { Point } from './regions';

export class RuneTracker {
  private present = false;
  private count = 0;
  private since = 0;
  private previous: boolean | null = null;
  private lastTime = -Infinity;
  private center?: Point;

  get trackedCenter() { return this.present ? this.center : undefined; }

  update(found: boolean | 'occluded', now: number, center?: Point) {
    // Count actual observations, not timer punctuality: background scheduling
    // can delay both appearance and absence samples. Never infer either from time alone.
    if (!Number.isFinite(now) || now <= this.lastTime) return { present: this.present, confirming: this.previous !== null && this.previous !== this.present, alert: false };
    this.lastTime = now;
    if (found === 'occluded') {
      // The last confirmed position is hidden. Break any absence streak without
      // clearing the alert latch, even if the player stands still for a long time.
      this.previous = null;
      this.count = 0;
      return { present: this.present, confirming: false, alert: false };
    }
    // Anchor the entire streak to its first center so small shifts cannot accumulate.
    const moved = center && this.center && (Math.abs(center.x - this.center.x) > 1 || Math.abs(center.y - this.center.y) > 1);
    if (found !== this.previous || (found && !this.present && moved)) {
      this.count = 0;
      this.since = now;
      if (!this.present) this.center = center;
    }
    this.previous = found;
    this.count++;
    let alert = false;
    if (found && !this.present && this.count >= 3 && now - this.since >= 800) { this.present = true; alert = true; }
    if (!found && this.present && this.count >= 5 && now - this.since >= 2000) {
      this.present = false;
      this.center = undefined;
    }
    return { present: this.present, confirming: found !== this.present, alert };
  }
}
