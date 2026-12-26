import { RuneSession, IDLE_RUNE, type RuneStatus } from '../analysis/RuneSession';
import { BuffSession, IDLE_BUFF, type BuffStatus } from '../analysis/BuffSession';
import { useEffect, useRef } from 'react';
import type { FrameSize, Region, RegionKey } from '../domain/regions';
import type { Playback } from '../audio/AlertAudio';
import { CanvasFrameSource } from '../capture/CanvasFrameSource';
import { IDLE_YANUS, YanusSession, type YanusStatus } from '../analysis/YanusSession';
import { PreviewViewport, regionNames } from './PreviewViewport';
interface Props {
  stream: MediaStream | null;
  imageUrl: string | null;
  size: FrameSize;
  onSizeChange: (size: FrameSize) => void;
  regions: Record<RegionKey, Region | null>;
  active: RegionKey;
  onSelect: (region: Region) => void;
  onError: (message: string) => void;
  enabled: Record<RegionKey, boolean>;
  yanusAlertSeconds: number;
  buffMinNumber: number;
  buffAlertDelaySeconds: number;
  onDetection: (status: YanusStatus) => void;
  onRuneDetection: (status: RuneStatus) => void;
  onBuffDetection: (status: BuffStatus) => void;
  onAlert: (kind: 'yanus' | 'buff') => void;
  onRuneAlert: (signal: AbortSignal) => Promise<Playback>;
}
export function Preview({
  stream, imageUrl, size, onSizeChange, regions, active, onSelect, onError, enabled, yanusAlertSeconds,
  buffMinNumber, buffAlertDelaySeconds, onDetection, onAlert, onRuneAlert, onRuneDetection, onBuffDetection,
}: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const crop = useRef<HTMLCanvasElement>(null);
  const ready = size.width > 0;
  const yanusSession = useRef<YanusSession | null>(null);
  const alertSeconds = useRef(yanusAlertSeconds);
  alertSeconds.current = yanusAlertSeconds;
  useEffect(() => { yanusSession.current?.setAlertSeconds(yanusAlertSeconds); }, [yanusAlertSeconds]);
  const buffSession = useRef<BuffSession | null>(null);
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
    if (!enabled.buff || !regions.buff || !source || !ready) { onBuffDetection(IDLE_BUFF); return; }
    const session = new BuffSession(new CanvasFrameSource(source), regions.buff, !!stream, onBuffDetection, () => onAlert('buff'));
    buffSession.current = session;
    session.setMinNumber(buffSettings.current.buffMinNumber);
    session.setAlertDelaySeconds(buffSettings.current.buffAlertDelaySeconds);
    session.start();
    return () => { session.stop(); buffSession.current = null; };
  }, [stream, imageUrl, ready, enabled.buff, regions.buff, onBuffDetection, onAlert]);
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
    const canvas = crop.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!source || !size.width || !regions[active]) return;
    const frames = new CanvasFrameSource(source);
    const draw = () => {
      const frame = frames.read(regions[active]!);
      if (!frame) return;
      canvas.width = frame.image.width; canvas.height = frame.image.height;
      context.putImageData(frame.image, 0, 0);
    };
    draw();
    if (stream) { const timer = window.setInterval(draw, 250); return () => clearInterval(timer); }
  }, [stream, imageUrl, regions, active, size]);
  return <>
    <PreviewViewport key={imageUrl ?? (stream ? 'live' : 'idle')} size={size}
      regions={regions} active={active} onSelect={onSelect} onError={onError}>
      {stream ? <video ref={video} muted playsInline onResize={event => {
        const v = event.currentTarget;
        onSizeChange({ width: v.videoWidth, height: v.videoHeight });
      }} /> : imageUrl ? <img ref={image} src={imageUrl} alt="로컬 테스트 이미지"
        onLoad={event => onSizeChange({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => onError('이미지를 읽을 수 없습니다. PNG 또는 JPEG 파일을 선택해 주세요.')} /> : null}
    </PreviewViewport>
    <div className="crop-row"><div><strong>{active === 'yanus' ? '자동 탐색 영역 확인' : '선택 영역 확인'}</strong><p>{regionNames[active]} · {regions[active] ? size.width ? '원본 프레임에서 추출한 영역' : '저장된 영역 · 화면 입력 대기' : active === 'yanus' ? '현재 확정된 탐색 위치가 없습니다.' : '아직 영역을 지정하지 않았습니다.'}</p></div><canvas ref={crop} className={regions[active] && size.width ? `crop ${active}` : 'crop hidden'} width="1" height="1" /></div>
  </>;
}
