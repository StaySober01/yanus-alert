import { ALERT_SOUNDS, SOUND_NAMES, type AlertKind } from '../audio/sounds';
import { IDLE_BUFF, type BuffStatus } from '../analysis/BuffSession';
import { MAX_BUFF_ALERT_DELAY_SECONDS, MAX_BUFF_NUMBER, validBuffAlertDelaySeconds, validBuffMinNumber } from '../domain/alertTiming';
import { IDLE_RUNE, type RuneStatus } from '../analysis/RuneSession';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScreenCapture } from '../capture/ScreenCapture';
import { AlertAudio } from '../audio/AlertAudio';
import { loadSettings, saveSettings } from '../settings/storage';
import { REGION_KEYS, sameRegion, validRegion, type Region, type RegionKey } from '../domain/regions';
import { Preview } from './Preview';
import { regionNames } from './PreviewViewport';
import { IDLE_YANUS, type YanusStatus } from '../analysis/YanusSession';
const labels = { yanus: '솔 야누스 : 새벽', rune: '미니맵 룬', buff: '버프 종료' };
export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [sourceSize, setSourceSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState<RegionKey>('yanus');
  const [rune, setRune] = useState<RuneStatus>(IDLE_RUNE);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(true);
  const [yanus, setYanus] = useState<YanusStatus>(IDLE_YANUS);
  const [buff, setBuff] = useState<BuffStatus>(IDLE_BUFF);
  const displayRegions = useMemo(() => ({ ...settings.regions, yanus: yanus.region }), [yanus.region, settings.regions]);
  const capture = useRef(new ScreenCapture());
  const audio = useRef(new AlertAudio());
  useEffect(() => {
    for (const kind of REGION_KEYS) audio.current.setVolume(kind, settings.volumes[kind]);
  }, [settings.volumes]);
  const soundSelection = useRef(settings.sounds); soundSelection.current = settings.sounds;
  const alive = useRef(true);
  const report = useCallback((text: string) => setMessage(text), []);
  const runeAlert = useCallback((signal: AbortSignal) =>
    audio.current.play('rune', soundSelection.current.rune, signal), []);
  const alert = useCallback((kind: AlertKind) => {
    void audio.current.play(kind, soundSelection.current[kind])
      .catch(error => setMessage(error instanceof Error ? error.message : `${SOUND_NAMES[kind]} 알림음 재생 실패`));
  }, []);
  useEffect(() => { setSaved(saveSettings(settings)); }, [settings]);
  useEffect(() => { alive.current = true; const c = capture.current; const a = audio.current; return () => { alive.current = false; c.stop(); a.close(); }; }, []);
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);
  async function start() {
    setMessage(''); setPending(true);
    void audio.current.prepare().catch(() => setMessage('알림음 테스트로 오디오를 활성화해 주세요.'));
    try {
      const next = await capture.current.start(() => { audio.current.stop(); setStream(null); setMessage('화면 공유가 종료되었습니다. 프레임 처리를 중단했습니다.'); });
      if (next && alive.current) { setImageUrl(null); setStream(next); }
    } catch (error) {
      if (alive.current) setMessage(error instanceof DOMException && error.name === 'NotAllowedError' ? '화면 선택을 취소했거나 공유 권한이 허용되지 않았습니다.' : error instanceof Error ? error.message : '화면 공유를 시작하지 못했습니다.');
    } finally { if (alive.current) setPending(false); }
  }
  function stop() { capture.current.stop(); audio.current.stop(); setStream(null); }
  function select(region: Region | null) {
    if (active === 'rune' && rune.state !== 'cooldown' && sameRegion(settings.regions.rune, region, sourceSize)) return;
    audio.current.stop(active);
    setSettings(s => ({ ...s, regions: { ...s.regions, [active]: region } }));
    setMessage('');
  }
  const buffCondition = settings.buffMinNumber === 0 ? '어떤 숫자든' : `${settings.buffMinNumber} 이상을`;
  const detectorText = {
    yanus: `남은 시간 ${yanus.tracking ? yanus.tracking.seconds ?? '—' : yanus.reading?.seconds ?? '—'}초${imageUrl ? ' · 이미지 판독' : ''}`,
    rune: runeText(rune),
    buff: settings.regions.buff ? buffText(buff, settings.buffMinNumber) : '버프 영역을 지정하세요.',
  };
  return <div className="app">
    <header><a className="brand" href="./"><span className="logo">M</span><span>Maple Alert<small>LOCAL HUNTING COMPANION</small></span></a><span className="privacy"><i /> 브라우저 내부 처리</span></header>
    <main>
      <div className="intro"><div><span className="eyebrow">WORKSPACE / 03</span><h1>사냥에 집중하는 시간</h1><p>솔 야누스의 남은 시간, 미니맵 룬, 선택한 버프의 종료를 알려줍니다.</p></div><span className="phase">3단계 · 시간 판독 및 알림 실험</span></div>
      <div className="notice">
        야누스는 남은 시간이 {settings.yanusAlertSeconds}초 이하일 때, 룬은 3회 연속 감지할 때 알립니다.{' '}
        <strong>버프는 {buffCondition} 한 번 읽고 숫자가 사라지면 {settings.buffAlertDelaySeconds === 0 ? '즉시' : `${settings.buffAlertDelaySeconds}초 후에`} 한 번 알립니다.</strong> 이미지 테스트는 무음입니다.
      </div>
      {message && <div className="message" role="status">{message}<button onClick={() => setMessage('')} aria-label="메시지 닫기">×</button></div>}
      <div className="layout"><section className="panel main-panel">
        <div className="panel-title"><div><h2>01 <span>화면 연결</span></h2><p>{stream ? '공유 중 · 켜진 항목을 감지합니다.' : imageUrl ? '로컬 이미지 테스트 · 자동 알림 없이 판독합니다.' : '게임 창 또는 모니터를 직접 선택합니다.'}</p></div><span className={`status ${stream ? 'live' : ''}`}>{stream ? '● 공유 중' : imageUrl ? '이미지 모드' : '대기 중'}</span></div>
        <div className="toolbar"><button className="primary" disabled={pending || !!stream} onClick={start}>{pending ? '화면 선택 중…' : '화면 공유 시작'}</button><button disabled={!stream && !pending} onClick={stop}>중지</button><label className={`file-button ${pending ? 'disabled' : ''}`}>이미지로 테스트<input type="file" accept="image/png,image/jpeg,image/webp" disabled={pending} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) { setMessage('20MB 이하의 PNG, JPEG, WebP 이미지를 선택해 주세요.'); return; }
          stop(); setMessage(''); setImageUrl(URL.createObjectURL(file));
        }} /></label>{imageUrl && <button onClick={() => setImageUrl(null)}>이미지 닫기</button>}</div>
        <Preview stream={stream} imageUrl={imageUrl} size={sourceSize} onSizeChange={setSourceSize} regions={displayRegions} active={active}
          onSelect={select} onError={report} enabled={settings.enabled} yanusAlertSeconds={settings.yanusAlertSeconds}
          buffMinNumber={settings.buffMinNumber} buffAlertDelaySeconds={settings.buffAlertDelaySeconds}
          onDetection={setYanus} onRuneDetection={setRune} onBuffDetection={setBuff} onAlert={alert} onRuneAlert={runeAlert} />
        <div className="tip">솔 야누스는 화면 우상단 ¼에서 자동 탐색합니다. 미니맵과 버프는 위치가 바뀌면 영역을 다시 지정해 주세요.</div>
      </section><aside>
        <section className="panel"><div className="panel-title"><h2>02 <span>관심 영역</span></h2><span className={saved ? 'save' : 'unsaved'}>{saved ? '자동 저장됨' : '저장 실패'}</span></div>
          {!saved && <p role="alert">브라우저 저장 공간을 사용할 수 없습니다. 새로고침하면 설정이 사라질 수 있습니다.</p>}
          <p className="muted">미니맵과 버프는 미리보기에서 드래그로 지정합니다.</p>
          <div className="tabs">{REGION_KEYS.map(key => <button aria-pressed={active === key} className={active === key ? `selected ${key}` : ''} onClick={() => setActive(key)} key={key}>{regionNames[key]}</button>)}</div>
          {active === 'yanus' ? <div className="auto-info"><div className="region-info"><img src={`${import.meta.env.BASE_URL}templates/sol-yanus.png`} alt="솔 야누스 기준 아이콘" /><strong>우상단 ¼ 자동 탐색</strong></div><p role="status">{settings.enabled.yanus ? yanusText(yanus) : '솔 야누스 탐색이 꺼져 있습니다.'}</p><p className="muted">아이콘을 찾은 뒤 노란 숫자를 브라우저 내부 OCR로 판독합니다. 첫 실행에는 모델 준비 시간이 필요합니다.</p>{yanus.reading && <p>프레임 판독: {yanus.reading.seconds}초{yanus.reading.separatorInferred ? ' · 분·초 구분자 추정' : ''}<br /><small className="muted">OCR 원문: {yanus.reading.raw} · 점수 {yanus.reading.confidence}</small></p>}{yanus.score !== undefined && <p className="match-score">아이콘 매칭 {yanus.score.toFixed(3)} · 탐색 {Math.round(yanus.durationMs ?? 0)}ms</p>}<small className="muted">제공 샘플 기반 실험 기능입니다. 점수는 정확도를 보장하지 않습니다.</small></div> : <>
          <div className="region-info"><span className={`dot ${active}`} /><strong>{labels[active]}</strong><span>{settings.regions[active] ? '지정 완료' : '미지정'}</span></div>
          {active === 'buff' ? <>
            <p className="muted">버프 아이콘 하나를 선택하세요. 노란 숫자가 가운데 오도록 하고, 숫자 양옆에 여백을 남겨 주세요.</p>
            <p className="buff-info" role="status">{settings.enabled.buff ? detectorText.buff : '버프 감지가 꺼져 있습니다.'}</p>
            <small className="muted">{buffCondition} 한 번 읽으면 알림을 준비합니다. {settings.buffAlertDelaySeconds === 0
              ? '숫자가 사라지면 바로 알립니다.'
              : `숫자가 사라진 뒤 ${settings.buffAlertDelaySeconds}초 안에 다시 보이면 알림을 보류합니다.`}</small>
          </> : <p className="muted">{rune.state === 'cooldown'
            ? '다시 드래그하거나 좌표 적용을 누르면 대기를 끝내고 바로 탐색합니다.'
            : '룬 아이콘이 나타날 수 있는 미니맵 영역을 선택하세요.'}</p>}
          <RegionFields key={active + JSON.stringify(settings.regions[active])} region={settings.regions[active]} onSave={select} />
          <button className="subtle" disabled={!settings.regions[active]} onClick={() => select(null)}>이 영역 초기화</button></>}
        </section>
        <section className="panel"><h2>03 <span>감지 및 알림</span></h2>
          {REGION_KEYS.map(key => <div className="detector" key={key}>
            <div>
              <strong>{labels[key]}</strong>
              <p>{settings.enabled[key] ? detectorText[key] : '사용 안 함'}</p>
              {key === 'yanus' && yanus.tracking && <small className="muted">주기 {yanus.tracking.cycle} · {yanus.tracking.alerted ? '이번 주기 알림 처리됨' : '알림 대기'}</small>}
            </div>
            <input type="checkbox" role="switch" aria-label={`${labels[key]} 감지 사용 설정`} checked={settings.enabled[key]} onChange={e => {
              const enabled = e.target.checked;
              if (!enabled) audio.current.stop(key);
              setSettings(s => ({ ...s, enabled: { ...s.enabled, [key]: enabled } }));
            }} />
          </div>)}
          <label className="volume">야누스 알림 시점 <span>남은 {settings.yanusAlertSeconds}초</span><input aria-label="야누스 알림 시점 (초)" type="range" min="1" max="120" step="1" value={settings.yanusAlertSeconds} onChange={e => setSettings(s => ({ ...s, yanusAlertSeconds: Number(e.target.value) }))} /></label>
          <small className="muted">1~120초 · 변경 즉시 적용됩니다. 이미 알린 주기에는 다시 울리지 않습니다.</small>
          <BuffSettingField kind="minimum" current={settings.buffMinNumber}
            onApply={minimum => setSettings(s => ({ ...s, buffMinNumber: minimum }))} />
          <BuffSettingField kind="delay" current={settings.buffAlertDelaySeconds}
            onApply={seconds => setSettings(s => ({ ...s, buffAlertDelaySeconds: seconds }))} />
          {REGION_KEYS.map(kind => <div key={kind} className="sound-choice">
            <label>{SOUND_NAMES[kind]} 알림음
              <select aria-label={`${SOUND_NAMES[kind]} 알림음 선택`} value={settings.sounds[kind]} onChange={e => {
                const id = e.target.value;
                audio.current.stop(kind);
                setSettings(s => ({ ...s, sounds: { ...s.sounds, [kind]: id } }));
              }}>{ALERT_SOUNDS.filter(sound => sound.kind === kind).map(sound => <option key={sound.id} value={sound.id}>{sound.label}</option>)}</select>
            </label>
            <label className="volume">{SOUND_NAMES[kind]} 알림 음량
              <span>{settings.volumes[kind] === 0 ? '0% · 음소거' : `${Math.round(settings.volumes[kind] * 100)}%`}</span>
              <input type="range" aria-label={`${SOUND_NAMES[kind]} 알림 음량`} min="0" max="100" step="5"
                value={Math.round(settings.volumes[kind] * 100)} onChange={e => {
                  const volume = e.currentTarget.valueAsNumber / 100;
                  setSettings(s => ({ ...s, volumes: { ...s.volumes, [kind]: volume } }));
                }} />
            </label>
            <button className="sound" disabled={settings.volumes[kind] === 0} onClick={() => {
              audio.current.stop(kind);
              void audio.current.test(kind, settings.sounds[kind])
                .catch(error => setMessage(error instanceof Error ? error.message : '오디오를 재생하지 못했습니다. 브라우저 음소거 설정을 확인해 주세요.'));
            }}>♫ {SOUND_NAMES[kind]} 알림음 테스트</button>
          </div>)}
          <small className="muted">룬 알림음이 끝나면 5분 뒤에 다시 탐색합니다. 미니맵을 다시 지정하면 즉시 탐색합니다. 버프는 {buffCondition} 다시 읽으면 준비합니다.</small>
        </section>
      </aside></div>
      <footer><span>MAPLE ALERT <b> / </b> 로컬 전용 · v0.1.0</span><span>화면 전송 없음 · 게임 입력 제어 없음</span></footer>
    </main>
  </div>;
}
function BuffSettingField({ kind, current, onApply }: {
  kind: 'minimum' | 'delay';
  current: number;
  onApply: (value: number) => void;
}) {
  const minimum = kind === 'minimum';
  const id = `buff-${kind}`;
  const [draft, setDraft] = useState(String(current));
  const value = draft === '' ? NaN : Number(draft);
  const valid = minimum ? validBuffMinNumber(value) : validBuffAlertDelaySeconds(value);
  const label = minimum ? '버프 알림 기준 숫자' : '버프 알림 대기 시간';
  return <form className="buff-setting" aria-label={label} onSubmit={e => {
    e.preventDefault();
    if (valid) onApply(value);
  }}>
    <label htmlFor={id}>{label}</label>
    <span>{minimum
      ? current === 0 ? '모든 숫자' : `${current} 이상`
      : current === 0 ? '즉시 알림' : `숫자 사라진 후 ${current}초`}</span>
    <div>
      <input id={id} type="number" inputMode={minimum ? 'numeric' : 'decimal'} min="0"
        max={minimum ? MAX_BUFF_NUMBER : MAX_BUFF_ALERT_DELAY_SECONDS} step={minimum ? 1 : 0.1}
        required value={draft} onChange={e => setDraft(e.target.value)} aria-describedby={`${id}-help`} />
      <span>{minimum ? '이상' : '초'}</span>
      <button type="submit" disabled={!valid || value === current}>적용</button>
    </div>
    <small className="muted" id={`${id}-help`}>{minimum
      ? `0~${MAX_BUFF_NUMBER} 사이의 정수를 입력하세요. 0으로 설정하면 어떤 숫자든 한 번 읽는 즉시 알림을 준비합니다.`
      : `0~${MAX_BUFF_ALERT_DELAY_SECONDS}초 · 0.1초 단위로 입력하세요. 0초는 즉시 알립니다.`}</small>
  </form>;
}
function buffText({ state, error, reading, tracking }: BuffStatus, minimum: number): string {
  if (state === 'error') return error ?? '버프 판독 오류';
  if (state === 'idle') return '화면 입력 대기';
  if (state === 'reading') return '버프 숫자 판독 중…';
  if (state === 'clipped') return '숫자가 잘릴 수 있어요. 영역을 조금 넓혀 주세요.';
  if (tracking?.phase === 'missing') return `숫자 사라짐 · ${(Math.ceil(tracking.remainingMs / 100) / 10).toFixed(1)}초 후 알림`;
  const value = reading
    ? `판독 ${reading.seconds}${reading.separatorInferred ? '초 (분·초 추정)' : reading.raw.includes(':') ? '초' : ''}`
    : state === 'visible' ? '숫자 판독 불확실' : '숫자 없음';
  if (!tracking) return `${value} · 이미지 판독`;
  if (tracking.phase === 'armed') return `${value} · 알림 준비됨`;
  const waiting = minimum === 0 ? '숫자 감지 대기' : `${minimum} 이상 대기`;
  if (tracking.phase === 'alerted' && state === 'absent') return `알림 완료 · 다시 ${waiting}`;
  return `${value} · ${waiting}`;
}
function runeText(status: RuneStatus) {
  if (status.state === 'cooldown') {
    const seconds = status.remainingSeconds;
    return `알림음 재생 완료 · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} 후 탐색 재개`;
  }
  const { state, playback, error } = status;
  if (state === 'error') return error ?? '룬 분석 오류';
  if (state === 'idle') return '미니맵 지정 및 화면 입력 대기';
  if (state === 'absent') return '룬 미검출';
  if (state === 'confirming') return '룬 상태 연속 확인 중';
  if (state === 'occluded') return '캐릭터가 룬 위치를 가리는 중';
  if (!playback) return '룬 발견';
  const label = {
    loading: '알림음 준비 중', playing: '알림음 재생 중',
    muted: '음소거로 알림 생략', cancelled: '알림음 재생 취소',
    retrying: '알림음 재생 실패 · 재시도 대기', failed: '알림음 재생 실패',
  }[playback];
  return `룬 발견 · ${label}${playback === 'failed' && error ? ' · ' + error : ''}`;
}
function yanusText(status: YanusStatus): string {
  if (status.tracking?.estimated && status.tracking.seconds !== null) return status.tracking.seconds > 0 ? '마지막 확인 시간 기준 카운트다운 · 재탐색 중' : '추정 시간 만료 · 재탐색 중';
  if (status.tracking) return ({ confirming: '연속 판독 확인 중', active: '남은 시간 추적 중', renewing: '버프 갱신 확인 중', uncertain: '판독 불확실 · 알림 보류', absent: '아이콘 미검출 지속 · 소멸 추정' })[status.tracking.phase];
  switch (status.state) {
    case 'idle': return '화면 공유 또는 테스트 이미지를 기다리는 중';
    case 'searching': return '공유 화면 우상단 ¼에서 솔 야누스를 찾는 중…';
    case 'found': return status.reading ? '솔 야누스 시간 판독 완료' : '아이콘 발견 · 시간 판독 불확실';
    case 'not-found': return '시간 표시가 있는 아이콘을 찾지 못했습니다.';
    case 'ambiguous': return '유사한 후보가 여러 개여서 위치를 확정하지 않았습니다.';
    case 'error': return status.error ?? '탐색 중 오류가 발생했습니다.';
  }
}
function RegionFields({ region, onSave }: { region: Region | null; onSave: (r: Region) => void }) {
  const [values, setValues] = useState(() => ({ x: (region?.x ?? 0) * 100, y: (region?.y ?? 0) * 100, width: (region?.width ?? 0) * 100, height: (region?.height ?? 0) * 100 }));
  const r = { x: values.x / 100, y: values.y / 100, width: values.width / 100, height: values.height / 100 };
  return <form onSubmit={e => { e.preventDefault(); if (validRegion(r)) onSave(r); }}><div className="coordinates">{(['x', 'y', 'width', 'height'] as const).map((key, i) => <label key={key}>{['X (%)', 'Y (%)', '너비 (%)', '높이 (%)'][i]}<input type="number" min="0" max="100" step="any" required value={Number.isFinite(values[key]) ? Number(values[key].toFixed(4)) : ''} onChange={e => setValues(s => ({ ...s, [key]: e.target.valueAsNumber }))} /></label>)}</div><button className="subtle" disabled={!validRegion(r)}>좌표 적용</button></form>;
}
