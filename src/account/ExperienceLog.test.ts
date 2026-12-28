import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExperienceLog } from './ExperienceLog';

beforeEach(() => {
  const store: Record<string, unknown> = {};
  Object.defineProperties(store, {
    getItem: { value: (key: string) => store[key] },
    setItem: { value: (key: string, value: string) => { store[key] = value; } },
    removeItem: { value: (key: string) => { delete store[key]; } },
  });
  vi.stubGlobal('localStorage', store);
});
afterEach(() => { vi.unstubAllGlobals(); });

it('persists pending data across a failed sync without exposing it to another account', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const log = new ExperienceLog('alice', save);
  log.add('2026-12-27', 115n);
  log.add('2026-12-27', 78n);
  log.add('2026-12-28', 1n);
  expect(log.total).toBe(194n);
  await expect(log.flush()).rejects.toThrow('offline');
  expect(new ExperienceLog('bob', save).dirty).toBe(false);
  expect(await new ExperienceLog('alice', save).flush()).toEqual(new Set(['2026-12-27', '2026-12-28']));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(save.mock.calls[1][1].earned).toBe('193');
  expect(save.mock.calls[2][1].earned).toBe('1');
  expect(new ExperienceLog('alice', save).dirty).toBe(false);
});

it('preserves new gains during an in-flight request and uses a stable session id', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const log = new ExperienceLog('alice', save);
  log.add('2026-12-27', 91n);
  const first = log.flush();
  log.add('2026-12-27', 10n);
  await first;
  expect(log.dirty).toBe(true);
  await log.flush();
  expect(save.mock.calls[1][1]).toEqual({ ...save.mock.calls[0][1], earned: '101' });
  expect(log.dirty).toBe(false);
});
