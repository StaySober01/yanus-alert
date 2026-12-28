import { expect, it } from 'vitest';
import { BoosterTracker } from './BoosterTracker';

it('requires a falling counter and alerts only once through 0.00 and removal', () => {
  const tracker = new BoosterTracker();
  const sequence = [0, 0, 'missing', 91, 91, 71, 51, 31, 11, 0, 0, 0,
    'missing', 'missing', 'missing', 'missing', 'missing', 'missing', 38, 18, 0] as const;
  const results = sequence.map((value, i) => tracker.update(value, i * 200));
  expect(results[4].phase).toBe('confirming');
  expect(results[5].phase).toBe('active');
  expect(results.flatMap(({ alert }, i) => alert ? [i] : [])).toEqual([9, 20]);
});

it('does not alert from an unarmed, frozen or initially expired timer', () => {
  for (const value of ['missing', 'unreadable', 0, 600] as const) {
    const tracker = new BoosterTracker();
    for (let i = 0; i < 20; i++) expect(tracker.update(i < 10 ? value : 'missing', i * 200).alert).toBe(false);
  }
});

it('rejects a false zero, tolerates occlusion and needs consecutive removals without an intervening capture failure', () => {
  const tracker = new BoosterTracker();
  tracker.update(820, 0);
  tracker.update(800, 200);
  expect(tracker.update(0, 400).alert).toBe(false);
  for (const time of [600, 800, 1000, 1200]) expect(tracker.update('missing', time).alert).toBe(false);
  expect(tracker.update(680, 1400).phase).toBe('active');
  for (const time of [1600, 1800, 2000, 2200]) expect(tracker.update('missing', time).alert).toBe(false);
  tracker.update('unreadable', 2400);
  for (const time of [2600, 2800, 3000, 3200]) expect(tracker.update('missing', time).alert).toBe(false);
  expect(tracker.update('missing', 3400)).toEqual({ phase: 'ended', alert: true });
  expect(tracker.update('missing', 3600).alert).toBe(false);
});
