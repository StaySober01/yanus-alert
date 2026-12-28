import { ALERT_SOUNDS, SOUND_NAMES, type AlertKind } from '../audio/sounds';
import { IDLE_BUFF, type BuffStatus } from '../analysis/BuffSession';
import { IDLE_BOOSTER, type BoosterStatus } from '../analysis/BoosterSession';
import { IDLE_HUNT, type HuntStatus } from '../analysis/HuntSession';
import { HUNT_MODES, type HuntMode, type ProgressMode } from '../domain/HuntTracker';
import { MAX_BUFF_ALERT_DELAY_SECONDS, MAX_BUFF_NUMBER, validBuffAlertDelaySeconds, validBuffMinNumber } from '../domain/alertTiming';
import { IDLE_RUNE, type RuneStatus } from '../analysis/RuneSession';
import { memo, useSyncExternalStore, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScreenCapture } from '../capture/ScreenCapture';
import { AlertAudio } from '../audio/AlertAudio';
import { loadSettings, saveSettings } from '../settings/storage';
import { REGION_KEYS, sameRegion, validRegion, type ManualRegionKey, type Region } from '../domain/regions';
import { Preview } from './Preview';
import { alertCategories, huntModes, regionNames } from './alertCategories';
import solYanusIcon from './sol-yanus.png';
import { UsageGuide } from './UsageGuide';
import { useAccount, type Account } from '../account/useAccount';
import { AccountMenu } from './AccountMenu';
import { IDLE_YANUS, type YanusStatus } from '../analysis/YanusSession';
const labels = { yanus: '솔 야누스 : 새벽', rune: '미니맵 룬', buff: '사냥 멈춤 알림', booster: '부스터 종료 알림' };
export default function App() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const account = useAccount(stream);
  return <div className="app">
    <header>
      <h1><a className="brand" href="./"><img className="logo" src={solYanusIcon} alt="" />Yanus Alert</a></h1>
      <nav aria-label="사이트 메뉴">
        <UsageGuide />
        <AccountMenu account={account} />
      </nav>
    </header>
    <Dashboard stream={stream} setStream={setStream} recordExperience={account.record} />
  </div>;
}

