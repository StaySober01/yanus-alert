export type Entry = { day: string; sessionId: string; earned: string };
type Save = (userId: string, entry: Entry) => Promise<void>;

// Keep unsent cumulative amounts across reloads. Another tab may retry a row,
// so only clear a snapshot if no one has written a higher total meanwhile.
export class ExperienceLog {
  private readonly prefix: string;
  private pending = new Map<string, Entry>();
  private active?: Promise<Set<string>>;
  private sessionId = crypto.randomUUID();
  private totals = new Map<string, bigint>();
  total = 0n;

  constructor(readonly userId: string, private save: Save) {
    this.prefix = 'yanus.pending.' + userId + '.';
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(this.prefix)) continue;
        const [sessionId, day] = key.slice(this.prefix.length).split('.');
        const earned = localStorage.getItem(key);
        if (earned && /^[1-9]\d{0,15}$/.test(earned) && /^\d{4}-\d{2}-\d{2}$/.test(day)
            && /^[\da-f-]{36}$/.test(sessionId)) this.pending.set(key, { sessionId, day, earned });
      }
    } catch { /* The current session can still sync directly from memory. */ }
  }

  add(day: string, gain: bigint) {
    if (gain <= 0n) return;
    this.total += gain;
    const total = (this.totals.get(day) ?? 0n) + gain;
    this.totals.set(day, total);
    const key = this.prefix + this.sessionId + '.' + day;
    const entry = { day, sessionId: this.sessionId, earned: String(total) };
    this.pending.set(key, entry);
    try { localStorage.setItem(key, entry.earned); } catch { /* Memory fallback. */ }
  }

  get dirty() { return this.pending.size > 0; }

  flush() {
    if (!this.active) this.active = this.write().finally(() => { this.active = undefined; });
    return this.active;
  }

  private async write() {
    const saved = new Set<string>();
    for (const [key, entry] of [...this.pending]) {
      await this.save(this.userId, entry);
      saved.add(entry.day);
      if (this.pending.get(key) === entry) this.pending.delete(key);
      try {
        if (localStorage.getItem(key) === entry.earned) localStorage.removeItem(key);
      } catch { /* A later retry is idempotent. */ }
    }
    return saved;
  }
}
