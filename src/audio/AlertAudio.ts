import { DEFAULT_VOLUMES, resolveSound, SOUND_NAMES, type AlertKind, type AlertSound } from './sounds';
export type { AlertKind } from './sounds';
export const ALERT_FILES: Record<AlertKind, string> = {
  yanus: `${import.meta.env.BASE_URL}${resolveSound('yanus').file}`,
  rune: `${import.meta.env.BASE_URL}${resolveSound('rune').file}`,
  buff: `${import.meta.env.BASE_URL}${resolveSound('buff').file}`,
};

export class AlertAudio {
  private context: AudioContext | null = null;
  private sources = new Map<AudioBufferSourceNode, { kind: AlertKind; level: AudioParam }>();
  private volumes = { ...DEFAULT_VOLUMES };
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private generation: Record<AlertKind, number> = { yanus: 0, rune: 0, buff: 0 };
  async prepare() { this.context ??= new AudioContext(); await this.context.resume(); }
  setVolume(kind: AlertKind, volume: number) {
    if (!Number.isFinite(volume)) return;
    const next = Math.max(0, Math.min(1, volume));
    if (this.volumes[kind] === next) return;
    this.volumes[kind] = next;
    if (next === 0) {
      this.stop(kind);
      return;
    }
    for (const playing of this.sources.values()) {
      if (playing.kind === kind) playing.level.value = next;
    }
  }
  async test(kind: AlertKind, soundId?: string) {
    if (this.volumes[kind] === 0) return;
    const generation = this.generation[kind];
    await this.prepare();
    if (generation === this.generation[kind]) await this.play(kind, soundId);
  }
  private load(sound: AlertSound, context: AudioContext): Promise<AudioBuffer> {
    const kind = sound.id;
    const cached = this.buffers.get(kind);
    if (cached) return cached;
    const pending = fetch(`${import.meta.env.BASE_URL}${sound.file}`).then(async response => {
      if (!response.ok) throw new Error(`${SOUND_NAMES[sound.kind]} 알림 파일을 불러오지 못했습니다.`);
      return context.decodeAudioData(await response.arrayBuffer());
    }).catch(error => {
      if (this.buffers.get(kind) === pending) this.buffers.delete(kind);
      throw error;
    });
    this.buffers.set(kind, pending);
    return pending;
  }
  async play(kind: AlertKind, soundId?: string) {
    if (this.volumes[kind] === 0) return;
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') throw new Error('알림음 테스트를 눌러 브라우저 오디오를 활성화해 주세요.');
    const generation = this.generation[kind];
    const buffer = await this.load(resolveSound(kind, soundId), ctx);
    // Loading/decoding can finish after stop, OFF, or a closed session.
    if (generation !== this.generation[kind] || ctx !== this.context) return;
    if (ctx.state !== 'running') throw new Error('알림음 테스트로 오디오를 다시 활성화해 주세요.');
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = this.volumes[kind];
    source.connect(gain); gain.connect(ctx.destination); this.sources.set(source, { kind, level: gain.gain });
    source.onended = () => { this.sources.delete(source); source.disconnect(); gain.disconnect(); };
    source.start();
  }
  stop(kind?: AlertKind) {
    for (const key of Object.keys(this.generation) as AlertKind[]) {
      if (!kind || key === kind) this.generation[key]++;
    }
    for (const [source, playing] of this.sources) {
      if (kind && playing.kind !== kind) continue;
      this.sources.delete(source);
      try { source.stop(); } catch { /* Already ended. */ }
    }
  }
  close() { this.stop(); this.buffers.clear(); void this.context?.close().catch(() => {}); this.context = null; }
}
