import { expect, it } from 'vitest';
import { colorLevel, ExperienceTracker, formatExperience, koreaDay, shiftDay, STEP } from './experience';

it('uses distinct empty and positive colors and changes shade at each 8,000억', () => {
  expect([0n, 1n, STEP - 1n, STEP, STEP * 2n, STEP * 3n, STEP * 4n, STEP * 50n].map(colorLevel))
    .toEqual([0, 1, 1, 2, 3, 4, 5, 5]);
  expect(formatExperience(STEP)).toBe('8,000억');
  expect(formatExperience(4n * STEP)).toBe('3조 2,000억');
  expect(formatExperience(1_000_000_000_000n)).toBe('1조');
  expect(formatExperience(101n)).toBe('101');
});

it('assigns confirmed gains to the observation day in Korea, including leap days', () => {
  const at = Date.parse('2024-02-29T15:00:00.000Z');
  expect(koreaDay(at)).toBe('2024-03-01');
  expect(shiftDay(koreaDay(at), -1)).toBe('2024-02-29');
  const tracker = new ExperienceTracker();
  const a = { value: 56_277_365_568_195n, percent: 56553 };
  const b = { ...a, value: a.value + 150_000_000n };
  expect(tracker.update(a, at - 1000)).toBeNull();
  expect(tracker.update(b, at - 500)?.gain).toBe(0n);
  expect(tracker.update(b, at)).toEqual({ day: '2024-02-29', gain: 150_000_000n });
  expect(tracker.update(b, at + 500)).toEqual({ day: '2024-03-01', gain: 0n });
});

it('counts continuous increases without requiring identical frames and ignores an OCR spike', () => {
  const tracker = new ExperienceTracker();
  const gains = [0, 1, 2, 500000, 4, 5, 6, 6].map((n, i) =>
    tracker.update({ value: 100_000_000_000_000n + BigInt(n) * 100_000_000n, percent: 50000 }, i * 500)?.gain ?? 0n);
  expect(gains.reduce((a, b) => a + b)).toBe(600_000_000n);
});

it('does not turn level-ups, switches or long gaps into gains', () => {
  const tracker = new ExperienceTracker();
  const a = { value: 217_978_944_767_570n, percent: 67332 };
  const b = { value: 218_016_788_059_084n, percent: 67344 };
  tracker.update(a, 0);
  tracker.update(a, 500);
  tracker.update(b, 10000);
  expect(tracker.update(b, 10500)?.gain).toBe(37_843_291_514n);
  for (const [index, reading] of [
    { ...b, percent: 98500 }, { value: 10n, percent: 0 }, a,
  ].entries()) {
    const t = 11000 + index * 1000;
    tracker.update(reading, t);
    expect(tracker.update(reading, t + 500)?.gain).toBe(0n);
  }
  tracker.update(null, 45000);
  tracker.update(b, 47000);
  expect(tracker.update(b, 47500)?.gain).toBe(0n);
});
