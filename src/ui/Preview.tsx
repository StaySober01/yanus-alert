import { watchCrops } from './watchCrops';
import { RuneSession, IDLE_RUNE, type RuneStatus } from '../analysis/RuneSession';
import { BuffSession, IDLE_BUFF, type BuffStatus } from '../analysis/BuffSession';
import { BoosterSession, IDLE_BOOSTER, type BoosterStatus } from '../analysis/BoosterSession';
import { HuntSession, IDLE_HUNT, type HuntStatus } from '../analysis/HuntSession';
import type { HuntMode } from '../domain/HuntTracker';
import { useEffect, useRef } from 'react';
import { pixelRegion, REGION_KEYS, type FrameSize, type Region, type RegionKey } from '../domain/regions';
import type { Playback } from '../audio/AlertAudio';
import { CanvasFrameSource } from '../capture/CanvasFrameSource';
import { IDLE_YANUS, YanusSession, type YanusStatus } from '../analysis/YanusSession';
import { PreviewViewport, type RegionSelection } from './PreviewViewport';
import { regionLabel } from './alertCategories';
import { captureExperience, type RecordProgress } from '../analysis/experienceCapture';
import { HudSampler } from '../analysis/HudSampler';
interface Props extends RegionSelection {
  recordExperience?: RecordProgress;
  stream: MediaStream | null;
  imageUrl: string | null;
  size: FrameSize;
  onSizeChange: (size: FrameSize) => void;
  regions: Record<RegionKey, Region | null>;
  onError: (message: string) => void;
  enabled: Record<RegionKey, boolean>;
  yanusAlertSeconds: number;
  huntMode: HuntMode;
  huntDelaySeconds: number;
  buffMinNumber: number;
  buffAlertDelaySeconds: number;
  onDetection: (status: YanusStatus) => void;
  onRuneDetection: (status: RuneStatus) => void;
  onBuffDetection: (status: BuffStatus) => void;
  onHuntDetection: (status: HuntStatus) => void;
  onBoosterDetection: (status: BoosterStatus) => void;
  onAlert: (kind: 'yanus' | 'buff' | 'booster') => void;
  onRuneAlert: (signal: AbortSignal) => Promise<Playback>;
}
export function Preview({
  stream, imageUrl, size, onSizeChange, regions, dragTarget, onSelect, onCancel, onError, enabled, yanusAlertSeconds,
  huntMode, huntDelaySeconds, buffMinNumber, buffAlertDelaySeconds, recordExperience,
  onDetection, onAlert, onRuneAlert, onRuneDetection, onBuffDetection, onHuntDetection, onBoosterDetection,
}: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const crops = useRef<Partial<Record<RegionKey, HTMLCanvasElement | null>>>({});
  const ready = size.width > 0 && size.height > 0;
  const experience = useRef<HudSampler | null>(null);
  useEffect(() => {
    if (!stream || !video.current || !ready) return;
    experience.current = new HudSampler(new CanvasFrameSource(video.current));
    return () => { experience.current = null; };
  }, [stream, ready, size.width, size.height]);
  useEffect(() => {
    if (!recordExperience || !experience.current) return;
    return captureExperience(experience.current, size, recordExperience);
  }, [recordExperience, stream, ready, size.width, size.height]);
  const yanusSession = useRef<YanusSession | null>(null);
  const alertSeconds = useRef(yanusAlertSeconds);
  alertSeconds.current = yanusAlertSeconds;
  useEffect(() => { yanusSession.current?.setAlertSeconds(yanusAlertSeconds); }, [yanusAlertSeconds]);
  const buffSession = useRef<BuffSession | null>(null);
  const huntSession = useRef<HuntSession | null>(null);
  const huntDelay = useRef(huntDelaySeconds);
  useEffect(() => {
    huntDelay.current = huntDelaySeconds;
    if (huntSession.current) huntSession.current.delaySeconds = huntDelaySeconds;
  }, [huntDelaySeconds]);
  const buffSettings = useRef({ buffMinNumber, buffAlertDelaySeconds });
  useEffect(() => {
    buffSettings.current = { buffMinNumber, buffAlertDelaySeconds };
    buffSession.current?.setMinNumber(buffMinNumber);
    buffSession.current?.setAlertDelaySeconds(buffAlertDelaySeconds);
  }, [buffMinNumber, buffAlertDelaySeconds]);
  useEffect(() => {
    const source = stream ? video.current : imageUrl ? image.current : null;
    if (!enabled.rune || !regions.rune || !source || !ready) { onRuneDetection(IDLE_RUNE); return; }
    const session = new RuneSession(new CanvasFrameSource(source), regions.rune, !!stream, onRuneDetection, onRuneAlert);
    session.start();
    return () => session.stop();
  }, [stream, imageUrl, ready, enabled.rune, regions.rune, onRuneDetection, onRuneAlert]);
  useEffect(() => {
    const source = stream ? video.current : imageUrl ? image.current : null;
    if (!enabled.booster || !source || !ready) { onBoosterDetection(IDLE_BOOSTER); return; }
    const session = new BoosterSession(new CanvasFrameSource(source), size, !!stream,
      onBoosterDetection, () => onAlert('booster'));
    session.start();
    return () => session.stop();
  }, [stream, imageUrl, ready, size.width, size.height, enabled.booster, onBoosterDetection, onAlert]);
  useEffect(() => {
    const source = stream ? video.current : imageUrl ? image.current : null;
    if (huntMode !== 'cooldown' || !enabled.buff || !regions.buff || !source || !ready) { onBuffDetection(IDLE_BUFF); return; }
    const session = new BuffSession(new CanvasFrameSource(source), regions.buff, !!stream, onBuffDetection, () => onAlert('buff'));
    buffSession.current = session;
    session.setMinNumber(buffSettings.current.buffMinNumber);
    session.setAlertDelaySeconds(buffSettings.current.buffAlertDelaySeconds);
    session.start();
    return () => { session.stop(); buffSession.current = null; };
  }, [stream, imageUrl, ready, enabled.buff, regions.buff, huntMode, onBuffDetection, onAlert]);
  useEffect(() => {
    const source = stream ? video.current : imageUrl ? image.current : null;
    if (huntMode === 'cooldown' || !enabled.buff || !source || !ready) {
      onHuntDetection(IDLE_HUNT);
      return;
    }
    const sampler = huntMode === 'experience' && experience.current ? experience.current : new CanvasFrameSource(source);
    const session = new HuntSession(sampler, size, huntMode, !!stream,
      huntDelay.current, onHuntDetection, () => onAlert('buff'));
    huntSession.current = session;
    session.start();
    return () => { session.stop(); huntSession.current = null; };
  }, [stream, imageUrl, ready, size.width, size.height, enabled.buff, huntMode, onHuntDetection, onAlert]);
  useEffect(() => {
    onSizeChange({ width: 0, height: 0 });
    const v = video.current;
    if (!v) return;
    v.srcObject = stream;
    if (stream) void v.play().catch(() => onError('미리보기를 재생하지 못했습니다. 공유를 다시 시작해 주세요.'));
    return () => { v.pause(); v.srcObject = null; };
  }, [stream, imageUrl, onError, onSizeChange]);
  useEffect(() => {
    const source = stream ? video.current : imageUrl ? image.current : null;
    if (!enabled.yanus || !source || !ready) { onDetection(IDLE_YANUS); return; }
    const session = new YanusSession(new CanvasFrameSource(source), !!stream, onDetection, () => onAlert('yanus'));
    yanusSession.current = session; session.setAlertSeconds(alertSeconds.current);
    session.start();
    return () => { session.stop(); yanusSession.current = null; };
  // A live resize must not reset the once-per-cycle alert latch.
  }, [stream, imageUrl, ready, enabled.yanus, onDetection, onAlert]);
  useEffect(() => {
    const source = stream ? video.current : image.current;
    if (!source || !size.width || !size.height || (source instanceof HTMLImageElement && !source.naturalWidth)) return;
    const previews = new Map<HTMLCanvasElement, Region>();
    for (const key of REGION_KEYS) {
      const canvas = crops.current[key], region = regions[key];
      if (canvas && region) previews.set(canvas, pixelRegion(region, size.width, size.height));
    }
    if (!previews.size) return;
    const draw = (canvas: HTMLCanvasElement) => {
      if (source instanceof HTMLVideoElement && source.readyState < 2) return;
      const { x, y, width, height } = previews.get(canvas)!;
      const scale = Math.min(1, 320 / width, 180 / height);
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.getContext('2d')?.drawImage(source, x, y, width, height, 0, 0, w, h);
    };
    if (stream) return watchCrops([...previews.keys()], draw);
    for (const canvas of previews.keys()) draw(canvas);
  }, [stream, imageUrl, regions, size]);
  return <>
    <PreviewViewport key={imageUrl ?? (stream ? 'live' : 'idle')} size={size} huntMode={huntMode}
      regions={regions} dragTarget={dragTarget} onSelect={onSelect} onCancel={onCancel} onError={onError}>
      {stream ? <video ref={video} muted playsInline onResize={event => {
        const v = event.currentTarget;
        onSizeChange({ width: v.videoWidth, height: v.videoHeight });
      }} /> : imageUrl ? <img ref={image} src={imageUrl} alt="로컬 테스트 이미지"
        onLoad={event => onSizeChange({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => onError('이미지를 읽을 수 없습니다. PNG 또는 JPEG 파일을 선택해 주세요.')} /> : null}
    </PreviewViewport>
    {ready && REGION_KEYS.some(key => regions[key]) && <div className="crop-row">
      {REGION_KEYS.map(key => {
        const { name, automatic } = regionLabel(key, huntMode);
        return regions[key] && <div key={key}>
          <strong>{name} · {automatic ? '자동 탐색 영역' : '선택 영역'}</strong>
          <canvas ref={canvas => { crops.current[key] = canvas; }} className={`crop ${key}`} width="1" height="1" />
        </div>;
      })}
    </div>}
  </>;
}
