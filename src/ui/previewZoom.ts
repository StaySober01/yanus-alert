import { clamp, type Point, type Region } from '../domain/regions';

/** Top-left corner in normalized source coordinates, plus the display magnification. */
export interface PreviewView extends Point { scale: number }
export const FULL_VIEW: PreviewView = { x: 0, y: 0, scale: 1 };
export const MAX_ZOOM = 16;

export function sourcePoint(view: PreviewView, pointer: Point): Point {
  return { x: view.x + clamp(pointer.x) / view.scale, y: view.y + clamp(pointer.y) / view.scale };
}

/** Keep a source point under the pointer unless it would expose space outside the frame. */
export function anchoredView(scale: number, anchor: Point, pointer: Point): PreviewView {
  scale = Math.min(MAX_ZOOM, Math.max(1, scale));
  if (scale === 1) return FULL_VIEW;
  const limit = 1 - 1 / scale;
  return {
    scale,
    x: Math.min(limit, Math.max(0, anchor.x - pointer.x / scale)),
    y: Math.min(limit, Math.max(0, anchor.y - pointer.y / scale)),
  };
}

export function zoomAt(view: PreviewView, pointer: Point, factor: number): PreviewView {
  return anchoredView(view.scale * factor, sourcePoint(view, pointer), pointer);
}

export function projectRegion(view: PreviewView, region: Region): Region {
  return {
    x: (region.x - view.x) * view.scale,
    y: (region.y - view.y) * view.scale,
    width: region.width * view.scale,
    height: region.height * view.scale,
  };
}
