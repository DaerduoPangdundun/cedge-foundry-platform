import * as THREE from 'three';
import type {CadViewportCamera, CadViewportTool} from './cadViewportCamera';
import {cadRotateViewportTurntable, cadViewportTurntableReverse} from './cadViewportTurntable';
import {cadPanViewportMouse, cadZoomViewportMouse, type CadViewportMouseNavigationMode, type CadViewportMouseNavigationPoint, type CadViewportMouseZoomAnchor} from './cadViewportMouseNavigation';
import {cadViewportZoomAnchor} from './cadViewportZoomAnchor';
import {cadViewportAxisSnap, type CadViewportAxisSnapResult} from './cadViewportAxisSnap';
import {cadRotateViewportTrackball} from './cadViewportTrackball';
import {cadApplyViewportOrbitPivot} from './cadViewportOrbitPivot';
import type {CadViewportNavigationPreferences} from './cadViewportNavigationPreferences';

export type CadViewportOrbitDisplay = Omit<CadViewportAxisSnapResult, 'quaternion'> & {readonly snapping: boolean};
export type CadViewportTurntablePreparation = void | (() => void) | {
  readonly rollback: () => void;
  readonly orbitApplied?: (result: CadViewportOrbitDisplay) => CadViewportCamera | void;
  readonly orbitPivot?: THREE.Vector3;
};

type Context = readonly unknown[];
type Ports = {
  canvas: HTMLCanvasElement;
  camera: () => CadViewportCamera;
  target: () => THREE.Vector3;
  maximumZoomDistance?: () => number;
  zoomToMousePosition?: () => boolean;
  read: () => {enabled: boolean; tool?: CadViewportTool; orbitStyle?: CadViewportNavigationPreferences['orbitStyle']; context: Context; transformNavigation?: boolean; expressionInput?: boolean; externalPointerCapture?: boolean};
  prepare: (mode: CadViewportMouseNavigationMode, point?: CadViewportMouseNavigationPoint) => CadViewportTurntablePreparation | false;
  started: () => void;
  applied?: (mode: CadViewportMouseNavigationMode) => void;
  changed: () => void;
  settled: (point?: CadViewportMouseNavigationPoint) => void;
  transformCommand?: (reason: 'confirm'|'escape'|'right-click'|'undo', point: CadViewportMouseNavigationPoint) => boolean | void;
  released?: (point: CadViewportMouseNavigationPoint) => void;
  interrupted?: (point: CadViewportMouseNavigationPoint) => void;
};
type PointerPair = {id: number; button: number; transformNavigation: boolean; point: CadViewportMouseNavigationPoint};
type CanvasFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
};
type Gesture = PointerPair & {
  externalPointerCapture: boolean;
  buttons: number;
  context: Context;
  camera: CadViewportCamera;
  initialCamera: CadViewportCamera;
  continuousCamera: CadViewportCamera;
  target: THREE.Vector3;
  mode: CadViewportMouseNavigationMode;
  initialTarget: THREE.Vector3;
  reverse: 1 | -1;
  x: number;
  y: number;
  startY: number;
  maximumZoomDistance?: number;
  zoomAnchor?: CadViewportMouseZoomAnchor;
  startX: number;
  orbitStyle: CadViewportNavigationPreferences['orbitStyle'];
  orbitPivot?: THREE.Vector3;
  rollback?: () => void;
  orbitApplied?: (result: CadViewportOrbitDisplay) => CadViewportCamera | void;
  snapping: boolean;
  applyingOrbit: boolean;
  frame: CanvasFrame;
};

const sameContext = (first: Context, second: Context) =>
  first.length === second.length && first.every((value, index) => Object.is(value, second[index]));
const plain = (event: PointerEvent) => !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
const consume = (event: Event) => {event.preventDefault(); event.stopImmediatePropagation();};

function navigationMode(event: PointerEvent, tool?: CadViewportTool, transformNavigation = false): CadViewportMouseNavigationMode | undefined {
  if (event.metaKey || (transformNavigation ? !event.altKey : event.altKey)) return;
  if (event.button === 1) {
    if (event.shiftKey && event.ctrlKey) return;
    if (event.shiftKey) return 'pan';
    if (event.ctrlKey) return 'zoom';
    return 'orbit';
  }
  if (!transformNavigation && event.button === 0 && plain(event)) {
    if (tool === 'orbit') return 'orbit';
    if (tool === 'pan') return 'pan';
  }
}

