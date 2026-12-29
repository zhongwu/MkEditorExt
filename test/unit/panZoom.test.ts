import { describe, expect, it } from 'vitest';
import {
  FIT,
  MAX_SCALE,
  MIN_SCALE,
  isDrag,
  panBy,
  wheelFactor,
  zoomAt,
} from '../../webview/livePreview/panZoom';

const CENTER = { x: 0.5, y: 0.5 };

/** Where a point of the diagram (as a fraction of its own size) lands in the frame. */
const project = (view: typeof FIT, at: { x: number; y: number }) => ({
  x: view.x + at.x * view.scale,
  y: view.y + at.y * view.scale,
});

describe('zoomAt', () => {
  it('keeps the point under the pointer where it is', () => {
    const at = { x: 0.25, y: 0.75 };
    const zoomed = zoomAt(FIT, 2, at);
    expect(zoomed.scale).toBe(2);
    expect(project(zoomed, at)).toEqual(at);
  });

  it('stops at the largest and smallest scale', () => {
    expect(zoomAt(FIT, 1000, CENTER).scale).toBe(MAX_SCALE);
    expect(zoomAt(FIT, 0.001, CENTER).scale).toBe(MIN_SCALE);
  });

  it('centers a diagram that is smaller than its frame', () => {
    expect(zoomAt(FIT, 0.5, { x: 0, y: 1 })).toEqual({ scale: 0.5, x: 0.25, y: 0.25 });
  });

  it('returns exactly to the fitted view after zooming in and out off-center', () => {
    const zoomedIn = zoomAt(FIT, 1.25, { x: 0.1, y: 0.9 });
    expect(zoomAt(zoomedIn, 1 / 1.25, CENTER)).toEqual(FIT);
  });
});

describe('panBy', () => {
  it('moves a zoomed diagram', () => {
    const view = { scale: 3, x: -1, y: -1 };
    expect(panBy(view, 0.25, -0.5)).toEqual({ scale: 3, x: -0.75, y: -1.5 });
  });

  it('never pulls the edge of the diagram inside the frame', () => {
    const view = { scale: 2, x: -0.5, y: -0.5 };
    expect(panBy(view, 5, -5)).toEqual({ scale: 2, x: 0, y: -1 });
  });

  it('leaves the fitted view alone', () => {
    expect(panBy(FIT, 0.3, 0.3)).toEqual(FIT);
  });
});

describe('wheelFactor', () => {
  it('zooms in when scrolling up and out when scrolling down, by matching steps', () => {
    expect(wheelFactor(-100, 0)).toBeGreaterThan(1);
    expect(wheelFactor(-100, 0) * wheelFactor(100, 0)).toBeCloseTo(1);
  });

  it('follows a trackpad pinch in small steps', () => {
    expect(wheelFactor(-2, 0)).toBeGreaterThan(1);
    expect(wheelFactor(-2, 0)).toBeLessThan(wheelFactor(-10, 0));
  });

  it('limits one fast wheel event to a modest step', () => {
    expect(wheelFactor(-5000, 0)).toBeLessThan(1.5);
  });

  it('treats a delta in lines as larger than the same number of pixels', () => {
    expect(wheelFactor(-1, 1)).toBeGreaterThan(wheelFactor(-1, 0));
  });
});

describe('isDrag', () => {
  it('tells a click with a shaky hand from a drag', () => {
    expect(isDrag(2, -2)).toBe(false);
    expect(isDrag(0, 6)).toBe(true);
    expect(isDrag(-6, 0)).toBe(true);
  });
});
