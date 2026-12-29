// Zooming and panning a drawn diagram. Offsets are fractions of the frame, not pixels, so a view
// stays right when the editor is resized and can be applied before the diagram is measured.

import { l10n } from '../l10n';

export interface ZoomView {
  scale: number;
  /** The diagram's top left corner in its frame, as fractions of the frame's width and height. */
  x: number;
  y: number;
}

export const FIT: ZoomView = { scale: 1, x: 0, y: 0 };
export const MIN_SCALE = 0.5;
export const MAX_SCALE = 8;
const BUTTON_STEP = 1.25;
const DRAG_THRESHOLD = 4;
/** The largest wheel movement, in pixels, that one event counts for. */
const MAX_WHEEL = 20;
const LINE_HEIGHT = 16;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps a large diagram covering its frame, and centers one that is smaller. */
function settle(scale: number, x: number, y: number): ZoomView {
  const place = (offset: number) => (scale < 1 ? (1 - scale) / 2 : clamp(offset, 1 - scale, 0));
  return { scale, x: place(x), y: place(y) };
}

/** Zooms by `factor`, keeping the point `at` (fractions of the frame) where it is. */
export function zoomAt(view: ZoomView, factor: number, at: { x: number; y: number }): ZoomView {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const ratio = scale / view.scale;
  return settle(scale, at.x - (at.x - view.x) * ratio, at.y - (at.y - view.y) * ratio);
}

export function panBy(view: ZoomView, dx: number, dy: number): ZoomView {
  return settle(view.scale, view.x + dx, view.y + dy);
}

/** The zoom factor for a wheel event. A trackpad pinch arrives as many small wheel events. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 0 ? deltaY : deltaY * LINE_HEIGHT;
  return Math.exp(-clamp(pixels, -MAX_WHEEL, MAX_WHEEL) * 0.01);
}

export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > DRAG_THRESHOLD;
}

const icon = (path: string) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const ICONS = {
  out: icon('M3.5 8h9'),
  reset: icon('M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3'),
  in: icon('M8 3.5v9M3.5 8h9'),
};

/** Zoomed views by diagram source, since scrolling away and back draws a diagram again. */
const views = new Map<string, ZoomView>();

/**
 * Lets the user zoom and pan `stage` inside `frame` (Ctrl/Cmd+wheel and dragging) and returns the
 * buttons. `onClick` runs for a click that is not a drag.
 */
export function attachPanZoom(
  frame: HTMLElement,
  stage: HTMLElement,
  key: string,
  onClick: () => void,
): HTMLElement {
  let view = views.get(key) ?? FIT;
  const show = (next: ZoomView) => {
    view = next;
    const fitted = view.scale === 1;
    if (fitted) views.delete(key);
    else views.set(key, view);
    stage.style.transform = fitted
      ? ''
      : `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.scale})`;
    frame.classList.toggle('cm-md-mermaid-pannable', view.scale > 1);
  };
  show(view);

  frame.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = frame.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const at = {
        x: (event.clientX - box.left) / box.width,
        y: (event.clientY - box.top) / box.height,
      };
      show(zoomAt(view, wheelFactor(event.deltaY, event.deltaMode), at));
    },
    { passive: false },
  );

  let press: { x: number; y: number; from: ZoomView; dragging: boolean } | undefined;
  const release = () => {
    press = undefined;
    frame.classList.remove('cm-md-mermaid-panning');
  };
  // Keeps the browser from selecting text or moving the focus.
  frame.addEventListener('mousedown', (event) => {
    if (event.button === 0) event.preventDefault();
  });
  frame.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, from: view, dragging: false };
  });
  frame.addEventListener('pointermove', (event) => {
    if (!press) return;
    // The button was released outside the frame, before the drag began.
    if ((event.buttons & 1) === 0) return release();
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.dragging) {
      if (!isDrag(dx, dy)) return;
      press.dragging = true;
      frame.setPointerCapture(event.pointerId);
      if (view.scale > 1) frame.classList.add('cm-md-mermaid-panning');
    }
    const box = frame.getBoundingClientRect();
    show(panBy(press.from, dx / box.width, dy / box.height));
  });
  frame.addEventListener('pointerup', (event) => {
    if (event.button !== 0) return;
    const clicked = press && !press.dragging;
    release();
    if (clicked) onClick();
  });
  frame.addEventListener('pointercancel', release);

  const bar = document.createElement('div');
  bar.className = 'cm-md-mermaid-zoom';
  const addButton = (label: string, iconHtml: string, run: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    // Icons are fixed markup defined above, never document content.
    button.innerHTML = iconHtml;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', run);
    bar.append(button);
  };
  const center = { x: 0.5, y: 0.5 };
  addButton(l10n.t('Zoom out'), ICONS.out, () => show(zoomAt(view, 1 / BUTTON_STEP, center)));
  addButton(l10n.t('Reset zoom'), ICONS.reset, () => show(FIT));
  addButton(l10n.t('Zoom in'), ICONS.in, () => show(zoomAt(view, BUTTON_STEP, center)));
  return bar;
}
