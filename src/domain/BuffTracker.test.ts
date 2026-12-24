import { expect, it } from 'vitest';
import { BuffTracker } from './BuffTracker';

it('does not arm on a blank region or values below 20', () => {
  const tracker = new BuffTracker();
  tracker.update(null, 0);
  tracker.update(19, 500);
  tracker.update('unreadable', 1000);
  tracker.update(null, 1500);
  expect(tracker.update(null, 4000)).toMatchObject({ phase: 'waiting', alert: false });
});

it('allows an immediate alert on the first missing frame only after arming', () => {
  const tracker = new BuffTracker();
  tracker.setAlertDelaySeconds(0);
  expect(tracker.update(null, 0).alert).toBe(false);
  tracker.update(20, 100);
  expect(tracker.update('unreadable', 200).alert).toBe(false);
  expect(tracker.update(null, 300)).toMatchObject({ phase: 'alerted', alert: true, remainingMs: 0 });
  expect(tracker.update(null, 400).alert).toBe(false);
});

it('keeps the elapsed absence and alert latch when the delay changes', () => {
  const tracker = new BuffTracker();
  tracker.update(24, 0);
  tracker.update(null, 100);
  tracker.setAlertDelaySeconds(3.5);
  expect(tracker.update(null, 2100)).toMatchObject({ phase: 'missing', remainingMs: 1500, alert: false });
  tracker.setAlertDelaySeconds(1);
  expect(tracker.update(null, 2200)).toMatchObject({ phase: 'alerted', alert: true });
  tracker.setAlertDelaySeconds(0);
  expect(tracker.update(null, 2300).alert).toBe(false);
});

it('ignores invalid edits and starts the custom delay over when digits return', () => {
  const tracker = new BuffTracker();
  tracker.setAlertDelaySeconds(1.2);
  for (const invalid of [-1, 120.1, 0.01, NaN, Infinity]) tracker.setAlertDelaySeconds(invalid);
  tracker.update(20, 0);
  tracker.update(null, 100);
  tracker.update(5, 1299);
  expect(tracker.update(null, 1500).remainingMs).toBe(1200);
  expect(tracker.update(null, 2699).alert).toBe(false);
  expect(tracker.update(null, 2700).alert).toBe(true);
});

it('arms on 20, waits for disappearance even at zero, and alerts once per qualifying cycle', () => {
  const tracker = new BuffTracker();
  expect(tracker.update(20, 0)).toMatchObject({ phase: 'armed', alert: false });
  expect(tracker.update(1, 19000).alert).toBe(false);
  expect(tracker.update(0, 20000)).toMatchObject({ phase: 'armed', alert: false });
  expect(tracker.update(null, 21000)).toMatchObject({ phase: 'missing', remainingMs: 2000 });
  expect(tracker.update(null, 22999)).toMatchObject({ alert: false, remainingMs: 1 });
  expect(tracker.update(null, 23000)).toMatchObject({ phase: 'alerted', alert: true });
  expect(tracker.update(null, 30000).alert).toBe(false);
  tracker.update(19, 31000);
  tracker.update(null, 32000);
  expect(tracker.update(null, 34000).alert).toBe(false);
  tracker.update(24, 35000);
  tracker.update(null, 36000);
  expect(tracker.update(null, 38000).alert).toBe(true);
});

it.each([1, 27, 'unreadable'] as const)('restarts the full delay if %s appears during it', value => {
  const tracker = new BuffTracker();
  tracker.update(21, 0);
  tracker.update(null, 100);
  expect(tracker.update(value, 2099)).toMatchObject({ phase: 'armed', alert: false });
  expect(tracker.update(null, 2100).remainingMs).toBe(2000);
  expect(tracker.update(null, 4099).alert).toBe(false);
  expect(tracker.update(null, 4100).alert).toBe(true);
});
