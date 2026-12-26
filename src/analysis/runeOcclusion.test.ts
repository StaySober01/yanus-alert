import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { afterEach, expect, it, vi } from 'vitest';
import { PurpleDiamondDetector } from './runeDetector';
import * as occlusion from './runeOcclusion';
import { RuneSession } from './RuneSession';

const fixture = (name: string) => PNG.sync.read(readFileSync(`samples/fixtures/${name}.png`));
const map = fixture('rune-absent-player');
const rune = fixture('rune-diagonal-background');
const background = fixture('rune-2026-10-23T06-32-38-290Z-background-missing');
const detector = new PurpleDiamondDetector();
const blank = () => ({ width: map.width, height: map.height, data: new Uint8ClampedArray(map.data) });
type Frame = ReturnType<typeof blank>;

// Preserve the captured core and black outline. Blend the translucent white rim
// into the destination terrain instead of copying the old map under it.
function placeRune(x: number, y: number, source = rune, image = blank()) {
  const [cx, cy] = source === rune ? [52, 48] : [86, 49];
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const d = Math.abs(dx) + Math.abs(dy);
    if (d > 6) continue;
    const src = ((cy + dy) * source.width + cx + dx) * 4;
    const dst = ((y + dy) * image.width + x + dx) * 4;
    for (let c = 0; c < 3; c++) {
      const color = image.data[dst + c];
      image.data[dst + c] = d <= 4 ? source.data[src + c] : Math.round(color + (255 - color) * (d === 5 ? 187 : 102) / 255);
    }
  }
  return image;
}

// Copy the actual yellow player and both outline rings over the rune.
function cover(image: Frame, left: number, top: number) {
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
    if (Math.hypot(x - 4.5, y - 4.5) > 5.2) continue;
    const src = ((83 + y) * map.width + 88 + x) * 4;
    image.data.set(map.data.subarray(src, src + 4), ((top + y) * image.width + left + x) * 4);
  }
  return image;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('recovers the visible 16 of 25 diamond pixels in both capture modes, but rejects deeper overlap', () => {
  for (const source of [rune, background]) {
    expect(detector.detect(cover(placeRune(87, 88, source), 88, 83))).toMatchObject({
      x: 84, y: 85, width: 7, height: 7, partial: true,
    });
    expect(detector.detect(cover(placeRune(88, 88, source), 88, 83))).toBeNull();
    expect(detector.detect(cover(placeRune(93, 88, source), 88, 83))).toBeNull();
  }
});

it('accepts exactly 60% visibility and holds the last position below that threshold', () => {
  const center = { x: 48, y: 44 };
  // Moving the player one pixel changes the exposed diamond from 15 to 13 pixels.
  const visible = cover(placeRune(48, 44), 40, 35);
  const hidden = cover(placeRune(48, 44), 41, 35);
  expect(detector.detect(visible)).toMatchObject({ x: 45, y: 41, partial: true });
  expect(detector.detect(hidden)).toBeNull();
  expect(detector.detect(hidden, center)).toBe('occluded');
  expect(detector.detect(hidden, { x: 129, y: 58 })).toBeNull();
});

it('keeps the 80% color requirement when the outlines match but only 14 of 18 exposed pixels are purple', () => {
  expect(detector.detect(cover(placeRune(48, 44, background), 39, 35))).toBeNull();
});

it.each([[48, 44], [129, 58], [60, 111], [127, 58], [62, 114], [85, 22], [61, 79], [24, 115]])(
  'checks player overlap from all directions around (%i, %i)', (cx, cy) => {
    let recovered = 0;
    for (const source of [rune, background]) {
      const image = placeRune(cx, cy, source);
      const base = image.data.slice();
      for (let top = cy - 14; top <= cy + 5; top++) for (let left = cx - 14; left <= cx + 5; left++) {
        let exposed = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > 3) continue;
          if (Math.hypot(cx + dx - left - 4.5, cy + dy - top - 4.5) > 5.2) exposed++;
        }
        if (exposed === 25) continue;
        image.data.set(base);
        const match = detector.detect(cover(image, left, top));
        if (exposed < 15) expect(match).toBeNull();
        else if (match) {
          expect(match).toMatchObject({ x: cx - 3, y: cy - 3, width: 7, height: 7 });
          recovered++;
        }
      }
    }
    // One of 216 eligible placements fails the color requirement in the background capture.
    expect(recovered).toBeGreaterThanOrEqual(215);
  },
);

