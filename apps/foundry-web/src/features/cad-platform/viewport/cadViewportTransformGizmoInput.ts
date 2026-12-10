import * as THREE from 'three';
import {TransformControls, type TransformControlsMode} from 'three/addons/controls/TransformControls.js';
import type {CadViewportCamera} from './cadViewportCamera';
import type {CadViewportTransformNavigationPoint} from './cadViewportTransformInteraction';

export type CadViewportGizmoAxis = NonNullable<TransformControls['axis']>;
export type CadViewportGizmoPose = Readonly<{
  position: readonly [number, number, number];
  quaternion: readonly [number, number, number, number];
  scale: readonly [number, number, number];
}>;
export type CadViewportGizmoConfig = Readonly<{
  mode: TransformControlsMode;
  space: 'world' | 'local';
  pose: CadViewportGizmoPose;
  size?: number;
}>;
export type CadViewportGizmoInvocation = Readonly<{
  axis: CadViewportGizmoAxis;
  operationAxis: CadViewportGizmoAxis;
  pose: CadViewportGizmoPose;
  point: CadViewportTransformNavigationPoint;
}>;
export type CadViewportGizmoPresentation = Readonly<{
  mode: TransformControlsMode;
  axis: CadViewportGizmoAxis;
  visible: boolean;
}>;
type Terminal = 'confirm' | 'release' | 'escape' | 'right-click' | 'undo';
export type CadViewportGizmoInputPorts = {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  camera(): CadViewportCamera;
  enabled(): boolean;
  active(): boolean;
  navigating(): boolean;
  begin(invocation: CadViewportGizmoInvocation): boolean | CadViewportGizmoPose;
  move(point: CadViewportTransformNavigationPoint): void;
  keyDown(event: KeyboardEvent): boolean;
  keyUp(event: KeyboardEvent): boolean;
  beginConstraintSelection(point: CadViewportTransformNavigationPoint, plane: boolean): boolean;
  endConstraintSelection(point: CadViewportTransformNavigationPoint): boolean;
  terminal(reason: Terminal): 'queued' | 'finished' | 'rejected';
  cancel(reason: string): void;
  navigation(event: PointerEvent): boolean;
  error?(cause: unknown): void;
};
type Instance = {
  controls: TransformControls;
  proxy: THREE.Object3D;
  helper: ReturnType<TransformControls['getHelper']>;
  camera: CadViewportCamera;
};
type Session = {
  pointerId: number;
  key: string;
  camera: CadViewportCamera;
  releaseRequested: boolean;
  selecting: boolean;
  captureHandoff?: number;
};

function copyPose(pose: CadViewportGizmoPose): CadViewportGizmoPose {
  return {position: [...pose.position], quaternion: [...pose.quaternion], scale: [...pose.scale]};
}

function readPose(object: THREE.Object3D): CadViewportGizmoPose {
  return {
    position: object.position.toArray(),
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
  };
}

function validPose(value: unknown): value is CadViewportGizmoPose {
  if (!value || typeof value !== 'object') return false;
  const {position, quaternion, scale} = value as Partial<CadViewportGizmoPose>;
  const dense = (values: unknown, count: number): values is readonly number[] => Array.isArray(values)
    && values.length === count
    && Array.from({length: count}, (_, index) => index).every(index => Object.hasOwn(values, index) && Number.isFinite(values[index]));
  return dense(position, 3) && dense(quaternion, 4) && dense(scale, 3)
    && scale.every(component => component > 0 && component * component > 0 && Number.isFinite(component * component))
    && Math.abs(quaternion.reduce((sum, component) => sum + component * component, 0) - 1) <= 64 * Number.EPSILON;
}

function assignPose(object: THREE.Object3D, pose: CadViewportGizmoPose) {
  object.position.fromArray(pose.position);
  object.quaternion.fromArray(pose.quaternion);
  object.scale.fromArray(pose.scale);
  object.updateMatrixWorld(true);
}

