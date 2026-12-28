import type { AlertKind } from '../audio/sounds';
import type { HuntMode } from '../domain/HuntTracker';
import type { RegionKey } from '../domain/regions';

export const alertCategories = [
  { id: 'basic', title: '기본 기능', kinds: ['yanus', 'rune'] },
  { id: 'extra', title: '추가 기능', kinds: ['buff', 'booster'] },
] as const satisfies readonly { id: string; title: string; kinds: readonly AlertKind[] }[];

export const huntModes = {
  experience: { name: '경험치 변화', target: '경험치' },
  mana: { name: '마나 소모', target: 'MP' },
  cooldown: { name: '쿨타임 변화', target: '쿨타임 아이콘' },
};

export const regionNames = { yanus: '솔 야누스', rune: '미니맵', buff: '사냥 멈춤', booster: '부스터' };

export function regionLabel(key: RegionKey, mode: HuntMode) {
  if (key === 'buff' && mode !== 'cooldown') return { name: huntModes[mode].target, automatic: true };
  return { name: regionNames[key], automatic: key === 'yanus' || key === 'booster' };
}