it('rejects player-only terrain, a missing player and either missing rune outline', () => {
  expect(detector.detect(map)).toBeNull();
  for (const [x, y] of [[49, 40], [130, 54], [61, 107], [0, 0], [157, 123]]) {
    expect(detector.detect(cover(blank(), x, y))).toBeNull();
  }
  for (const remove of ['yellow', 'black', 'white']) {
    const image = cover(placeRune(48, 44), 49, 40);
    for (let y = 39; y <= 49; y++) for (let x = 43; x <= 58; x++) {
      const d = Math.abs(x - 48) + Math.abs(y - 44);
      const inPlayer = Math.hypot(x - 53.5, y - 44.5) <= 5.2;
      if (remove === 'yellow' ? inPlayer : !inPlayer && d === (remove === 'black' ? 4 : 5)) {
        image.data.set([120, 120, 120, 255], (y * image.width + x) * 4);
      }
    }
    expect(detector.detect(image), remove).toBeNull();
  }
});

it('runs the third pass only after both normal passes miss', () => {
  const third = vi.spyOn(occlusion, 'findOccludedRune');
  // The second position touches terrain diagonally and needs the 4-connected pass.
  for (const [x, y] of [[24, 115], [129, 58]]) {
    const partial = cover(placeRune(87, 88), 88, 83);
    const image = placeRune(x, y, background, partial);
    expect(detector.detect(image)).toMatchObject({ x: x - 3, y: y - 3, score: 0.84 });
  }
  expect(third).not.toHaveBeenCalled();
  detector.detect(cover(placeRune(87, 88), 88, 83));
  expect(third).toHaveBeenCalledTimes(1);
});

function live(first: Frame) {
  vi.useFakeTimers();
  let image = first;
  const alert = vi.fn(async () => ({ state: 'muted' as const })), publish = vi.fn();
  const session = new RuneSession(
    { read: () => ({ image: image as ImageData, timestampMs: Date.now() }) },
    { x: 0, y: 0, width: 1, height: 1 }, true, publish, alert,
  );
  session.start();
  return {
    alert, publish, session,
    show(frame: Frame, observations: number) {
      image = frame;
      vi.advanceTimersByTime(observations * 500);
    },
  };
}

it('requires three consecutive observations at one location, even across detection passes', () => {
  const a = cover(placeRune(48, 44), 49, 40);
  const b = cover(placeRune(129, 58), 130, 54);
  const { show, alert, session } = live(a);
  show(a, 1);
  show(b, 2);
  expect(alert).not.toHaveBeenCalled();
  show(placeRune(129, 58), 1);
  expect(alert).toHaveBeenCalledTimes(1);
  session.stop();
});

it('breaks an unconfirmed streak on heavy overlap and does not accumulate single-pixel drift', () => {
  const at = (x: number) => cover(placeRune(x, 44), x + 1, 40);
  const { show, alert, session } = live(at(48));
  show(at(49), 1);
  show(at(50), 1);
  expect(alert).not.toHaveBeenCalled();
  show(cover(placeRune(50, 44), 46, 40), 6);
  show(at(50), 2);
  expect(alert).not.toHaveBeenCalled();
  show(at(51), 1);
  expect(alert).toHaveBeenCalledTimes(1);
  session.stop();
});

it('holds a confirmed rune through long occlusion and needs five fresh uncovered misses to rearm', () => {
  const partial = cover(placeRune(48, 44), 49, 40);
  const hidden = cover(placeRune(48, 44), 44, 40);
  const absent = blank();
  const { show, alert, publish, session } = live(partial);
  show(partial, 2);
  expect(alert).toHaveBeenCalledTimes(1);
  show(hidden, 12);
  expect(publish).toHaveBeenLastCalledWith({ state: 'occluded' });
  show(partial, 3);
  expect(alert).toHaveBeenCalledTimes(1);
  show(absent, 4);
  show(hidden, 1);
  show(absent, 4);
  show(partial, 3);
  expect(alert).toHaveBeenCalledTimes(1);
  show(absent, 5);
  expect(publish).toHaveBeenLastCalledWith({ state: 'absent' });
  show(partial, 3);
  expect(alert).toHaveBeenCalledTimes(2);
  session.stop();
});

it('alerts for a different rune while the player still covers the previous location', () => {
  const { show, alert, session } = live(placeRune(48, 44));
  show(placeRune(48, 44), 2);
  show(cover(blank(), 44, 40), 10);
  const next = cover(placeRune(129, 58), 44, 40);
  show(next, 2);
  expect(alert).toHaveBeenCalledTimes(1);
  show(next, 1);
  expect(alert).toHaveBeenCalledTimes(2);
  show(next, 6);
  expect(alert).toHaveBeenCalledTimes(2);
  session.stop();
});