/** Initial Shift on a G/S arrow selects its complementary plane. */
export function cadViewportGizmoOperationAxis(mode: TransformControlsMode, axis: CadViewportGizmoAxis, shift: boolean): CadViewportGizmoAxis {
  if (!shift || mode === 'rotate') return axis;
  if (axis === 'X') return 'YZ';
  if (axis === 'Y') return 'XZ';
  if (axis === 'Z') return 'XY';
  return axis;
}

/** The SDK owns picking and helper geometry. The shared transform session owns all candidate math. */
export function createCadViewportTransformGizmoInput(ports: CadViewportGizmoInputPorts) {
  const {canvas, scene} = ports;
  const view = canvas.ownerDocument.defaultView!;
  let instance: Instance | undefined;
  let configuration: CadViewportGizmoConfig | null = null;
  let configurationKey = '';
  let session: Session | undefined;
  let pendingPresentation: CadViewportGizmoPresentation | undefined;
  let disposed = false;
  let revision = 0;
  let suppressContextUntil = 0;
  const ownedButtons = new Map<number, number>();
  const expectedRelease = new Set<number>();

  const report = (cause: unknown) => {try {ports.error?.(cause);} catch {}};
  const consume = (event: Event) => {event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();};
  const enabled = () => {
    try {return !disposed && ports.enabled();} catch (cause) {report(cause); return false;}
  };
  const point = (event: PointerEvent): CadViewportTransformNavigationPoint | null => Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
    ? {x: event.clientX, y: event.clientY, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey} : null;
  const normalized = (event: PointerEvent, button: number) => {
    const rect = canvas.getBoundingClientRect();
    if (![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) return null;
    const x = (event.clientX - rect.left) / rect.width * 2 - 1;
    const y = 1 - (event.clientY - rect.top) / rect.height * 2;
    return Number.isFinite(x) && Number.isFinite(y) ? {x, y, button} as PointerEvent : null;
  };

  function releaseCapture(id: number) {
    expectedRelease.add(id);
    try {if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);} catch {}
    finally {expectedRelease.delete(id);}
  }

  function retireHelperDrag() {
    const previous = session;
    session = undefined;
    pendingPresentation = undefined;
    if (!previous) return;
    ++revision;
    try {
      instance?.controls.pointerUp(null);
      if (instance && configuration) {
        instance.controls.setMode(configuration.mode);
        instance.controls.setSpace(configuration.space);
        instance.helper.visible = true;
      }
      if (instance && configuration) assignPose(instance.proxy, configuration.pose);
      instance?.helper.updateMatrixWorld(true);
    } catch (cause) {report(cause);}
  }

  function cancel(reason: string) {
    ++revision;
    const active = Boolean(session);
    retireHelperDrag();
    if (active) {
      try {ports.cancel(reason);} catch (cause) {report(cause);}
    }
  }

  function renderPresentation(next: CadViewportGizmoPresentation) {
    if (!instance) return;
    instance.controls.setMode(next.mode);
    instance.controls.axis = next.axis;
    instance.helper.visible = next.visible;
    instance.helper.updateMatrixWorld(true);
  }

  function reconcile() {
    if (session && !ports.active()) retireHelperDrag();
  }

  function terminal(reason: Terminal) {
    if (!session || !ports.active()) {reconcile(); return;}
    try {ports.terminal(reason);} catch (cause) {report(cause); cancel('error');}
    reconcile();
  }

  function retireInstance() {
    const previous = instance;
    instance = undefined;
    if (!previous) return;
    previous.helper.removeFromParent();
    previous.proxy.removeFromParent();
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    previous.helper.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) resources.add(mesh.geometry);
      if (mesh.material) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material);
      }
    });
    try {previous.controls.dispose();} catch (cause) {
      const errors = [cause];
      for (const resource of resources) {
        try {resource.dispose();} catch (error) {errors.push(error);}
      }
      report(new AggregateError(errors, 'Transform gizmo resources could not all retire.'));
    }
  }

  function routeOwned(event: PointerEvent) {
    const previousButtons = ownedButtons.get(event.pointerId) ?? 0;
    ownedButtons.set(event.pointerId, event.buttons);
    const current = session;
    if (current?.pointerId === event.pointerId && event.type === 'pointerdown' && event.target !== canvas) cancel('outside-pointer');
    if (session && (!enabled() || session.key !== configurationKey || session.camera !== ports.camera() && !ports.navigating())) cancel('invalidated');
    if (session && event.pointerId === session.pointerId) {
      // The original release must reach the session before the same event can settle nested MMB.
      if ((previousButtons & 1) && !(event.buttons & 1) && !session.releaseRequested) {
        session.releaseRequested = true;
        terminal('release');
      }
    }
    // A finished source session can still own a retired navigation button pair.
    let navigationHandled = false;
    try {navigationHandled = ports.navigation(event);} catch (cause) {report(cause); cancel('navigation-error');}
    if (navigationHandled && instance) {
      const camera = ports.camera();
      instance.camera = camera;
      instance.controls.camera = camera;
      if (session) session.camera = camera;
      instance.helper.updateMatrixWorld(true);
    }
    if (session?.pointerId === event.pointerId) {
      if (!navigationHandled && !ports.navigating()) {
        if (!enabled() || session.key !== configurationKey || session.camera !== ports.camera()) cancel('invalidated');
        else if ((event.buttons & 2) && !(previousButtons & 2)) {
          suppressContextUntil = Date.now() + 500;
          terminal('right-click');
        } else {
          const next = point(event);
          if (next) {
            try {
              const middleRising = (event.buttons & 4) && !(previousButtons & 4);
              const middleFalling = !(event.buttons & 4) && (previousButtons & 4);
              if (middleRising && !event.altKey && !event.ctrlKey && !event.metaKey) {
                session.selecting = ports.beginConstraintSelection(next, event.shiftKey);
              } else if (middleFalling && session.selecting) {
                session.selecting = false;
                ports.endConstraintSelection(next);
              } else if (event.type === 'pointermove') ports.move(next);
            } catch (cause) {report(cause); cancel('error');}
          } else cancel('invalid-pointer');
        }
      }
    }
    reconcile();
    const continuing = session;
    if ((previousButtons & 4) && !(event.buttons & 4) && (event.buttons & 1)
      && continuing?.pointerId === event.pointerId && !continuing.releaseRequested
      && ports.active() && enabled() && !ports.navigating()
      && continuing.key === configurationKey && continuing.camera === ports.camera() && session === continuing) {
      continuing.captureHandoff = event.buttons;
    }
    consume(event);
    if (event.buttons === 0) {
      if (session?.pointerId === event.pointerId) cancel('released-without-terminal');
      ownedButtons.delete(event.pointerId);
      // Navigation has seen the final event and settled before capture can emit lostpointercapture.
      releaseCapture(event.pointerId);
    }
  }

  function down(event: PointerEvent) {
    if (disposed) return;
    if (session?.pointerId === event.pointerId) session.captureHandoff = undefined;
    if (ownedButtons.has(event.pointerId) && session?.pointerId === event.pointerId && event.target !== canvas) {
      cancel('outside-pointer');
      if (event.button === 0) {
        ownedButtons.delete(event.pointerId);
        releaseCapture(event.pointerId);
      }
      return;
    }
    if (ownedButtons.has(event.pointerId)) {routeOwned(event); return;}
    if (session) {
      if (event.target === canvas) {
        ownedButtons.set(event.pointerId, event.buttons);
        consume(event);
      }
      return;
    }
    if (event.target !== canvas || event.button !== 0 || ownedButtons.size || !configuration || !instance || !enabled()) return;
    const pointer = normalized(event, 0);
    const startPoint = point(event);
    if (!pointer || !startPoint || instance.camera !== ports.camera()) return;
    const live = instance;
    live.helper.updateMatrixWorld(true);
    live.controls.pointerHover(pointer);
    const axis = live.controls.axis;
    if (!axis) return;
    consume(event);
    ownedButtons.set(event.pointerId, event.buttons || 1);
    const startRevision = revision;
    const startKey = configurationKey;
    const pose = readPose(live.proxy);
    let accepted: boolean | CadViewportGizmoPose = false;
    try {
      accepted = ports.begin({axis, operationAxis: cadViewportGizmoOperationAxis(configuration.mode, axis, event.shiftKey), pose: copyPose(pose), point: startPoint});
    } catch (cause) {
      report(cause);
      try {ports.cancel('begin-error');} catch (error) {report(error);}
    }
    if (!accepted) return;
    if (disposed || instance !== live || revision !== startRevision || configurationKey !== startKey || !enabled()) {
      try {ports.cancel('invalidated');} catch (cause) {report(cause);}
      return;
    }
    if (accepted !== true && !validPose(accepted)) {
      try {ports.cancel('invalid-frame');} catch (cause) {report(cause);}
      return;
    }
    if (accepted !== true) assignPose(live.proxy, accepted);
    const camera = ports.camera();
    live.camera = camera;
    live.controls.camera = camera;
    session = {pointerId: event.pointerId, key: configurationKey, camera, releaseRequested: false, selecting: false};
    canvas.focus({preventScroll: true});
    try {canvas.setPointerCapture(event.pointerId);} catch {}
    try {
      live.helper.updateMatrixWorld(true);
      live.controls.axis = axis;
      live.controls.pointerDown(pointer);
      if (pendingPresentation) renderPresentation(pendingPresentation);
    } catch (cause) {report(cause); cancel('error');}
    reconcile();
  }

  function move(event: PointerEvent) {
    if (disposed) return;
    if (session?.pointerId === event.pointerId) session.captureHandoff = undefined;
    if (ownedButtons.has(event.pointerId)) {routeOwned(event); return;}
    if (session || event.target !== canvas || !configuration || !instance || !enabled() || instance.camera !== ports.camera()) return;
    const pointer = normalized(event, 0);
    if (!pointer) return;
    instance.helper.updateMatrixWorld(true);
    instance.controls.pointerHover(pointer);
  }

  function up(event: PointerEvent) {
    if (session?.pointerId === event.pointerId) session.captureHandoff = undefined;
    if (!disposed && ownedButtons.has(event.pointerId)) routeOwned(event);
  }

  function pointerCancel(event: PointerEvent) {
    if (session?.pointerId === event.pointerId) session.captureHandoff = undefined;
    if (!ownedButtons.has(event.pointerId)) return;
    if (session && session.pointerId !== event.pointerId) {
      consume(event);
      ownedButtons.delete(event.pointerId);
      releaseCapture(event.pointerId);
      return;
    }
    cancel('pointer-cancel');
    try {ports.navigation(event);} catch (cause) {report(cause);}
    consume(event);
    ownedButtons.delete(event.pointerId);
    releaseCapture(event.pointerId);
  }

  function lostCapture(event: PointerEvent) {
    if (expectedRelease.has(event.pointerId) || !ownedButtons.has(event.pointerId)) return;
    const current = session;
    if (current && current.pointerId !== event.pointerId) {
      ownedButtons.delete(event.pointerId);
      releaseCapture(event.pointerId);
      return;
    }
    const handoff = current?.captureHandoff;
    if (current) current.captureHandoff = undefined;
    // Chromium may drop capture after a normal mouse-button chord. The known
    // one-shot handoff continues through the same window move/up listeners.
    // A zero mask can precede the real LMB up. Only that later event confirms.
    if (current && handoff !== undefined && !current.releaseRequested
      && ownedButtons.get(event.pointerId) === handoff && (handoff & 1)
      && (event.buttons === handoff || event.buttons === 0)
      && canvas.isConnected && canvas.ownerDocument.activeElement === canvas
      && ports.active() && enabled() && !ports.navigating()
      && current.key === configurationKey && current.camera === ports.camera() && session === current) return;
    cancel('lost-capture');
    try {ports.navigation(event);} catch (cause) {report(cause);}
  }

  function key(event: KeyboardEvent) {
    reconcile();
    if (!session) {
      if (ownedButtons.size && event.target === canvas) consume(event);
      return;
    }
    if (!enabled() || session.key !== configurationKey || session.camera !== ports.camera() && !ports.navigating()) {
      cancel('invalidated');
      consume(event);
      return;
    }
    let handled = false;
    try {handled = event.type === 'keydown' ? ports.keyDown(event) : ports.keyUp(event);} catch (cause) {report(cause); cancel('error');}
    reconcile();
    if (handled || !ports.navigating()) consume(event);
  }

  const blur = () => cancel('blur');
  const focus = (event: FocusEvent) => {if (session && event.target !== canvas) cancel('focus');};
  const context = (event: Event) => {
    if (event.target !== canvas || !session && Date.now() >= suppressContextUntil) return;
    consume(event);
    suppressContextUntil = 0;
  };
  const listeners: [string, EventListener][] = [
    ['pointerdown', down as EventListener], ['pointermove', move as EventListener], ['pointerup', up as EventListener],
    ['pointercancel', pointerCancel as EventListener], ['keydown', key as EventListener], ['keyup', key as EventListener],
    ['focusin', focus as EventListener], ['contextmenu', context],
  ];
  for (const [name, listener] of listeners) view.addEventListener(name, listener, true);
  view.addEventListener('blur', blur);
  canvas.addEventListener('lostpointercapture', lostCapture);

  return {
    update(next: CadViewportGizmoConfig | null) {
      if (disposed) return;
      reconcile();
      const valid = next && ['translate', 'rotate', 'scale'].includes(next.mode)
        && ['world', 'local'].includes(next.space) && validPose(next.pose)
        && (next.size === undefined || Number.isFinite(next.size) && next.size > 0);
      if (!valid || !enabled()) {
        cancel('disabled');
        configuration = null;
        configurationKey = '';
        retireInstance();
        return;
      }
      const camera = ports.camera();
      const key = JSON.stringify([next.mode, next.space, next.pose, next.size ?? 1]);
      if (session && (session.key !== key || session.camera !== camera && !ports.navigating())) cancel('frame-changed');
      configuration = {...next, pose: copyPose(next.pose)};
      configurationKey = key;
      if (!instance) {
        const proxy = new THREE.Object3D();
        proxy.name = 'cad-transform-gizmo-proxy';
        assignPose(proxy, next.pose);
        scene.add(proxy);
        const sink = canvas.ownerDocument.createElement('div');
        let controls: TransformControls | undefined;
        try {
          controls = new TransformControls(camera, sink);
          const helper = controls.getHelper();
          helper.name = 'cad-transform-gizmo';
          scene.add(helper);
          controls.attach(proxy);
          instance = {controls, helper, proxy, camera};
        } catch (cause) {
          proxy.removeFromParent();
          try {controls?.dispose();} catch (error) {report(error);}
          report(cause);
          return;
        }
      }
      instance.camera = camera;
      instance.controls.camera = camera;
      if (session) session.camera = camera;
      else {
        instance.controls.setMode(next.mode);
        instance.controls.setSpace(next.space);
        instance.controls.setSize(next.size ?? 1);
        assignPose(instance.proxy, next.pose);
      }
      instance.helper.updateMatrixWorld(true);
    },
    display(pose: CadViewportGizmoPose) {
      if (disposed || !instance || !validPose(pose)) return false;
      assignPose(instance.proxy, pose);
      instance.helper.updateMatrixWorld(true);
      return true;
    },
    presentation(next: CadViewportGizmoPresentation) {
      if (disposed || !instance || !ports.active() || !['translate', 'rotate', 'scale'].includes(next.mode)
        || !['X', 'Y', 'Z', 'XY', 'YZ', 'XZ', 'XYZ', 'E', 'XYZE'].includes(next.axis) || typeof next.visible !== 'boolean') return false;
      pendingPresentation = {...next};
      if (session) renderPresentation(next);
      return true;
    },
    active: () => Boolean(session && ports.active()),
    ownsPointer: (id?: number) => id === undefined ? ownedButtons.size > 0 : ownedButtons.has(id),
    cancel,
    dispose() {
      if (disposed) return;
      cancel('dispose');
      disposed = true;
      for (const [name, listener] of listeners) view.removeEventListener(name, listener, true);
      view.removeEventListener('blur', blur);
      canvas.removeEventListener('lostpointercapture', lostCapture);
      for (const id of ownedButtons.keys()) releaseCapture(id);
      ownedButtons.clear();
      configuration = null;
      retireInstance();
    },
  };
}
