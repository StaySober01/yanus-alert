import { client } from './client';

export type History = Record<string, bigint>;
interface Period { start: string; end: string }
const POLL_MS = 30_000;
const RECONCILE_MS = 5 * 60_000;

function merge(history: History, { start, end }: Period, rows: { day: string; earned: string }[]) {
  const next: History = { ...history };
  for (const day of Object.keys(next)) if (day >= start && day <= end) delete next[day];
  for (const row of rows) next[row.day] = BigInt(row.earned);
  const keys = Object.keys(next);
  return keys.length === Object.keys(history).length && keys.every(day => next[day] === history[day])
    ? history : next;
}

// One request at a time. A save during an initial load must be reflected even
// if that load returns a snapshot from before the write.
export function watchExperienceDays(start: string, end: string, today: string,
  publish: (days: History | null) => void) {
  const period = { start, end };
  let history: History = {};
  let stopped = false, fetching = false;
  let queued: Period | undefined;
  let fullAt = -Infinity, todayAt = -Infinity;

  async function refresh(range: Period) {
    if (stopped) return;
    if (fetching) {
      queued = queued ? {
        start: queued.start < range.start ? queued.start : range.start,
        end: queued.end > range.end ? queued.end : range.end,
      } : range;
      return;
    }
    fetching = true;
    const requestedAt = performance.now();
    try {
      const { data, error } = await client.rpc('experience_days', { p_start: range.start, p_end: range.end });
      if (error) throw error;
      if (stopped) return;
      history = merge(history, range, data);
      if (range.start === start && range.end === end) fullAt = requestedAt;
      if (range.start <= today && today <= range.end) todayAt = requestedAt;
      publish(history);
    } catch {
      fullAt = -Infinity;
      if (!stopped) publish(null);
    } finally {
      fetching = false;
      const pending = queued;
      queued = undefined;
      if (pending) void refresh(fullAt === -Infinity ? period : pending);
    }
  }

  function poll() {
    if (fetching || document.hidden) return;
    const now = performance.now();
    if (now - fullAt >= RECONCILE_MS) void refresh(period);
    else if (start <= today && today <= end && now - todayAt >= POLL_MS) void refresh({ start: today, end: today });
  }
  void refresh(period);
  const timer = window.setInterval(poll, POLL_MS);
  window.addEventListener('focus', poll);
  return {
    saved(days: Set<string>) {
      const relevant = [...days].filter(day => day >= start && day <= end).sort();
      if (!relevant.length) return;
      if (document.hidden) {
        if (relevant[0] < today) fullAt = -Infinity;
        todayAt = -Infinity;
        return;
      }
      const range = { start: relevant[0], end: relevant[relevant.length - 1] };
      void refresh(fullAt === -Infinity && !fetching ? period : range);
    },
    stop() {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
    },
  };
}