/** Owns one fixed mouse navigation operator before OrbitControls receives the pointer. */
export function createCadViewportTurntableInput(port: Ports) {
  const {canvas} = port;
  const view = canvas.ownerDocument.defaultView!;
  let gesture: Gesture | undefined;
  let starting: Context | undefined;
  let paired: PointerPair | undefined;
  let suppressMenu = false;
  let disposed = false;
  let revision = 0;

  function canvasFrame(): CanvasFrame {
    const {left, top, width, height} = canvas.getBoundingClientRect();
    return {left, top, width, height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight};
  }

  function currentContext(value: Gesture) {
    const read = port.read();
    const frame = canvasFrame();
    return !disposed && read.enabled && (read.orbitStyle ?? 'turntable') === value.orbitStyle
      && Boolean(read.transformNavigation) === value.transformNavigation
      && sameContext(value.context, read.context)
      && port.target() === value.target
      && value.frame.left === frame.left && value.frame.top === frame.top
      && value.frame.width === frame.width && value.frame.height === frame.height
      && value.frame.clientWidth === frame.clientWidth && value.frame.clientHeight === frame.clientHeight;
  }

  const current = (value: Gesture) => currentContext(value) && (value.applyingOrbit || port.camera() === value.camera);

  function finish(restore: boolean, notify: boolean, interrupted = false) {
    const value = gesture;
    revision++;
    if (!value) return false;
    const mayRestore = restore && current(value);
    // Revoke authority before capture release can synchronously emit lostcapture.
    gesture = undefined;
    canvas.removeAttribute('data-turntable-active');
    try {
      if (mayRestore) {
        if ((value.camera instanceof THREE.OrthographicCamera) === (value.initialCamera instanceof THREE.OrthographicCamera)) {
          (value.camera as THREE.Camera).copy(value.initialCamera, false);
          value.camera.updateProjectionMatrix();
        } else {
          value.camera.position.copy(value.initialCamera.position);
          value.camera.quaternion.copy(value.initialCamera.quaternion);
          value.camera.up.copy(value.initialCamera.up);
        }
        value.target.copy(value.initialTarget);
        value.camera.updateMatrixWorld(true);
        try {value.rollback?.();} finally {port.changed();}
      }
    } finally {
      try {if (!value.externalPointerCapture && canvas.hasPointerCapture(value.id)) canvas.releasePointerCapture(value.id);} catch { /* Window listeners retain the pointer pair. */ }
      if (notify && !disposed) {
        if (value.transformNavigation) {
          try {if (interrupted) port.interrupted?.(value.point);}
          finally {port.settled(value.point);}
        } else port.settled();
      }
    }
    return true;
  }

  function validate() {
    if (gesture && !current(gesture)) finish(false, true, true);
    if (starting) {
      const read = port.read();
      if (!read.enabled || !sameContext(starting, read.context)) {starting = undefined; revision++;}
    }
  }

  const point = (event: MouseEvent): CadViewportMouseNavigationPoint => ({x: event.clientX, y: event.clientY, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey});
  function releasePair(event: PointerEvent) {
    const previous = paired;
    const retired = !gesture;
    paired = undefined;
    if (previous?.transformNavigation && retired && !disposed) port.released?.(point(event));
  }
  function transformCommand(reason: 'confirm'|'escape'|'right-click'|'undo', value: Gesture) {
    if (reason === 'escape') {
      // Restore while this gesture still owns the camera, before cancellation
      // revokes the transform scope used by the current-view fence.
      finish(true, false);
      try {port.transformCommand?.(reason, value.point);}
      finally {if (!disposed) port.settled(value.point);}
      return;
    }
    if (reason === 'undo') {
      if (port.transformCommand?.(reason, value.point) === false) return;
      if (gesture === value) finish(false, true);
      return;
    }
    // Confirmation and cancellation remain replaceable requests until the
    // physical navigation button ends. The shared transform owns the request.
    port.transformCommand?.(reason, value.point);
  }
  function pointerDown(event: PointerEvent, gizmoMode?: CadViewportMouseNavigationMode) {
    if (disposed) return;
    if (gizmoMode && (gesture || paired)) return;
    if (gesture) {
      if (event.pointerId !== gesture.id) return;
      consume(event);
      gesture.point = point(event);
      gesture.buttons = event.buttons;
      if (event.button === 2) {
        suppressMenu = true;
        if (gesture.transformNavigation) transformCommand('right-click', gesture);
        else finish(true, true);
      } else if (event.button === 0 && gesture.transformNavigation) transformCommand('confirm', gesture);
      return;
    }
    // A future ordinary right click owns its own context menu.
    if (event.button === 2) suppressMenu = false;
    if (paired) {if (paired.id === event.pointerId) consume(event); return;}
    if (!gizmoMode && (event.target !== canvas || event.pointerType && event.pointerType !== 'mouse')
      || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const read = port.read();
    const mode = gizmoMode ?? navigationMode(event, read.tool, read.transformNavigation);
    if (!read.enabled || !mode || gizmoMode && read.transformNavigation) return;
    const context = Object.freeze([...read.context]), ticket = ++revision;
    starting = context;
    paired = {id: event.pointerId, button: event.button, transformNavigation: Boolean(read.transformNavigation), point: point(event)};
    consume(event);
    const permitted = () => {
      const next = port.read();
      return !disposed && revision === ticket && next.enabled
        && (next.orbitStyle ?? 'turntable') === (read.orbitStyle ?? 'turntable') && sameContext(context, next.context);
    };
    let rollback: (() => void) | undefined;
    let orbitApplied: ((result: CadViewportOrbitDisplay) => CadViewportCamera | void) | undefined;
    let orbitPivot: THREE.Vector3 | undefined;
    try {
      canvas.focus({preventScroll: true});
      if (!permitted()) return;
      const prepared = read.transformNavigation ? port.prepare(mode, point(event)) : port.prepare(mode);
      if (prepared === false) return;
      if (typeof prepared === 'function') rollback = prepared;
      else if (prepared) {
        rollback = prepared.rollback;
        orbitApplied = prepared.orbitApplied;
        if (prepared.orbitPivot?.toArray().every(Number.isFinite)) orbitPivot = prepared.orbitPivot.clone();
      }
      if (!permitted()) {
        const next = port.read();
        if (!disposed && next.enabled && sameContext(context, next.context)) rollback?.();
        return;
      }
    } finally {starting = undefined;}
    const camera = port.camera(), target = port.target(), frame = canvasFrame();
    const initialTarget = target.clone();
    const zoomAnchor = mode === 'zoom' && !gizmoMode && port.zoomToMousePosition?.()
      ? cadViewportZoomAnchor(camera,target,{x:event.clientX-frame.left,y:event.clientY-frame.top,width:frame.width,height:frame.height}) : null;
    gesture = {
      ...paired, externalPointerCapture: read.externalPointerCapture === true, buttons: event.buttons, context, camera, target, mode,
      initialCamera: camera.clone() as CadViewportCamera, initialTarget,
      continuousCamera: camera.clone() as CadViewportCamera,
      reverse: cadViewportTurntableReverse(camera), x: event.clientX, y: event.clientY,
      startY: event.clientY - frame.top,
      maximumZoomDistance: mode === 'zoom' ? port.maximumZoomDistance?.() : undefined,
      zoomAnchor: zoomAnchor ? {point:zoomAnchor,target:initialTarget} : undefined,
      startX: event.clientX - frame.left,
      orbitStyle: read.orbitStyle ?? 'turntable',
      orbitPivot,
      rollback, orbitApplied, snapping: false, applyingOrbit: false,
      frame,
    };
    canvas.setAttribute('data-turntable-active', 'true');
    port.started();
    if (!gesture || !current(gesture)) {finish(false, true, true); return;}
    try {if (!gesture.externalPointerCapture) canvas.setPointerCapture(event.pointerId);} catch { /* Window move/up still complete the gesture outside the canvas. */ }
  }

  function applyOrbit(value: Gesture, dx: number, dy: number) {
    // Continuous orientation always uses the captured target. The displayed
    // target can move around a selection pivot, including during Alt snapping.
    const rawTarget = value.orbitPivot ? value.initialTarget : value.target;
    if (value.orbitStyle === 'trackball') {
      cadRotateViewportTrackball(value.continuousCamera, value.initialCamera, rawTarget,
        {x: value.startX, y: value.startY},
        {x: value.x - value.frame.left, y: value.y - value.frame.top},
        {width: value.frame.width, height: value.frame.height});
    } else {
      cadRotateViewportTurntable(value.continuousCamera, rawTarget, dx, dy, value.reverse);
    }
    const snap: CadViewportAxisSnapResult = value.snapping ? cadViewportAxisSnap(value.continuousCamera.quaternion) : {
      quaternion: value.continuousCamera.quaternion, directionMatched: false, designation: null,
    };
    let changed = !value.camera.quaternion.equals(snap.quaternion);
    if (value.orbitPivot) {
      changed = cadApplyViewportOrbitPivot(value.camera, value.target, value.initialCamera,
        value.initialTarget, value.orbitPivot, snap.quaternion.toArray() as [number, number, number, number],
        value.initialCamera instanceof THREE.OrthographicCamera) || changed;
    } else if (changed) {
      const distance = value.camera.position.distanceTo(value.target);
      const backward = new THREE.Vector3(0, 0, 1).applyQuaternion(snap.quaternion);
      value.camera.position.copy(value.target).addScaledVector(backward, distance);
      value.camera.quaternion.copy(snap.quaternion);
      value.camera.up.set(0, 1, 0).applyQuaternion(snap.quaternion).normalize();
      value.camera.updateMatrixWorld(true);
    }
    if (value.orbitApplied) {
      let candidate: CadViewportCamera | void;
      // The owned callback can publish a synchronous projection ACK before
      // returning its replacement camera. Context authority remains mandatory.
      value.applyingOrbit = true;
      try {
        candidate = value.orbitApplied({snapping: value.snapping, directionMatched: snap.directionMatched,
          designation: snap.designation, ...('axisRoll' in snap ? {axisRoll: snap.axisRoll} : {})});
      } catch (error) {
        if (gesture === value) finish(false, true, true);
        throw error;
      } finally {
        value.applyingOrbit = false;
      }
      if (gesture !== value) return false;
      if (!currentContext(value)) {finish(false, true, true); return false;}
      if (candidate && candidate === port.camera()) {
        changed = changed || candidate !== value.camera;
        value.camera = candidate;
      }
      if (!current(value)) {finish(false, true, true); return false;}
    }
    return changed;
  }

  function pointerMove(event: PointerEvent) {
    const value = gesture;
    if (!value) {
      // Chorded mouse buttons use pointermove while LMB is already held.
      if (!paired && event.button === 1 && (event.buttons & 4) && port.read().transformNavigation) {
        pointerDown(event);
        return;
      }
      if (paired?.id === event.pointerId) {
        consume(event);
        if (!(event.buttons & (paired.button === 1 ? 4 : 1))) releasePair(event);
      }
      return;
    }
    if (value.id !== event.pointerId) return;
    consume(event);
    value.point = point(event);
    const previousButtons = value.buttons;
    value.buttons = event.buttons;
    if (!current(value)) {finish(false, true, true); return;}
    if ((event.buttons & 2) && (!value.transformNavigation || !(previousButtons & 2))) {
      suppressMenu = true;
      if (value.transformNavigation) transformCommand('right-click', value);
      else finish(true, true);
      return;
    }
    if (value.transformNavigation && (event.buttons & 1) && !(previousButtons & 1)) {transformCommand('confirm', value); return;}
    const mask = value.button === 1 ? 4 : 1;
    if (!(event.buttons & mask)) {releasePair(event); finish(false, true); return;}
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const dx = event.clientX - value.x, dy = event.clientY - value.y;
    value.x = event.clientX; value.y = event.clientY;
    if (value.mode !== 'orbit' || !value.orbitApplied) port.applied?.(value.mode);
    if (gesture !== value) return;
    if (!current(value)) {finish(false, true, true); return;}
    let changed: boolean;
    if (value.mode === 'orbit') changed = applyOrbit(value, dx, dy);
    else if (value.mode === 'pan') changed = cadPanViewportMouse(value.camera, value.target, dx, dy, value.frame.clientHeight);
    else changed = cadZoomViewportMouse(value.camera, value.target, value.initialCamera, value.startY,
      event.clientY - value.frame.top, value.maximumZoomDistance, value.zoomAnchor);
    if (changed) port.changed();
  }

  function pointerUp(event: PointerEvent) {
    if (!paired || paired.id !== event.pointerId) return;
    consume(event);
    if (gesture) {gesture.buttons = event.buttons; gesture.point = point(event);}
    if (event.button !== paired.button && event.buttons !== 0) return;
    if (gesture) gesture.point = point(event);
    releasePair(event);
    finish(false, true);
  }

  function pointerCancel(event: PointerEvent) {
    if (!paired || paired.id !== event.pointerId) return;
    consume(event); releasePair(event); finish(false, true, true);
  }
  function lostCapture(event: PointerEvent) {
    if (gesture?.id === event.pointerId) finish(false, true, true);
  }
  function keyboard(event: KeyboardEvent) {
    if (!gesture) {
      if (paired?.transformNavigation && event.target === canvas) consume(event);
      return;
    }
    if (event.target !== canvas) {finish(false, true, true); return;}
    if (!current(gesture)) {finish(false, true, true); return;}
    const value = gesture;
    value.point = {...value.point, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey};
    if (value.transformNavigation) {
      if (event.type !== 'keydown') return;
      if (event.key === 'Escape' || event.code === 'Escape') {consume(event); transformCommand('escape', value);}
      else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {consume(event); transformCommand('undo', value);}
      else if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter'
        || (event.code === 'Space' || event.key === ' ') && !port.read().expressionInput) {consume(event); transformCommand('confirm', value);}
      return;
    }
    consume(event);
    if (event.key === 'Escape' || event.code === 'Escape') finish(true, true);
    else if (gesture.mode === 'orbit' && (event.code === 'AltLeft' || event.code === 'AltRight')) {
      const value = gesture;
      value.snapping = event.type === 'keydown';
      if (!value.orbitApplied) port.applied?.('orbit');
      if (gesture !== value) return;
      if (!current(value)) {finish(false, true, true); return;}
      if (applyOrbit(value, 0, 0)) port.changed();
    }
  }
  function focus(event: FocusEvent) {
    if (gesture && event.target !== canvas) finish(false, true, true);
  }
  const interrupt = () => {paired = undefined; finish(false, true, true);};
  const blur = (event: Event) => {if (!(event.target instanceof Node) || event.target === canvas) interrupt();};
  function contextMenu(event: Event) {
    if (suppressMenu && event.target === canvas) {suppressMenu = false; consume(event);}
  }
  function wheel(event: Event) {
    if (!gesture) return;
    if (!current(gesture)) {finish(false, true, true); return;}
    if (event.target === canvas) consume(event);
  }
  const listeners: [string, EventListener][] = [
    ['pointerdown', pointerDown as EventListener], ['pointermove', pointerMove as EventListener],
    ['pointerup', pointerUp as EventListener], ['pointercancel', pointerCancel as EventListener],
    ['lostpointercapture', lostCapture as EventListener], ['keydown', keyboard as EventListener],
    ['keyup', keyboard as EventListener], ['focusin', focus as EventListener],
    ['blur', blur], ['resize', interrupt], ['contextmenu', contextMenu], ['wheel', wheel],
  ];
  for (const [name, listener] of listeners) view.addEventListener(name, listener, {capture: true, passive: false});
  return {
    active: () => Boolean(gesture),
    dragGizmo(down: PointerEvent, move: PointerEvent, mode: CadViewportMouseNavigationMode) {
      if (move.pointerId !== down.pointerId || gesture || paired) return false;
      pointerDown(down, mode);
      if (!gesture) return false;
      pointerMove(move);
      return true;
    },
    handlePointerEvent(event: PointerEvent) {
      if (disposed) return false;
      const owned = paired?.id === event.pointerId;
      if (!owned && (!port.read().transformNavigation || event.target !== canvas
        || event.button !== 1 || !(event.buttons & 4))) return false;
      if (event.type === 'pointerdown') pointerDown(event);
      else if (event.type === 'pointermove') pointerMove(event);
      else if (event.type === 'pointerup') pointerUp(event);
      else if (event.type === 'pointercancel') pointerCancel(event);
      else return false;
      return owned || paired?.id === event.pointerId;
    },
    ownsPointer: (transformNavigationOnly = false) => Boolean(paired && (!transformNavigationOnly || paired.transformNavigation)),
    cancel: (restore = false) => finish(restore, false),
    validate,
    dispose() {
      if (disposed) return;
      disposed = true;
      finish(false, false); paired = undefined; suppressMenu = false;
      for (const [name, listener] of listeners) view.removeEventListener(name, listener, true);
    },
  };
}
