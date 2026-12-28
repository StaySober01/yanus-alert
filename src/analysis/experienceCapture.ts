import type { FrameSource } from './contracts';
import { HudSampler } from './HudSampler';
import type { FrameSize, Region } from '../domain/regions';
import { ExperienceTracker } from '../domain/experience';
import { readExperience } from './huntImage';
import { automaticHuntRegion, huntSearchRegion } from './huntRegion';

export type RecordProgress = (result: { day: string; gain: bigint } | null) => void;

// Runs only for a signed-in live capture, independently of the selected alert.
export function captureExperience(input: FrameSource | HudSampler, size: FrameSize, report: RecordProgress) {
  const sampler = input instanceof HudSampler ? input : new HudSampler(input);
  const tracker = new ExperienceTracker();
  let region: Region | null = null;
  let misses = 0;
  return sampler.watch(500, source => {
    try {
      if (!region) {
        const hud = source.read(huntSearchRegion(size));
        if (hud) region = automaticHuntRegion(size, 'experience', hud.image);
      }
      const frame = region && source.read(region);
      const result = tracker.update(frame && readExperience(frame.image), Date.now());
      if (result) {
        misses = 0;
        report(result);
        return;
      }
    } catch { /* A transient capture error must not stop the alerts. */ }
    if (++misses >= 6) {
      region = null;
      misses = 0;
      report(null);
    }
  });
}
