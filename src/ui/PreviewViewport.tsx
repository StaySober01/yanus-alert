import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { REGION_KEYS, regionFromPoints, type Point, type Region, type RegionKey } from '../domain/regions';
import { anchoredView, FULL_VIEW, MAX_ZOOM, projectRegion, sourcePoint, zoomAt } from './previewZoom';

export const regionNames = { yanus: '솔 야누스', rune: '미니맵', buff: '버프' };
const CENTER = { x: 0.5, y: 0.5 };
const ZOOM_STEP = 1.25;

interface Props {
  size: { width: number; height: number };
  regions: Record<RegionKey, Region | null>;
  active: RegionKey;
  onSelect: (region: Region) => void;
  onError: (message: string) => void;
  children: ReactNode;
}

function relativePoint(element: HTMLElement, event: { clientX: number; clientY: number }): Point {
  const rect = element.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
}

export function PreviewViewport({ size, regions, active, onSelect, onError, children }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; anchor: Point; pan: boolean } | null>(null);
  const [view, setView] = useState(FULL_VIEW);
  const [draft, setDraft] = useState<Region | null>(null);
  const [panning, setPanning] = useState(false);
  const ready = size.width > 0 && size.height > 0;

  function cancelDrag() {
    drag.current = null;
    setDraft(null);
    setPanning(false);
  }
  useEffect(cancelDrag, [active, size]);
  useEffect(() => {
    const element = frame.current;
    if (!element || !ready) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      if (drag.current) return;
      const pointer = relativePoint(element!, event);
      // Normalize pixel, line and page units. Small trackpad motions zoom proportionally.
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 100 : 1;
      const steps = Math.max(-1, Math.min(1, -event.deltaY * unit / 100));
      setView(current => zoomAt(current, pointer, ZOOM_STEP ** steps));
    }
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [ready]);

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current || (event.button !== 0 && event.button !== 1)) return;
    const pan = event.button === 1 || event.shiftKey || active === 'yanus';
    if (pan && view.scale === 1) return;
    event.preventDefault();
    const anchor = sourcePoint(view, relativePoint(event.currentTarget, event));
    drag.current = { pointerId: event.pointerId, anchor, pan };
    setPanning(pan);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateDrag(event: PointerEvent<HTMLDivElement>, finish: boolean) {
    const gesture = drag.current;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const pointer = relativePoint(event.currentTarget, event);
    if (gesture.pan) {
      setView(anchoredView(view.scale, gesture.anchor, pointer));
    } else {
      const region = regionFromPoints(gesture.anchor, sourcePoint(view, pointer));
      if (!finish) setDraft(region);
      else if (region.width * size.width >= 4 && region.height * size.height >= 4) onSelect(region);
      else onError('영역의 가로와 세로를 각각 원본 기준 4픽셀 이상으로 지정해 주세요.');
    }
    if (finish) cancelDrag();
  }

  function box(region: Region) {
    const r = projectRegion(view, region);
    return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` };
  }
  const zoomed = view.scale > 1;
  return <>
    <div className="preview-heading">
      <span>공유 화면 미리보기</span>
      <span>{ready ? `${size.width} × ${size.height}` : '입력 대기'}</span>
      {ready && <div className="zoom-controls" role="group" aria-label="미리보기 배율">
        <button type="button" aria-label="미리보기 축소" disabled={!zoomed} onClick={() => setView(v => zoomAt(v, CENTER, 1 / ZOOM_STEP))}>−</button>
        <span>{Math.round(view.scale * 100)}%</span>
        <button type="button" aria-label="미리보기 확대" disabled={view.scale >= MAX_ZOOM} onClick={() => setView(v => zoomAt(v, CENTER, ZOOM_STEP))}>+</button>
        <button type="button" disabled={!zoomed} onClick={() => setView(FULL_VIEW)}>전체 보기</button>
      </div>}
    </div>
    <div className="preview-well">
      {!children ? <div className="empty">
        <span className="screen-icon">▣</span><h2>게임 화면을 연결해 주세요</h2>
        <p>화면 공유를 시작한 뒤 게임 창이나 모니터를 선택하세요.</p>
        <small>이미지는 브라우저 내부에서만 처리됩니다.</small>
      </div> : <div ref={frame} className="frame" style={{ aspectRatio: ready ? `${size.width}/${size.height}` : '16/9' }}>
        <div className="preview-media" style={{ transform: `scale(${view.scale}) translate(${-view.x * 100}%, ${-view.y * 100}%)` }}>
          {children}
        </div>
        {ready && <div className={`selection ${active === 'yanus' ? 'auto-selection' : ''}`}
          style={{ cursor: panning ? 'grabbing' : zoomed && active === 'yanus' ? 'grab' : undefined }}
          aria-label={active === 'yanus' ? '솔 야누스 자동 탐색 결과' : `${regionNames[active]} 영역을 드래그하여 선택`}
          onPointerDown={beginDrag} onPointerMove={event => updateDrag(event, false)} onPointerUp={event => updateDrag(event, true)}
          onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
          {REGION_KEYS.map(key => {
            const region = regions[key];
            return region && <div key={key} className={`region ${key}`} style={box(region)}>
              <span>{regionNames[key]}{key === 'yanus' ? ' · 자동' : ''}</span>
            </div>;
          })}
          {draft && <div className={`region draft ${active}`} style={box(draft)} />}
        </div>}
      </div>}
    </div>
    {ready && <div className="zoom-help">휠로 확대·축소 <span>·</span> Shift + 드래그로 이동 <span>·</span> 미니맵과 버프는 드래그로 지정</div>}
  </>;
}
