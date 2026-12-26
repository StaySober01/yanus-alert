import { expect, it } from 'vitest';
import { RuneTracker } from './RuneTracker';

const a = { x: 20, y: 30 };
const b = { x: 27, y: 30 };

function confirmed() {
  const tracker = new RuneTracker();
  tracker.update(true, 0, a);
  tracker.update(true, 500, a);
  expect(tracker.update(true, 1000, a).alert).toBe(true);
  return tracker;
}

it('confirms a distant rune after occlusion without waiting for five empty frames', () => {
  const tracker = confirmed();
  tracker.update('occluded', 2000);
  tracker.update('occluded', 12000);
  expect(tracker.update(true, 12500, b)).toMatchObject({ confirming: true, alert: false });
  expect(tracker.trackedCenter).toEqual(a);
  expect(tracker.update(true, 13000, b).alert).toBe(false);
  expect(tracker.update(true, 13500, b).alert).toBe(true);
  expect(tracker.trackedCenter).toEqual(b);
  expect(tracker.update(true, 14000, b).alert).toBe(false);
});

it('ignores nearby movement and requires three stable observations spanning 800ms for a replacement', () => {
  const tracker = confirmed();
  for (const t of [1500, 2000, 2500]) expect(tracker.update(true, t, { x: 26, y: 30 }).alert).toBe(false);
  expect(tracker.trackedCenter).toEqual(a);
  for (const t of [3000, 3200, 3400]) expect(tracker.update(true, t, b).alert).toBe(false);
  expect(tracker.update(true, 3800, b).alert).toBe(true);
});

it('discards a replacement streak on occlusion, absence, return or a different candidate', () => {
  for (const interruption of ['occluded', false, a, { x: 70, y: 80 }] as const) {
    const tracker = confirmed();
    tracker.update(true, 1500, b);
    tracker.update(true, 2000, b);
    if (typeof interruption === 'object') tracker.update(true, 2500, interruption);
    else tracker.update(interruption, 2500);
    expect(tracker.update(true, 3000, b).alert).toBe(false);
    expect(tracker.update(true, 3000, b).alert).toBe(false);
    expect(tracker.update(true, 3500, b).alert).toBe(false);
    expect(tracker.update(true, 4000, b).alert).toBe(true);
  }
});
