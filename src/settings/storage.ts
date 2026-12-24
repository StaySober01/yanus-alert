import { REGION_KEYS, validRegion, type Region, type RegionKey } from '../domain/regions';
import {
  DEFAULT_BUFF_ALERT_DELAY_SECONDS, DEFAULT_BUFF_MIN_NUMBER, DEFAULT_YANUS_ALERT_SECONDS,
  validAlertSeconds, validBuffAlertDelaySeconds, validBuffMinNumber,
} from '../domain/alertTiming';
import { DEFAULT_SOUNDS, resolveSound, type AlertKind } from '../audio/sounds';
export interface Settings {
  version: 1;
  regions: Record<RegionKey, Region | null>;
  enabled: Record<RegionKey, boolean>;
  volume: number;
  yanusAlertSeconds: number;
  buffMinNumber: number;
  buffAlertDelaySeconds: number;
  sounds: Record<AlertKind, string>;
}
export const defaultSettings = (): Settings => ({
  version: 1,
  regions: { yanus: null, rune: null, buff: null },
  enabled: { yanus: true, rune: true, buff: true },
  volume: 0.35, yanusAlertSeconds: DEFAULT_YANUS_ALERT_SECONDS,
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
    }
    if (Number.isFinite(s.volume)) result.volume = Math.max(0, Math.min(1, s.volume));
    if (validAlertSeconds(s.yanusAlertSeconds)) result.yanusAlertSeconds = s.yanusAlertSeconds;
    if (validBuffMinNumber(s.buffMinNumber)) result.buffMinNumber = s.buffMinNumber;
    if (validBuffAlertDelaySeconds(s.buffAlertDelaySeconds)) result.buffAlertDelaySeconds = s.buffAlertDelaySeconds;
  } catch { /* Invalid saved data falls back to safe defaults. */ }
  return result;
}
export function loadSettings(): Settings { try { return parseSettings(localStorage.getItem(STORAGE_KEY)); } catch { return defaultSettings(); } }
export function saveSettings(settings: Settings): boolean { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); return true; } catch { return false; } }
