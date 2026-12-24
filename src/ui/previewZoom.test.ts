import { expect, it } from 'vitest';
import { pixelRegion, regionFromPoints } from '../domain/regions';
import { anchoredView, FULL_VIEW, MAX_ZOOM, projectRegion, sourcePoint, zoomAt } from './previewZoom';

it('keeps the source pixel under an off-center cursor when zooming in and out', () => {
  const pointer = { x: 0.91, y: 0.13 };
  const view = zoomAt(FULL_VIEW, pointer, 5);
  for (const zoom of [view, zoomAt(view, pointer, 0.5)]) {
    expect(sourcePoint(zoom, pointer).x).toBeCloseTo(pointer.x);
    expect(sourcePoint(zoom, pointer).y).toBeCloseTo(pointer.y);
  }
  const next = { x: 0.22, y: 0.52 };
  const before = sourcePoint(view, next);
  const after = sourcePoint(zoomAt(view, next, 1.25), next);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
});

it('limits zoom, fits the full screen on zoom out and bounds panning at all edges', () => {
  const view = zoomAt(FULL_VIEW, { x: 1, y: 0 }, 100);
  expect(view).toEqual({ scale: MAX_ZOOM, x: 1 - 1 / MAX_ZOOM, y: 0 });
  expect(zoomAt(view, { x: 0, y: 1 }, 0.01)).toEqual(FULL_VIEW);
  expect(anchoredView(4, { x: 0.5, y: 0.5 }, { x: 3, y: -2 })).toEqual({ scale: 4, x: 0, y: 0.75 });
  expect(anchoredView(4, { x: 0.5, y: 0.5 }, { x: -2, y: 3 })).toEqual({ scale: 4, x: 0.75, y: 0 });
});

it('preserves selection pixels through reverse drags, panning, zoom and reset', () => {
  const view = anchoredView(8, { x: 0.875, y: 0.125 }, { x: 0.5, y: 0.5 });
  const region = regionFromPoints(sourcePoint(view, { x: 0.75, y: 0.5 }), sourcePoint(view, { x: 0.5, y: 0.25 }));
  expect(pixelRegion(region, 1920, 1088)).toEqual({ x: 1680, y: 102, width: 60, height: 34 });
  expect(projectRegion(view, region)).toEqual({ x: 0.5, y: 0.25, width: 0.25, height: 0.25 });
  const panned = anchoredView(view.scale, sourcePoint(view, { x: 0.5, y: 0.5 }), { x: 0.25, y: 0.75 });
  expect(projectRegion(panned, region)).toEqual({ x: 0.25, y: 0.5, width: 0.25, height: 0.25 });
  expect(projectRegion(FULL_VIEW, region)).toEqual(region);
});

it('clamps a captured drag to the visible part of the source', () => {
  const view = zoomAt(FULL_VIEW, { x: 0.5, y: 0.5 }, 2);
  expect(sourcePoint(view, { x: -1, y: 1.5 })).toEqual({ x: 0.25, y: 0.75 });
});
