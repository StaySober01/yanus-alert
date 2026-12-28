import { REGION_KEYS, clamp, validRegion, type Region, type RegionKey } from '../domain/regions';
import {
  DEFAULT_BUFF_ALERT_DELAY_SECONDS, DEFAULT_BUFF_MIN_NUMBER, DEFAULT_YANUS_ALERT_SECONDS,
  validAlertSeconds, validBuffAlertDelaySeconds, validBuffMinNumber,
} from '../domain/alertTiming';
import { DEFAULT_SOUNDS, DEFAULT_VOLUMES, resolveSound, type AlertKind } from '../audio/sounds';
import type { HuntMode, ProgressMode } from '../domain/HuntTracker';
export interface Settings {
  version: 1;
  regions: Record<RegionKey, Region | null>;
  enabled: Record<RegionKey, boolean>;
  volumes: Record<AlertKind, number>;
  yanusAlertSeconds: number;
  // The original buff slot holds the shared sound/switch and the cooldown crop.
  huntMode: HuntMode;
  huntRegions: Record<ProgressMode, Region | null>;
  huntDelays: Record<ProgressMode, number>;
  buffMinNumber: number;
  buffAlertDelaySeconds: number;
  sounds: Record<AlertKind, string>;
}
export const defaultSettings = (): Settings => ({
  version: 1,
  regions: { yanus: null, rune: null, buff: null },
  enabled: { yanus: true, rune: true, buff: true },
  volumes: { ...DEFAULT_VOLUMES },
  yanusAlertSeconds: DEFAULT_YANUS_ALERT_SECONDS,
  huntMode: 'experience',
  huntRegions: { experience: null, mana: null },
  huntDelays: { experience: 10, mana: 5 },
  buffMinNumber: DEFAULT_BUFF_MIN_NUMBER,
  buffAlertDelaySeconds: DEFAULT_BUFF_ALERT_DELAY_SECONDS,
  sounds: { ...DEFAULT_SOUNDS },
});
export const STORAGE_KEY = 'maple-alert.settings.v1';
export function parseSettings(raw: string | null): Settings {
  const result = defaultSettings();
  if (!raw) return result;
  try {
    const s = JSON.parse(raw);
    if (s?.version !== 1) return result;
    for (const key of REGION_KEYS) {
      if (validRegion(s.regions?.[key])) result.regions[key] = s.regions[key];
      if (typeof s.enabled?.[key] === 'boolean') result.enabled[key] = s.enabled[key];
      result.sounds[key] = resolveSound(key, s.sounds?.[key]).id;
      // Older v1 settings stored one volume for all alerts, including mute.
      const volume = Number.isFinite(s.volumes?.[key]) ? s.volumes[key] : s.volume;
      if (Number.isFinite(volume)) result.volumes[key] = clamp(volume);
    }
    if (validAlertSeconds(s.yanusAlertSeconds)) result.yanusAlertSeconds = s.yanusAlertSeconds;
    if (s.huntMode === 'experience' || s.huntMode === 'mana' || s.huntMode === 'cooldown') result.huntMode = s.huntMode;
    else if (result.regions.buff) result.huntMode = 'cooldown';
    for (const mode of ['experience', 'mana'] as const) {
      if (validRegion(s.huntRegions?.[mode])) result.huntRegions[mode] = s.huntRegions[mode];
      if (validAlertSeconds(s.huntDelays?.[mode])) result.huntDelays[mode] = s.huntDelays[mode];
    }
    if (validBuffMinNumber(s.buffMinNumber)) result.buffMinNumber = s.buffMinNumber;
    if (validBuffAlertDelaySeconds(s.buffAlertDelaySeconds)) result.buffAlertDelaySeconds = s.buffAlertDelaySeconds;
  } catch { /* Invalid saved data falls back to safe defaults. */ }
  return result;
}
export function loadSettings(): Settings { try { return parseSettings(localStorage.getItem(STORAGE_KEY)); } catch { return defaultSettings(); } }
export function saveSettings(settings: Settings): boolean { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); return true; } catch { return false; } }
