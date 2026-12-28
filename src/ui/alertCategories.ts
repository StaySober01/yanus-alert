import type { AlertKind } from '../audio/sounds';

export const alertCategories = [
  { id: 'basic', title: '기본 기능', kinds: ['yanus', 'rune'] },
  { id: 'extra', title: '추가 기능', kinds: ['buff'] },
] as const satisfies readonly { id: string; title: string; kinds: readonly AlertKind[] }[];
