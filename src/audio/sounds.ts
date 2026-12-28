import { REGION_KEYS, type RegionKey } from '../domain/regions';
import { BEEPS, type Beep } from './beeps';

export type AlertKind = RegionKey;
export const SOUND_NAMES: Record<AlertKind, string> = { yanus: '야누스', rune: '룬', buff: '사냥 멈춤', booster: '부스터 종료' };
export type AlertSound = { id: string; kind: AlertKind; label: string } & ({ file: string } | { beep: Beep });

// Keep IDs stable so saved selections survive label/file changes.
export const DEFAULT_CLIPS = {
  yanus: { id: 'yanus', kind: 'yanus', label: '(일본어) 야누스 10초 남았어요', file: 'audio/yanus.mp3' },
  rune: { id: 'rune', kind: 'rune', label: '(일본어) 룬 나왔어요', file: 'audio/rune.mp3' },
  buff: { id: 'buff', kind: 'buff', label: '사냥 멈춤 · 두 번 울리는 효과음', file: 'audio/buff.mp3' },
} satisfies Record<Exclude<AlertKind, 'booster'>, AlertSound>;
export const ALERT_SOUNDS: readonly AlertSound[] = [
  ...Object.values(DEFAULT_CLIPS),
  { id: 'yanus-disappearing', kind: 'yanus', label: '(일본어) 야누스가 사라져', file: 'audio/yanus-disappearing.mp3' },
  { id: 'hunt-stopped', kind: 'buff', label: '(일본어) 캐릭터가 멈춰있어요', file: 'audio/hunt-stopped.mp3' },
  { id: 'booster-ending', kind: 'booster', label: '(일본어) 부스터 꺼져가요', file: 'audio/booster-ending.mp3' },
  { id: 'yanus-ko', kind: 'yanus', label: '(한국어) 야누스 꺼져가요', file: 'audio/yanus-ko.mp3' },
  { id: 'rune-ko', kind: 'rune', label: '(한국어) 룬 떴어요', file: 'audio/rune-ko.mp3' },
  { id: 'hunt-stopped-ko', kind: 'buff', label: '(한국어) 사냥 멈췄어요!', file: 'audio/hunt-stopped-ko.mp3' },
  { id: 'booster-ended-ko', kind: 'booster', label: '(한국어) 부스터 끝났어요!', file: 'audio/booster-ended-ko.mp3' },
  ...REGION_KEYS.flatMap(kind => BEEPS.map(beep => ({ kind, id: `${kind}-${beep.id}`, label: beep.label, beep }))),
];
export const DEFAULT_SOUNDS: Record<AlertKind, string> = {
  yanus: DEFAULT_CLIPS.yanus.id, rune: DEFAULT_CLIPS.rune.id, buff: DEFAULT_CLIPS.buff.id,
  booster: 'booster-beep-triple',
};
export const DEFAULT_VOLUMES: Record<AlertKind, number> = { yanus: 0.35, rune: 0.35, buff: 0.35, booster: 0.35 };
export function resolveSound(kind: AlertKind, id?: string): AlertSound {
  return ALERT_SOUNDS.find(sound => sound.kind === kind && sound.id === id)
    ?? ALERT_SOUNDS.find(sound => sound.id === DEFAULT_SOUNDS[kind])!;
}
