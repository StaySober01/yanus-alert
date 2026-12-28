import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AlertAudio, ALERT_FILES } from './AlertAudio';
import { ALERT_SOUNDS, type AlertSound } from './sounds';
import { BEEPS } from './beeps';
import { REGION_KEYS } from '../domain/regions';
class FakeContext {
  state='running'; destination={};
  sampleRate = 48000;
  createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
    const data = new Float32Array(length);
    return { length, sampleRate, numberOfChannels: channels, getChannelData: () => data };
  });
  resume=vi.fn(async()=>{}); close=vi.fn(async()=>{});
  decodeAudioData=vi.fn(async()=>({} as AudioBuffer));
  created: {stop:ReturnType<typeof vi.fn>; start:ReturnType<typeof vi.fn>; buffer:AudioBuffer|null; onended: (() => void) | null}[]=[];
  createBufferSource(){const node={buffer:null as AudioBuffer|null,connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn(),onended:null};this.created.push(node);return node;}
  gains: { value: number }[] = [];
  createGain() {
    const gain = { value: 0 };
    this.gains.push(gain);
    return { gain, connect: vi.fn(), disconnect: vi.fn() };
  }
}
let context:FakeContext;
beforeEach(()=>{
 context=new FakeContext();vi.stubGlobal('AudioContext',class{constructor(){return context;}});
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)})));
});
afterEach(()=>vi.unstubAllGlobals());
it('marks the existing Japanese voices without relabeling the buff effect or beeps', () => {
  expect(ALERT_SOUNDS.filter(s => s.label.startsWith('(일본어) ')).map(s => s.id).sort())
    .toEqual(['booster-ending', 'hunt-stopped', 'rune', 'yanus', 'yanus-disappearing']);
});
it('keeps the Korean and Japanese voice files distinct for every alert', () => {
  const clips = ALERT_SOUNDS.filter(sound => 'file' in sound);
  expect(new Set(clips.map(clip => clip.file)).size).toBe(clips.length);
  for (const kind of REGION_KEYS) {
    const labels = clips.filter(clip => clip.kind === kind).map(clip => clip.label);
    expect(labels.filter(label => label.startsWith('(한국어) '))).toHaveLength(1);
    expect(labels.some(label => label.startsWith('(일본어) '))).toBe(true);
  }
});
it.each([
  ['booster', 'booster-ending'],
  ['buff', 'hunt-stopped'],
  ['yanus', 'yanus-ko'],
  ['rune', 'rune-ko'],
  ['buff', 'hunt-stopped-ko'],
  ['booster', 'booster-ended-ko'],
] as const)('plays the selected %s voice %s for previews and live alerts', async (kind, id) => {
  const audio = new AlertAudio();
  await audio.test(kind, id);
  expect(fetch).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}audio/${id}.mp3`);
  expect((await audio.play(kind, id)).state).toBe('started');
  expect(context.created).toHaveLength(2);
  expect(fetch).toHaveBeenCalledOnce();
  audio.close();
});
it('previews every beep for all detectors without fetching files or duplicating buffers', async () => {
  const audio = new AlertAudio();
  for (const kind of REGION_KEYS) {
    const choices = ALERT_SOUNDS.filter(s => s.kind === kind && 'beep' in s);
    expect(choices.map(s => s.label)).toEqual(BEEPS.map(b => b.label));
    for (const choice of choices) {
      await audio.test(kind, choice.id);
      const data = context.created.at(-1)!.buffer!.getChannelData(0);
      expect(data.length).toBeLessThan(context.sampleRate);
      expect(data[0]).toBe(0);
      expect(Math.abs(data[data.length - 1])).toBe(0);
      const peak = data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThan(1);
      audio.stop(kind);
    }
  }
  expect(context.createBuffer).toHaveBeenCalledTimes(BEEPS.length);
  expect(fetch).not.toHaveBeenCalled();
  audio.close();
});
it('shares a beep across tests and live playback but keeps volume, cancellation and completion independent', async () => {
  const audio = new AlertAudio();
  audio.setVolume('rune', 0.25);
  audio.setVolume('buff', 0.6);
  await audio.test('buff', 'buff-beep-triple');
  const playback = await audio.play('rune', 'rune-beep-triple');
  if (playback.state !== 'started') throw new Error('Expected rune playback');
  const [buff, rune] = context.created;
  expect(rune.buffer).toBe(buff.buffer);
  expect(context.gains.map(g => g.value)).toEqual([0.6, 0.25]);
  audio.stop('buff');
  expect(buff.stop).toHaveBeenCalledOnce();
  expect(rune.stop).not.toHaveBeenCalled();
  rune.onended?.();
  await expect(playback.finished).resolves.toBe('played');
  audio.close();
});
it('reports normal completion only on ended and cancellation on manual stop', async () => {
  const audio = new AlertAudio();
  await audio.prepare();
  const first = await audio.play('rune');
  const second = await audio.play('buff');
  if (first.state !== 'started' || second.state !== 'started') throw new Error('Expected two started sources');
  context.created[0].onended?.();
  await expect(first.finished).resolves.toBe('played');
  audio.stop('buff');
  await expect(second.finished).resolves.toBe('cancelled');
  expect(context.created[0].stop).not.toHaveBeenCalled();
  expect(context.created[1].stop).toHaveBeenCalledTimes(1);
  audio.close();
});
it('cancels the old rune without cancelling a new request using the same buffer', async () => {
  const audio = new AlertAudio();
  await audio.prepare();
  const controller = new AbortController();
  const old = audio.play('rune', undefined, controller.signal);
  controller.abort();
  const next = await audio.play('rune');
  await expect(old).resolves.toEqual({ state: 'cancelled' });
  expect(next.state).toBe('started');
  expect(context.created).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  audio.close();
});
it('cleans up a source that throws during start and permits the next attempt', async () => {
  const audio = new AlertAudio();
  await audio.prepare();
  const source = context.createBufferSource();
  source.start.mockImplementationOnce(() => { throw new Error('start failed'); });
  vi.spyOn(context, 'createBufferSource').mockReturnValueOnce(source);
  await expect(audio.play('rune')).rejects.toThrow('start failed');
  expect((await audio.play('rune')).state).toBe('started');
  audio.close();
  expect(source.stop).not.toHaveBeenCalled();
});
it('uses the same independent levels for tests and live alerts, even during playback', async () => {
  const audio = new AlertAudio();
  audio.setVolume('rune', 0.2);
  audio.setVolume('buff', 0.8);
  await audio.test('rune');
  await audio.test('buff');
  await audio.play('yanus');
  await audio.play('rune');
  await audio.play('buff');
  expect(context.gains.map(g => g.value)).toEqual([0.2, 0.8, 0.35, 0.2, 0.8]);
  audio.setVolume('rune', 0.55);
  expect(context.gains.map(g => g.value)).toEqual([0.55, 0.8, 0.35, 0.55, 0.8]);
  audio.setVolume('buff', 0);
  expect(context.created.map(source => source.stop.mock.calls.length)).toEqual([0, 1, 0, 0, 1]);
  await audio.test('buff');
  await audio.play('buff');
  expect(context.created).toHaveLength(5);
  audio.close();
});
it('applies changes during loading and never revives playback cancelled by mute', async () => {
  const audio = new AlertAudio();
  await audio.prepare();
  const buff = audio.play('buff');
  const rune = audio.play('rune');
  audio.setVolume('rune', 0);
  audio.setVolume('rune', 0.75);
  audio.setVolume('buff', 0.1);
  await Promise.all([buff, rune]);
  expect(context.gains.map(g => g.value)).toEqual([0.1]);
  await audio.play('rune');
  expect(context.gains.map(g => g.value)).toEqual([0.1, 0.75]);
  audio.close();
});
it('plays the buff cue and cancels only that detector when disabled', async () => {
  const audio = new AlertAudio();
  await audio.test('buff');
  expect(fetch).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}audio/buff.mp3`);
  await audio.play('yanus');
  const pending = audio.play('buff');
  audio.stop('buff');
  await pending;
  expect(context.created).toHaveLength(2);
  expect(context.created[0].stop).toHaveBeenCalledOnce();
  expect(context.created[1].stop).not.toHaveBeenCalled();
  audio.close();
});
it('plays a registered alternative for preview and alerts with separate caching', async () => {
 const sounds = ALERT_SOUNDS as AlertSound[];
 sounds.push({ id: 'yanus-test-alternative', kind: 'yanus', label: 'Alternative', file: 'audio/alternative.mp3' });
 const audio = new AlertAudio();
 try {
  await audio.test('yanus', 'yanus-test-alternative');
  await audio.play('yanus');
  await audio.play('yanus', 'yanus-test-alternative');
  expect(fetch).toHaveBeenNthCalledWith(1, `${import.meta.env.BASE_URL}audio/alternative.mp3`);
  expect(fetch).toHaveBeenNthCalledWith(2, ALERT_FILES.yanus);
  expect(fetch).toHaveBeenCalledTimes(2);
 } finally { audio.close(); sounds.pop(); }
});
it('keeps zero volume silent and stops the MP3 on stop',async()=>{
 const audio=new AlertAudio();await audio.prepare();audio.setVolume('yanus', 0);await audio.play('yanus');expect(context.created).toHaveLength(0);expect(fetch).not.toHaveBeenCalled();
 audio.setVolume('yanus', 0.5);await audio.play('yanus');expect(context.created).toHaveLength(1);expect(context.created[0].start).toHaveBeenCalledOnce();audio.stop();expect(context.created[0].stop).toHaveBeenCalledOnce();audio.close();
});
it('loads the assigned file for each alert and caches decoded audio',async()=>{
 const audio=new AlertAudio();await audio.prepare();await audio.play('yanus');await audio.play('rune');await audio.play('yanus');
 expect(fetch).toHaveBeenNthCalledWith(1,ALERT_FILES.yanus);expect(fetch).toHaveBeenNthCalledWith(2,ALERT_FILES.rune);expect(fetch).toHaveBeenCalledTimes(2);expect(context.decodeAudioData).toHaveBeenCalledTimes(2);audio.close();
});
it('does not replay a test if stopped during audio preparation',async()=>{
 let resume!:()=>void;context.resume=vi.fn(()=>new Promise<void>(r=>{resume=r;}));
 const audio=new AlertAudio();const pending=audio.test('rune');audio.stop();resume();await pending;expect(context.created).toHaveLength(0);audio.close();
});
it('discards decoded MP3 playback after stop',async()=>{
 let decode!:(buffer:AudioBuffer)=>void;context.decodeAudioData=vi.fn(()=>new Promise<AudioBuffer>(r=>{decode=r;}));
 const audio=new AlertAudio();await audio.prepare();const pending=audio.play('yanus');
 await vi.waitFor(()=>expect(context.decodeAudioData).toHaveBeenCalledOnce());audio.stop();decode({}as AudioBuffer);await pending;expect(context.created).toHaveLength(0);audio.close();
});
it('surfaces missing audio and retries instead of caching failures',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce({ok:false}as Response);
 const audio=new AlertAudio();await audio.prepare();await expect(audio.play('rune')).rejects.toThrow('룬 알림 파일');await audio.play('rune');expect(context.created).toHaveLength(1);audio.close();
});