// An observation can change the tracker without changing its displayed text.
// Each label subscribes separately so a countdown never rerenders the capture.
function detector<T>(initial: T) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    publish(value: T) {
      current = value;
      listeners.forEach(notify => notify());
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

function StatusText<T>({ source, format }: {
  source: ReturnType<typeof detector<T>>;
  format: (status: T) => string | undefined;
}) {
  const text = useSyncExternalStore(source.subscribe, () => format(source.get()));
  return <p>{text}</p>;
}

const Dashboard = memo(function Dashboard({ stream, setStream, recordExperience }: {
  stream: MediaStream | null;
  setStream: (stream: MediaStream | null) => void;
  recordExperience: Account['record'];
}) {
  const [settings, setSettings] = useState(loadSettings);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [sourceSize, setSourceSize] = useState({ width: 0, height: 0 });
  const [dragTarget, setDragTarget] = useState<ManualRegionKey | null>(null);
  useEffect(() => setDragTarget(null), [stream, imageUrl]);
  const [rune] = useState(() => detector(IDLE_RUNE));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(true);
  const [yanus] = useState(() => detector(IDLE_YANUS));
  const [buff] = useState(() => detector(IDLE_BUFF));
  const [hunt] = useState(() => detector(IDLE_HUNT));
  const [booster] = useState(() => detector(IDLE_BOOSTER));
  const [timerPanel, setTimerPanel] = useState<Region | null>(null);
  const setBooster = useCallback((next: BoosterStatus) => {
    if (!sameRegion(booster.get().region, next.region)) setTimerPanel(next.region);
    booster.publish(next);
  }, [booster]);
  const [icon, setIcon] = useState<Region | null>(null);
  const [hud, setHud] = useState<Region | null>(null);
  const setYanus = useCallback((next: YanusStatus) => {
    if (!sameRegion(yanus.get().region, next.region)) setIcon(next.region);
    yanus.publish(next);
  }, [yanus]);
  const setHunt = useCallback((next: HuntStatus) => {
    if (!sameRegion(hunt.get().region, next.region)) setHud(next.region);
    hunt.publish(next);
  }, [hunt]);
  const { huntMode } = settings;
  const huntRegion = huntMode === 'cooldown' ? settings.regions.buff : hud;
  const displayRegions = useMemo(() => ({ ...settings.regions, yanus: icon, buff: huntRegion, booster: timerPanel }),
    [icon, settings.regions, huntRegion, timerPanel]);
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
      const next = await capture.current.start(() => { audio.current.stop(); setStream(null); setMessage('화면 공유가 종료되었습니다.'); });
      if (next && alive.current) { setImageUrl(null); setStream(next); }
    } catch (error) {
      if (alive.current) setMessage(error instanceof DOMException && error.name === 'NotAllowedError' ? '화면 선택을 취소했거나 공유 권한이 허용되지 않았습니다.' : error instanceof Error ? error.message : '화면 공유를 시작하지 못했습니다.');
    } finally { if (alive.current) setPending(false); }
  }
  function stop() { capture.current.stop(); audio.current.stop(); setStream(null); }
  function select(kind: ManualRegionKey, region: Region | null) {
    if (kind === 'buff' && huntMode !== 'cooldown') return;
    if (dragTarget === kind) setDragTarget(null);
    setMessage('');
    if (kind === 'rune' && rune.get().state !== 'cooldown' && sameRegion(settings.regions.rune, region, sourceSize)) return;
    audio.current.stop(kind);
    setSettings(s => ({ ...s, regions: { ...s.regions, [kind]: region } }));
  }
  function changeHuntMode(mode: HuntMode) {
    if (huntMode === mode) return;
    if (dragTarget === 'buff') setDragTarget(null);
    audio.current.stop('buff');
    setHunt(IDLE_HUNT);
    buff.publish(IDLE_BUFF);
    setSettings(s => ({ ...s, huntMode: mode }));
  }
  const modeSelector = <div className="hunt-modes" role="group" aria-label="사냥 멈춤 감지 방식">
    {HUNT_MODES.map(mode => <button key={mode} type="button" aria-pressed={mode === huntMode}
      onClick={() => changeHuntMode(mode)}>{huntModes[mode].name}</button>)}
  </div>;
  const detectorText = {
    yanus: <StatusText source={yanus} format={yanusText} />,
    booster: <StatusText source={booster} format={boosterText} />,
    rune: settings.regions.rune ? <StatusText source={rune} format={runeText} /> : <p>영역 미지정</p>,
    buff: huntMode !== 'cooldown' ? <StatusText source={hunt} format={s => huntText(s, huntMode)} />
      : huntRegion ? <StatusText source={buff} format={s => buffText(s, settings.buffMinNumber)} /> : <p>영역 미지정</p>,
  };
  return <main>
      {message && <div className="message" role="status">{message}<button onClick={() => setMessage('')} aria-label="메시지 닫기">×</button></div>}
      <div className="layout">
        <section className="panel capture-panel">
          <div className="panel-title">
            <h2>01 <span>화면 연결</span></h2>
            <span className={`status ${stream ? 'live' : ''}`}>{stream ? '● 공유 중' : imageUrl ? '이미지 테스트 · 무음' : '대기 중'}</span>
          </div>
          <div className="toolbar"><button className="primary" disabled={pending || !!stream} onClick={start}>{pending ? '화면 선택 중…' : '화면 공유 시작'}</button><button disabled={!stream && !pending} onClick={stop}>중지</button><label className={`file-button ${pending ? 'disabled' : ''}`}>이미지로 테스트<input type="file" accept="image/png,image/jpeg,image/webp" disabled={pending} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) { setMessage('20MB 이하의 PNG, JPEG, WebP 이미지를 선택해 주세요.'); return; }
            stop(); setMessage(''); setImageUrl(URL.createObjectURL(file));
          }} /></label>{imageUrl && <button onClick={() => setImageUrl(null)}>이미지 닫기</button>}</div>
          <Preview stream={stream} imageUrl={imageUrl} size={sourceSize} onSizeChange={setSourceSize} regions={displayRegions}
            recordExperience={recordExperience}
            onBoosterDetection={setBooster}
            dragTarget={dragTarget} onCancel={() => setDragTarget(null)} onSelect={select}
            onError={report} enabled={settings.enabled} yanusAlertSeconds={settings.yanusAlertSeconds}
            huntMode={huntMode} huntDelaySeconds={huntMode === 'cooldown' ? 0 : settings.huntDelays[huntMode]} onHuntDetection={setHunt}
            buffMinNumber={settings.buffMinNumber} buffAlertDelaySeconds={settings.buffAlertDelaySeconds}
            onDetection={setYanus} onRuneDetection={rune.publish} onBuffDetection={buff.publish} onAlert={alert} onRuneAlert={runeAlert} />
        </section>
        <aside className="panel">
          <div className="panel-title"><h2>02 <span>관심 영역</span></h2><span className={saved ? 'save' : 'unsaved'}>{saved ? '자동 저장됨' : '저장 실패'}</span></div>
          {!saved && <p role="alert">브라우저 저장 공간을 사용할 수 없습니다. 새로고침하면 설정이 사라질 수 있습니다.</p>}
          {alertCategories.map(({ id, title, kinds }) => <section key={id} aria-labelledby={`regions-${id}`}>
            <h3 className="category-title" id={`regions-${id}`}>{title}</h3>
            {kinds.map(kind => kind === 'yanus' ? <div className="region-info" key={kind}>
              <img src={solYanusIcon} alt="솔 야누스 아이콘" />
              <strong>{labels.yanus}</strong><span>오른쪽 위 자동 탐색</span>
            </div> : kind === 'booster' ? <div className="region-info booster" key={kind}>
              <span className="dot" /><strong>{labels.booster}</strong><span>상단 중앙 자동 탐색</span>
            </div> : kind === 'buff' && huntMode !== 'cooldown' ? <div key={kind} className="region-fields buff">
              <div className="region-info">
                <span className="dot" /><strong>{labels.buff}</strong><span>하단 중앙 자동 탐색</span>
              </div>
              {modeSelector}
            </div> : <RegionFields key={kind + JSON.stringify(settings.regions[kind])}
              kind={kind} region={settings.regions[kind]} onSave={select}
              target={kind === 'buff' ? huntModes.cooldown.target : undefined}
              ready={sourceSize.width > 0 && sourceSize.height > 0} drawing={dragTarget === kind}
              onDraw={() => setDragTarget(dragTarget === kind ? null : kind)}>
              {kind === 'buff' && modeSelector}
            </RegionFields>)}
          </section>)}
        </aside>
        <section className="panel alerts-panel">
          <h2>03 <span>감지 및 알림</span></h2>
          {REGION_KEYS.map(kind => <section key={kind} className={`alert-row ${kind}`} aria-labelledby={`alert-${kind}`}>
            <div>
              <div className="detector">
                <div>
                  <h3 id={`alert-${kind}`}><span className="dot" />{labels[kind]}</h3>
                  {settings.enabled[kind] ? detectorText[kind] : <p>사용 안 함</p>}
                </div>
                <input type="checkbox" role="switch" aria-label={`${labels[kind]} 감지 사용 설정`} checked={settings.enabled[kind]} onChange={e => {
                  const enabled = e.target.checked;
                  if (!enabled) audio.current.stop(kind);
                  setSettings(s => ({ ...s, enabled: { ...s.enabled, [kind]: enabled } }));
                }} />
              </div>
              {kind === 'yanus' && <label className="volume">야누스 알림 시점 <span>남은 {settings.yanusAlertSeconds}초</span>
                <input aria-label="야누스 알림 시점 (초)" type="range" min="1" max="120" step="1" value={settings.yanusAlertSeconds}
                  onChange={e => setSettings(s => ({ ...s, yanusAlertSeconds: Number(e.target.value) }))} />
              </label>}
              {kind === 'buff' && <>
                {modeSelector}
                {huntMode === 'cooldown' ? <div className="buff-settings">
                  <BuffSettingField kind="minimum" current={settings.buffMinNumber}
                    onApply={minimum => setSettings(s => ({ ...s, buffMinNumber: minimum }))} />
                  <BuffSettingField kind="delay" current={settings.buffAlertDelaySeconds}
                    onApply={seconds => setSettings(s => ({ ...s, buffAlertDelaySeconds: seconds }))} />
                </div> : <label className="volume">{huntModes[huntMode].name} 없음
                  <span>{settings.huntDelays[huntMode]}초 후 알림</span>
                  <input aria-label={`${huntModes[huntMode].name} 없음 알림 대기 시간 (초)`} type="range" min="1" max="120"
                    value={settings.huntDelays[huntMode]} onChange={e => {
                      const seconds = e.currentTarget.valueAsNumber;
                      setSettings(s => ({ ...s, huntDelays: { ...s.huntDelays, [huntMode]: seconds } }));
                    }} />
                </label>}
              </>}
            </div>
            <div className="sound-choice">
              <label>알림음
                <select aria-label={`${SOUND_NAMES[kind]} 알림음 선택`} value={settings.sounds[kind]} onChange={e => {
                  const soundId = e.target.value;
                  audio.current.stop(kind);
                  setSettings(s => ({ ...s, sounds: { ...s.sounds, [kind]: soundId } }));
                }}>{ALERT_SOUNDS.filter(sound => sound.kind === kind).map(sound => <option key={sound.id} value={sound.id}>{sound.label}</option>)}</select>
              </label>
              <label className="volume">음량
                <span>{settings.volumes[kind] === 0 ? '0% · 음소거' : `${Math.round(settings.volumes[kind] * 100)}%`}</span>
                <input type="range" aria-label={`${SOUND_NAMES[kind]} 알림 음량`} min="0" max="100" step="5"
                  value={Math.round(settings.volumes[kind] * 100)} onChange={e => {
                    const volume = e.currentTarget.valueAsNumber / 100;
                    setSettings(s => ({ ...s, volumes: { ...s.volumes, [kind]: volume } }));
                  }} />
              </label>
              <button aria-label={`${SOUND_NAMES[kind]} 알림음 테스트`} disabled={settings.volumes[kind] === 0} onClick={() => {
                audio.current.stop(kind);
                void audio.current.test(kind, settings.sounds[kind])
                  .catch(error => setMessage(error instanceof Error ? error.message : '오디오를 재생하지 못했습니다. 브라우저 음소거 설정을 확인해 주세요.'));
              }}>♫ 알림음 테스트</button>
            </div>
          </section>)}
        </section>
      </div>
    </main>;
});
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
  const label = minimum ? '쿨타임 기준 숫자' : '쿨타임 알림 대기 시간';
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
        required value={draft} onChange={e => setDraft(e.target.value)} aria-invalid={!valid}
        aria-describedby={valid ? undefined : `${id}-help`} />
      <span>{minimum ? '이상' : '초'}</span>
      <button type="submit" disabled={!valid || value === current}>적용</button>
    </div>
    {!valid && <small role="alert" id={`${id}-help`}>{minimum
      ? `0~${MAX_BUFF_NUMBER} 사이의 정수를 입력하세요.`
      : `0~${MAX_BUFF_ALERT_DELAY_SECONDS}초 사이에서 0.1초 단위로 입력하세요.`}</small>}
  </form>;
}
function boosterText({ phase, error, seconds }: BoosterStatus) {
  if (phase === 'error') return error;
  if (phase === 'idle') return '화면 입력 대기';
  if (phase === 'image') return seconds == null ? '부스터 미검출' : `남은 시간 ${seconds}초 · 이미지 확인됨`;
  if (phase === 'ended') return '부스터 종료 · 다음 사용 대기';
  if (phase === 'waiting') return '부스터 사용 대기';
  if (phase === 'confirming' || seconds == null) return '부스터 타이머 확인 중';
  return `남은 시간 ${seconds}초 · 감지 중`;
}
function huntText({ state, error, sample, tracking }: HuntStatus, mode: ProgressMode) {
  if (state === 'error') return error;
  if (state === 'unreadable') return `하단 중앙에서 ${huntModes[mode].target} 미검출`;
  if (!sample) return '화면 입력 대기';
  if (!tracking && sample.kind === 'experience' && sample.value !== undefined) {
    return `경험치 ${sample.value.toLocaleString('ko-KR')} (${sample.percent}%)`;
  }
  if (!tracking && sample.kind === 'mana') {
    return `MP ${sample.value.toLocaleString('ko-KR')} / ${sample.maximum.toLocaleString('ko-KR')}`;
  }
  let value = '';
  if (sample.kind === 'experience' && sample.percent) value = `경험치 ${sample.percent}% · `;
  if (sample.kind === 'mana') value = `MP ${sample.value.toLocaleString()} · `;
  if (sample.kind === 'bar') value = 'MP 막대 · ';
  if (!tracking) return value + '이미지 확인됨';
  if (tracking.phase === 'waiting') return value + `첫 ${huntModes[mode].name} 대기`;
  if (tracking.phase === 'alerted') return value + '멈춤 알림 완료 · 재개 대기';
  return value + `감시 중 · ${Math.ceil(tracking.remainingMs / 1000)}초 후 알림`;
}
function buffText({ state, error, reading, tracking }: BuffStatus, minimum: number): string {
  if (state === 'error') return error ?? '쿨타임 판독 오류';
  if (state === 'idle') return '화면 입력 대기';
  if (state === 'reading') return '쿨타임 숫자 판독 중…';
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
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} 후 탐색 재개`;
  }
  const { state, playback, error } = status;
  if (state === 'error') return error ?? '룬 분석 오류';
  if (state === 'idle') return '화면 입력 대기';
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
function yanusText({ state, tracking, reading, error }: YanusStatus): string {
  if (tracking) {
    const { seconds, phase, alerted } = tracking;
    const label = {
      confirming: '판독 확인 중', active: alerted ? '알림 처리됨' : '추적 중',
      renewing: '갱신 확인 중', uncertain: '판독 불확실', absent: '아이콘 미검출',
    }[phase];
    if (seconds === null) return label;
    return `${phase === 'active' ? '남은 시간' : '추정 시간'} ${seconds}초 · ${label}`;
  }
  switch (state) {
    case 'idle': return '화면 입력 대기';
    case 'searching': return '아이콘 탐색 중…';
    case 'found': return reading ? `남은 시간 ${reading.seconds}초${reading.separatorInferred ? ' · 분·초 구분자 추정' : ''}` : '아이콘 발견 · 시간 판독 불확실';
    case 'not-found': return '아이콘 미검출';
    case 'ambiguous': return '유사 아이콘 여러 개 감지';
    case 'error': return error ?? '탐색 중 오류가 발생했습니다.';
  }
}
function RegionFields({ kind, region, onSave, ready, drawing, onDraw, target, children }: {
  target?: string;
  children?: React.ReactNode;
  kind: ManualRegionKey;
  region: Region | null;
  onSave: (kind: ManualRegionKey, region: Region | null) => void;
  ready: boolean;
  drawing: boolean;
  onDraw: () => void;
}) {
  const name = regionNames[kind];
  const [values, setValues] = useState(() => ({ x: (region?.x ?? 0) * 100, y: (region?.y ?? 0) * 100, width: (region?.width ?? 0) * 100, height: (region?.height ?? 0) * 100 }));
  const r = { x: values.x / 100, y: values.y / 100, width: values.width / 100, height: values.height / 100 };
  return <form className={`region-fields ${kind}`} aria-label={`${name} 영역`}
    onSubmit={e => { e.preventDefault(); if (validRegion(r)) onSave(kind, r); }}>
    <div className="region-info">
      <span className={`dot ${kind}`} /><strong>{labels[kind]}</strong>
      <span>{drawing ? '지정 중' : region ? '지정 완료' : '미지정'}</span>
    </div>
    {children}
    <button type="button" className="draw-region" disabled={!ready} aria-pressed={drawing}
      aria-label={`${target ?? name} ${drawing ? '지정 취소' : '드래그로 지정'}`} onClick={onDraw}>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5M7 10h6m-3-3v6" />
      </svg>
      {drawing ? '지정 취소' : target ? `${target} 드래그로 지정` : '드래그로 지정'}
    </button>
    <div className="coordinates">
      {(['x', 'y', 'width', 'height'] as const).map((key, i) => <label key={key}>
        {['X (%)', 'Y (%)', '너비 (%)', '높이 (%)'][i]}
        <input type="number" min="0" max="100" step="any" required
          value={Number.isFinite(values[key]) ? Number(values[key].toFixed(4)) : ''}
          onChange={e => setValues(s => ({ ...s, [key]: e.target.valueAsNumber }))} />
      </label>)}
    </div>
    <div className="region-actions">
      <button type="submit" disabled={!validRegion(r)}>좌표 적용</button>
      <button type="button" disabled={!region} onClick={() => onSave(kind, null)}>이 영역 초기화</button>
    </div>
  </form>;
}
