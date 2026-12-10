import type {CadViewportMouseNavigationPoint} from './cadViewportMouseNavigation';
import type * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadViewportZoomLimits} from './cadViewportZoom';
import {cadViewportZoomAnchor, cadZoomViewportToAnchorByFactor} from './cadViewportZoomAnchor';

type CadViewportZoomInputOptions = {
  canvas: HTMLCanvasElement;
  readCamera: () => CadViewportCamera;
  readTarget: () => THREE.Vector3;
  readMaximumDistance: () => number;
  enabled: (event?: WheelEvent) => boolean;
  zoomToMousePosition?: () => boolean;
  context?: () => readonly unknown[];
  beforeZoom?: (point?: CadViewportMouseNavigationPoint) => void | false;
  settled?: (point: CadViewportMouseNavigationPoint) => void;
  afterZoom?: (source?: 'touch') => void;
};

type TouchPoint = {x: number; y: number};
type Pinch = {
  camera: CadViewportCamera;
  target: THREE.Vector3;
  maximum: number;
  context: readonly unknown[];
  distance: number;
  zoomToMousePosition: boolean;
};

/** Supplies bounded wheel and pinch zoom alongside SDK touch pan/orbit. */
export function createCadViewportZoomInput(options: CadViewportZoomInputOptions) {
  const {canvas} = options;
  const view = canvas.ownerDocument.defaultView!;
  const controlKeys = new Set<string>();
  let disposed = false;
  const touches = new Map<number, TouchPoint>();
  let pinch: Pinch | undefined;
  let touchScope: Pinch | undefined;
  let multipleTouches = false;
  let mousePoint: {x: number; y: number; context: readonly unknown[]} | undefined;

  function context() {
    return [...(options.context?.() ?? [])];
  }

  function sameContext(previous: readonly unknown[]) {
    const next = options.context?.() ?? [];
    return next.length === previous.length && next.every((entry, index) => Object.is(entry, previous[index]));
  }

  function pointAnchor(x: number, y: number) {
    if (!options.zoomToMousePosition?.()) return null;
    const rect = canvas.getBoundingClientRect();
    return cadViewportZoomAnchor(options.readCamera(), options.readTarget(), {
      x: x - rect.left, y: y - rect.top, width: rect.width, height: rect.height,
    });
  }

  function rememberPointer(event: PointerEvent) {
    if (event.pointerType && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    if (disposed || !options.enabled()) {mousePoint = undefined; return;}
    const rect = canvas.getBoundingClientRect();
    const {clientX: x, clientY: y} = event;
    if (![x, y, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0 || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      mousePoint = undefined;
      return;
    }
    mousePoint = {x, y, context: context()};
  }

  function leave() {mousePoint = undefined;}

  function current(value: Pinch) {
    return !disposed && options.enabled() && options.readCamera() === value.camera
      && options.readTarget() === value.target && options.readMaximumDistance() === value.maximum
      && sameContext(value.context) && Boolean(options.zoomToMousePosition?.()) === value.zoomToMousePosition;
  }

  function clearTouches() {
    touches.clear();
    pinch = undefined;
    touchScope = undefined;
    multipleTouches = false;
  }

  function touchDistance() {
    const [first, second] = [...touches.values()];
    return Math.hypot(first!.x - second!.x, first!.y - second!.y);
  }

  function pointerDown(event: PointerEvent) {
    if (event.pointerType !== 'touch') {rememberPointer(event); return;}
    if (touchScope && !current(touchScope)) clearTouches();
    if (disposed || !options.enabled() || ![event.clientX, event.clientY].every(Number.isFinite)) return;
    if (!touchScope) {
      const camera = options.readCamera(), target = options.readTarget(), maximum = options.readMaximumDistance();
      if (!cadViewportZoomLimits(camera, target, maximum)) return;
      touchScope = {camera, target, maximum, context: context(), distance: 0,
        zoomToMousePosition: Boolean(options.zoomToMousePosition?.())};
    }
    touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
    pinch = undefined;
    if (touches.size > 1) multipleTouches = true;
    if (touches.size !== 2) return;
    pinch = {...touchScope, distance: touchDistance()};
  }

  function pointerMoveCapture(event: PointerEvent) {
    if (!touches.has(event.pointerId)) return;
    if (!options.enabled() || touchScope && !current(touchScope)
      || ![event.clientX, event.clientY].every(Number.isFinite)) {
      clearTouches();
      return;
    }
    touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
  }

  function pointerMove(event: PointerEvent) {
    const value = pinch;
    if (!value || !touches.has(event.pointerId) || touches.size !== 2) return;
    if (!current(value)) {clearTouches(); return;}
    const distance = touchDistance();
    const previous = value.distance;
    value.distance = distance;
    if (!Number.isFinite(distance) || distance <= 0 || previous <= 0 || !Number.isFinite(previous)) return;
    const ratio = distance / previous;
    if (ratio === 1) return;
    const factor = Math.max(Number.MIN_VALUE, Math.min(Number.MAX_VALUE, ratio));
    const [first, second] = [...touches.values()];
    const point = {x: first!.x / 2 + second!.x / 2, y: first!.y / 2 + second!.y / 2};
    try {
      if (options.beforeZoom?.() === false) return;
      if (!current(value) || pinch !== value) {clearTouches(); return;}
      const anchor = pointAnchor(point.x, point.y);
      if (cadZoomViewportToAnchorByFactor(value.camera, value.target, factor, value.maximum, anchor)) options.afterZoom?.('touch');
    } finally {options.settled?.(point);}
  }

  function pointerUp(event: PointerEvent) {
    if (!touches.has(event.pointerId)) return;
    // Navigation releases must not become stationary touch-selection clicks.
    if (multipleTouches) event.preventDefault();
    touches.delete(event.pointerId);
    pinch = undefined;
    if (touchScope && !current(touchScope)) {
      clearTouches();
      return;
    }
    if (touches.size === 2 && touchScope) pinch = {...touchScope, distance: touchDistance()};
    if (touches.size === 0) {touchScope = undefined; multipleTouches = false;}
  }

  function pointerCancel(event: PointerEvent) {
    if (touches.has(event.pointerId)) clearTouches();
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Control') controlKeys.add(event.code || 'Control');
  }

  function keyUp(event: KeyboardEvent) {
    if (event.key === 'Control') controlKeys.delete(event.code || 'Control');
  }

  function blur() {
    controlKeys.clear();
    clearTouches();
    mousePoint = undefined;
  }

  function wheel(event: WheelEvent) {
    if (disposed || !options.enabled(event) || !Number.isFinite(event.deltaY) || event.deltaY === 0) return;
    if (![0, 1, 2].includes(event.deltaMode)) return;
    const camera = options.readCamera();
    const target = options.readTarget();
    const maximumDistance = options.readMaximumDistance();
    const wheelContext = context();
    const mouseZoom = Boolean(options.zoomToMousePosition?.());
    if (!cadViewportZoomLimits(camera, target, maximumDistance)) return;

    // Match the SDK's line/page and synthetic Ctrl-pinch normalization.
    const modeScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    const pinchScale = event.ctrlKey && controlKeys.size === 0 ? 10 : 1;
    // Saturating before multiplication keeps even the largest finite input finite.
    const pixels = Math.max(-1e6, Math.min(1e6, event.deltaY)) * modeScale * pinchScale;
    const exponent = Math.max(-700, Math.min(700, -pixels * Math.log(1.2) / 100));
    const factor = Math.exp(exponent);
    event.preventDefault();
    event.stopImmediatePropagation();
    const point = {x: event.clientX, y: event.clientY, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey};
    try {
      if (options.beforeZoom?.(point) === false) return;
      if (disposed || !options.enabled(event) || options.readCamera() !== camera || options.readTarget() !== target
        || options.readMaximumDistance() !== maximumDistance || !sameContext(wheelContext) || Boolean(options.zoomToMousePosition?.()) !== mouseZoom) return;
      const anchor = pointAnchor(event.clientX, event.clientY);
      if (cadZoomViewportToAnchorByFactor(camera, target, factor, maximumDistance, anchor)) options.afterZoom?.();
    } finally {options.settled?.(point);}
  }

  canvas.addEventListener('wheel', wheel, {capture: true, passive: false});
  canvas.addEventListener('pointerdown', pointerDown, true);
  canvas.addEventListener('pointermove', rememberPointer, true);
  canvas.addEventListener('pointerleave', leave);
  view.addEventListener('pointermove', pointerMoveCapture, true);
  // OrbitControls handles pointer moves on document before this window bubble listener.
  view.addEventListener('pointermove', pointerMove);
  view.addEventListener('pointerup', pointerUp, true);
  view.addEventListener('pointercancel', pointerCancel, true);
  canvas.addEventListener('lostpointercapture', pointerCancel);
  view.addEventListener('keydown', keyDown, true);
  view.addEventListener('keyup', keyUp, true);
  view.addEventListener('blur', blur);

  return {
    anchor() {
      if (disposed || !options.enabled() || !mousePoint || !sameContext(mousePoint.context)) return null;
      return pointAnchor(mousePoint.x, mousePoint.y);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      controlKeys.clear();
      clearTouches();
      mousePoint = undefined;
      canvas.removeEventListener('wheel', wheel, true);
      canvas.removeEventListener('pointerdown', pointerDown, true);
      canvas.removeEventListener('pointermove', rememberPointer, true);
      canvas.removeEventListener('pointerleave', leave);
      view.removeEventListener('pointermove', pointerMoveCapture, true);
      view.removeEventListener('pointermove', pointerMove);
      view.removeEventListener('pointerup', pointerUp, true);
      view.removeEventListener('pointercancel', pointerCancel, true);
      canvas.removeEventListener('lostpointercapture', pointerCancel);
      view.removeEventListener('keydown', keyDown, true);
      view.removeEventListener('keyup', keyUp, true);
      view.removeEventListener('blur', blur);
    },
  };
}
