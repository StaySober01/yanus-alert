import { createBeepBuffer } from './beeps';
import { DEFAULT_CLIPS, DEFAULT_VOLUMES, resolveSound, SOUND_NAMES, type AlertKind, type AlertSound } from './sounds';
export type { AlertKind } from './sounds';
export type Playback = { state: 'muted' | 'cancelled' }
  | { state: 'started'; finished: Promise<'played' | 'cancelled'> };
export const ALERT_FILES: Record<AlertKind, string> = {
  yanus: `${import.meta.env.BASE_URL}${DEFAULT_CLIPS.yanus.file}`,
  rune: `${import.meta.env.BASE_URL}${DEFAULT_CLIPS.rune.file}`,
  buff: `${import.meta.env.BASE_URL}${DEFAULT_CLIPS.buff.file}`,
};

export class AlertAudio {
  private context: AudioContext | null = null;
  private sources = new Map<AudioBufferSourceNode, { kind: AlertKind; level: AudioParam; cancel: () => void }>();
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
    const key = 'beep' in sound ? sound.beep.id : sound.file;
    const cached = this.buffers.get(key);
    if (cached) return cached;
    const pending = this.createBuffer(sound, context).catch(error => {
      if (this.buffers.get(key) === pending) this.buffers.delete(key);
      throw error;
    });
    this.buffers.set(key, pending);
    return pending;
  }
  private async createBuffer(sound: AlertSound, context: AudioContext): Promise<AudioBuffer> {
    if ('beep' in sound) return createBeepBuffer(context, sound.beep);
    const response = await fetch(`${import.meta.env.BASE_URL}${sound.file}`);
    if (!response.ok) throw new Error(`${SOUND_NAMES[sound.kind]} 알림 파일을 불러오지 못했습니다.`);
    return context.decodeAudioData(await response.arrayBuffer());
  }
  async play(kind: AlertKind, soundId?: string, signal?: AbortSignal): Promise<Playback> {
    if (signal?.aborted) return { state: 'cancelled' };
    if (this.volumes[kind] === 0) return { state: 'muted' };
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') throw new Error('알림음 테스트를 눌러 브라우저 오디오를 활성화해 주세요.');
    const generation = this.generation[kind];
    const cancelled = () => signal?.aborted || generation !== this.generation[kind] || ctx !== this.context;
    let buffer: AudioBuffer;
    try {
      buffer = await this.load(resolveSound(kind, soundId), ctx);
    } catch (error) {
      if (cancelled()) return { state: 'cancelled' };
      throw error;
    }
    if (cancelled()) return { state: 'cancelled' };
    if (ctx.state !== 'running') throw new Error('알림음 테스트로 오디오를 다시 활성화해 주세요.');
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = this.volumes[kind];
    source.connect(gain);
    gain.connect(ctx.destination);
    let finish!: (result: 'played' | 'cancelled') => void;
    const finished = new Promise<'played' | 'cancelled'>(resolve => { finish = resolve; });
    const cleanup = () => {
      signal?.removeEventListener('abort', cancel);
      this.sources.delete(source);
      source.onended = null;
      source.disconnect();
      gain.disconnect();
    };
    const cancel = () => {
      cleanup();
      try { source.stop(); } catch { /* Already ended. */ }
      finish('cancelled');
    };
    this.sources.set(source, { kind, level: gain.gain, cancel });
    signal?.addEventListener('abort', cancel, { once: true });
    source.onended = () => { cleanup(); finish('played'); };
    try { source.start(); }
    catch (error) { cleanup(); throw error; }
    return { state: 'started', finished };
  }
  stop(kind?: AlertKind) {
    for (const key of Object.keys(this.generation) as AlertKind[]) {
      if (!kind || key === kind) this.generation[key]++;
    }
    for (const playing of this.sources.values()) if (!kind || playing.kind === kind) playing.cancel();
  }
  close() { this.stop(); this.buffers.clear(); void this.context?.close().catch(() => {}); this.context = null; }
}
