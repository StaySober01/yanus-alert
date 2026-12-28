import { expect, it } from 'vitest';
import { parseSettings } from './storage';

it('keeps booster preferences separate from hunt mode and always locates the panel automatically', () => {
  const settings = parseSettings(JSON.stringify({
    version: 1, huntMode: 'mana', enabled: { booster: false }, volumes: { booster: 0 },
    regions: { booster: { x: 0, y: 0, width: 0.1, height: 0.1 } }, sounds: { booster: 'buff-beep-rise' },
  }));
  expect(settings).toMatchObject({
    huntMode: 'mana', enabled: { buff: true, booster: false }, volumes: { booster: 0 },
    regions: { booster: null }, sounds: { booster: 'booster-beep-triple' },
  });
  expect(parseSettings(JSON.stringify(settings))).toEqual(settings);
});

it('moves an existing buff into cooldown mode without losing its region, settings or audio', () => {
  const buff = { x: 0.1, y: 0.2, width: 0.03, height: 0.06 };
  const old = { version: 1, regions: { buff }, enabled: { buff: false }, buffMinNumber: 5,
    buffAlertDelaySeconds: 1.5, volumes: { buff: 0.2 }, sounds: { buff: 'buff-beep-rise' } };
  expect(parseSettings(JSON.stringify(old))).toMatchObject({ ...old, huntMode: 'cooldown' });
});

it('ignores legacy EXP and MP crops while preserving cooldown coordinates, mode and delays', () => {
  const buff = { x: 0.6, y: 0.1, width: 0.04, height: 0.05 };
  const huntRegions = { experience: { ...buff, y: 0.9 }, mana: { ...buff, y: 0.8 } };
  const saved = { version: 1, regions: { buff }, huntMode: 'mana', huntDelays: { experience: 15, mana: 3 } };
  const restored = parseSettings(JSON.stringify({ ...saved, huntRegions }));
  expect(restored).toMatchObject(saved);
  expect(restored).not.toHaveProperty('huntRegions');
  expect(parseSettings(JSON.stringify({ version: 1,
    huntDelays: { mana: -1, experience: 123 }, huntMode: 'invalid' }))).toMatchObject({
    huntMode: 'experience', huntDelays: { experience: 10, mana: 5 },
  });
});
it('restores separate beep choices and rejects a beep ID from another detector', () => {
  const sounds = { yanus: 'yanus-beep-short', rune: 'rune-beep-rise', buff: 'buff-beep-double', booster: 'booster-beep-fall' };
  const restored = parseSettings(JSON.stringify({ version: 1, sounds }));
  expect(restored.sounds).toEqual(sounds);
  restored.sounds.buff = sounds.rune;
  expect(parseSettings(JSON.stringify(restored)).sounds).toEqual({ ...sounds, buff: 'buff' });
});
it('restores each alert volume independently, including mute', () => {
  const volumes = { yanus: 0.35, rune: 0, buff: 0.85, booster: 0.15 };
  const settings = parseSettings(JSON.stringify({ version: 1, volume: 0.75, volumes }));
  expect(settings.volumes).toEqual(volumes);
  expect(parseSettings(JSON.stringify(settings)).volumes).toEqual(volumes);
});
it('keeps legacy mute and bounds or defaults individual volumes', () => {
  const restore = (volumes: unknown, volume?: number) =>
    parseSettings(JSON.stringify({ version: 1, volumes, volume })).volumes;
  expect(restore(undefined, 0)).toEqual({ yanus: 0, rune: 0, buff: 0, booster: 0 });
  expect(restore({ rune: 0.2, buff: null }, 0.6)).toEqual({ yanus: 0.6, rune: 0.2, buff: 0.6, booster: 0.6 });
  expect(restore({ yanus: 'loud', rune: 5, buff: -1 })).toEqual({ yanus: 0.35, rune: 1, buff: 0, booster: 0.35 });
  expect(restore(null)).toEqual({ yanus: 0.35, rune: 0.35, buff: 0.35, booster: 0.35 });
});
it('restores a custom buff minimum and falls back to 20 without changing the delay', () => {
  const restore = (buffMinNumber?: unknown) =>
    parseSettings(JSON.stringify({ version: 1, buffMinNumber, buffAlertDelaySeconds: 1.3 }));
  for (const minimum of [0, 1, 17, 50, 9999]) {
    expect(restore(minimum)).toMatchObject({ buffMinNumber: minimum, buffAlertDelaySeconds: 1.3 });
  }
  for (const invalid of [undefined, null, '15', -1, 0.5, 10000]) {
    expect(restore(invalid)).toMatchObject({ buffMinNumber: 20, buffAlertDelaySeconds: 1.3 });
  }
});
it('restores the buff delay independently and keeps 2 seconds for older or invalid settings', () => {
  const restore = (buffAlertDelaySeconds?: unknown) =>
    parseSettings(JSON.stringify({ version: 1, yanusAlertSeconds: 28, buffAlertDelaySeconds }));
  for (const seconds of [0, 0.1, 3.5, 120]) {
    expect(restore(seconds)).toMatchObject({ buffAlertDelaySeconds: seconds, yanusAlertSeconds: 28 });
  }
  for (const invalid of [undefined, null, '3', -0.1, 0.01, 120.1]) {
    expect(restore(invalid)).toMatchObject({ buffAlertDelaySeconds: 2, yanusAlertSeconds: 28 });
  }
});
it('defaults old or removed sound selections independently for each detector', () => {
  expect(parseSettings(JSON.stringify({ version: 1 })).sounds).toEqual({ yanus: 'yanus', rune: 'rune', buff: 'buff', booster: 'booster-beep-triple' });
  expect(parseSettings(JSON.stringify({ version: 1, sounds: { yanus: 'removed', rune: 'yanus' }, yanusAlertSeconds: 25 }))).toMatchObject({ sounds: { yanus: 'yanus', rune: 'rune' }, yanusAlertSeconds: 25 });
});
it('restores an independent buff area and defaults missing or malformed fields safely', () => {
  const rune = { x: 0, y: 0, width: 0.1, height: 0.2 };
  const buff = { x: 0.7, y: 0.01, width: 0.02, height: 0.03 };
  const old = { version: 1, regions: { rune }, sounds: { yanus: 'yanus-disappearing' } };
  expect(parseSettings(JSON.stringify(old))).toMatchObject({
    regions: { rune, buff: null }, enabled: { buff: true }, sounds: { yanus: 'yanus-disappearing', buff: 'buff' },
  });
  const saved = { ...old, regions: { rune, buff }, enabled: { buff: false } };
  expect(parseSettings(JSON.stringify(saved))).toMatchObject(saved);
  expect(parseSettings(JSON.stringify({ version: 1, regions: { buff: { ...buff, x: 2 } }, sounds: { buff: 'rune' } })))
    .toMatchObject({ regions: { buff: null }, sounds: { buff: 'buff' } });
});
it('restores a custom threshold and migrates old settings without losing preferences', () => {
  expect(parseSettings(JSON.stringify({ version: 1, yanusAlertSeconds: 25 })).yanusAlertSeconds).toBe(25);
  expect(parseSettings(JSON.stringify({ version: 1, volume: 0.7, enabled: { rune: false } }))).toMatchObject({
    volumes: { yanus: 0.7, rune: 0.7, buff: 0.7 }, enabled: { rune: false }, yanusAlertSeconds: 13,
  });
  for (const invalid of [0, 121, 1.5, '20', null]) expect(parseSettings(JSON.stringify({ version: 1, yanusAlertSeconds: invalid })).yanusAlertSeconds).toBe(13);
});
