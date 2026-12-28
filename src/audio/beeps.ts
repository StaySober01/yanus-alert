type Pulse = readonly [startHz: number, durationMs: number, endHz?: number];

export interface Beep {
  id: string;
  label: string;
  pulses: readonly Pulse[];
  gapMs?: number;
}

export const BEEPS: readonly Beep[] = [
  { id: 'beep-short', label: '비프 · 짧게 한 번', pulses: [[920, 170]] },
  { id: 'beep-low', label: '비프 · 낮고 길게', pulses: [[410, 440]] },
  { id: 'beep-double', label: '비프 · 빠르게 두 번', pulses: [[1100, 95], [1100, 95]], gapMs: 65 },
  { id: 'beep-triple', label: '비프 · 세 번 연속', pulses: [[740, 115], [740, 115], [740, 115]], gapMs: 85 },
  { id: 'beep-rise', label: '비프 · 올라가는 소리', pulses: [[480, 280, 1240]] },
  { id: 'beep-fall', label: '비프 · 내려가는 소리', pulses: [[1150, 340, 420]] },
  { id: 'beep-alternate', label: '비프 · 높은음과 낮은음 교차', pulses: [[1040, 135], [640, 135], [1040, 135], [640, 135]], gapMs: 35 },
  { id: 'beep-short-long', label: '비프 · 짧게 한 번, 길게 한 번', pulses: [[570, 95], [570, 360]], gapMs: 110 },
];

// A single buffer gives a whole pattern one stop event and one completion time.
export function createBeepBuffer(context: BaseAudioContext, beep: Beep): AudioBuffer {
  const rate = context.sampleRate;
  const samples = (ms: number) => Math.round(rate * ms / 1000);
  const gap = samples(beep.gapMs ?? 0);
  const length = beep.pulses.reduce((total, [, ms]) => total + samples(ms), 0) + gap * (beep.pulses.length - 1);
  const buffer = context.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const attack = samples(6);
  const release = samples(24);
  let offset = 0;
  for (const [startHz, ms, endHz = startHz] of beep.pulses) {
    const count = samples(ms);
    let phase = 0;
    for (let i = 0; i < count; i++) {
      // Fade both ends of every pulse to avoid clicks, including between repeats.
      const fade = Math.min(1, i / attack, (count - 1 - i) / release);
      const envelope = 0.5 - 0.5 * Math.cos(Math.PI * fade);
      data[offset + i] = 0.22 * envelope * Math.sin(phase);
      const hz = startHz + (endHz - startHz) * i / (count - 1);
      phase += 2 * Math.PI * hz / rate;
    }
    offset += count + gap;
  }
  return buffer;
}
