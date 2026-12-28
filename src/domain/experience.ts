export type ExperienceReading = { value: bigint; percent: number };
type Reading = ExperienceReading & { time: number };
export const STEP = 800_000_000_000n;

export function colorLevel(value: bigint) {
  return value <= 0n ? 0 : Math.min(5, 1 + Number(value / STEP));
}

export function koreaDay(time = Date.now()) {
  return new Date(time + 9 * 3600_000).toISOString().slice(0, 10);
}

export function shiftDay(day: string, delta: number) {
  return new Date(Date.parse(day) + delta * 86_400_000).toISOString().slice(0, 10);
}

export function formatExperience(value: bigint) {
  if (value < 100_000_000n) return value.toLocaleString('ko-KR');
  const jo = value / 1_000_000_000_000n;
  const eok = value / 100_000_000n % 10_000n;
  return [jo && jo.toLocaleString('ko-KR') + '조', eok && eok.toLocaleString('ko-KR') + '억'].filter(Boolean).join(' ');
}

function compatible(a: Reading, b: Reading) {
  const elapsed = b.time - a.time;
  const gain = b.value - a.value;
  if (elapsed <= 0 || elapsed > 30_000 || gain < 0n || b.percent < a.percent) return false;
  // Allow bursts well above regular hunting, but reject jumps in high digits.
  if (gain > BigInt(Math.ceil(elapsed / 1000)) * 10_000_000_000n) return false;
  // Both measurements must imply the same level requirement, allowing for
  // the HUD's rounding to 0.001 percent. At zero there is no ratio to check.
  if (!a.value) return true;
  const diff = a.value * BigInt(b.percent) - b.value * BigInt(a.percent);
  return (diff < 0n ? -diff : diff) <= b.value;
}

/** Confirm an observation with the following frame before adding its delta. */
export class ExperienceTracker {
  private baseline?: Reading;
  private pending?: Reading;

  update(reading: ExperienceReading | null, time: number) {
    if (!reading) return null;
    const next = { ...reading, time };
    const current = this.pending;
    this.pending = next;
    if (!current || !compatible(current, next)) return null;

    const prev = this.baseline;
    this.baseline = current;
    // Rebase on a level-up, character switch or long interruption.
    if (!prev || !compatible(prev, current)) return { day: koreaDay(current.time), gain: 0n };
    return { day: koreaDay(current.time), gain: current.value - prev.value };
  }
}
