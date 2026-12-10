import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';
import type {CadViewportRelativeDirection} from './cadViewportRelativeAxis';
import type {CadViewportAbsoluteDirection} from './cadViewportAbsoluteAxis';
import {createCadViewportPointerQuery} from './cadViewportPointerQuery';

export interface CadViewportInitialAxisPorts {
  readonly canvas: HTMLCanvasElement;
  readonly camera: () => CadViewportCamera;
  readonly target: () => THREE.Vector3;
  readonly read: () => {enabled: boolean; initialAxisMode?: 'relative' | 'absolute'; context: readonly unknown[]};
  readonly prepare: () => void;
  readonly relative: (direction: CadViewportRelativeDirection) => void;
  readonly absolute?: (direction: CadViewportAbsoluteDirection) => void;
  readonly queryCenter: (clientX: number, clientY: number, signal: AbortSignal) => Promise<THREE.Vector3 | null>;
  readonly centered: (point: THREE.Vector3) => void;
  readonly started: () => void;
  readonly settled: () => void;
  readonly error?: (cause: unknown) => void;
}

type Work = {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly snapshot: readonly unknown[];
  phase: 'press' | 'query';
  clickEligible: boolean;
  crossed: boolean;
};

const same = (first: readonly unknown[], second: readonly unknown[]) =>
  first.length === second.length && first.every((value, index) => Object.is(value, second[index]));
const altOnly = (event: PointerEvent) => event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey;
const consume = (event: Event) => {event.preventDefault(); event.stopImmediatePropagation();};

function direction(dx: number, dy: number): CadViewportAbsoluteDirection {
  // Blender window coordinates are Y-up. DOM client coordinates are Y-down.
  const octant = Math.round(4 * Math.atan2(-dy, dx) / Math.PI);
  if (octant === 0) return 'east';
  if (octant === 2) return 'north';
  if (octant === -2) return 'south';
  if (octant === 1) return 'north-east';
  if (octant === 3) return 'north-west';
  if (octant === -1) return 'south-east';
  if (octant === -3) return 'south-west';
  return 'west';
}

/** Arbitrates initial Alt+MMB click/drag. Accepted axis operations have no modal rollback. */
export function createCadViewportInitialAxisInput(port: CadViewportInitialAxisPorts) {
  const {canvas} = port;
  const view = canvas.ownerDocument.defaultView!;
  let work: Work | undefined;
  let starting: readonly unknown[] | undefined;
  let paired: number | undefined;
  let revision = 0;
  let disposed = false;

  function snapshot(): readonly unknown[] {
    const read = port.read();
    const camera = port.camera();
    const target = port.target();
    const rect = canvas.getBoundingClientRect();
    camera.updateWorldMatrix(true, false);
    return [read.enabled, read.initialAxisMode ?? 'relative', read.context.length, ...read.context, camera, target,
      ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements,
      camera.up.x, camera.up.y, camera.up.z, target.x, target.y, target.z,
      rect.left, rect.top, rect.width, rect.height, canvas.clientWidth, canvas.clientHeight];
  }

  const query = createCadViewportPointerQuery<THREE.Vector3 | null>({
    canvas,
    context: snapshot,
    error: cause => port.error?.(cause),
  });

  function current(value: Work) {
    return !disposed && work === value && same(value.snapshot, snapshot());
  }

  function releaseCapture(id: number) {
    try {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    } catch { /* Window capture listeners retain ownership of the paired release. */ }
  }

  function finish(notify: boolean) {
    const wasStarting = starting !== undefined;
    revision++;
    starting = undefined;
    const value = work;
    if (!value) return wasStarting;
    // Revoke authority before abort/capture callbacks can reenter this input.
    work = undefined;
    canvas.removeAttribute('data-initial-axis-active');
    try {query.cancel();} finally {
      releaseCapture(value.id);
      if (notify && !disposed) port.settled();
    }
    return true;
  }

  function validate() {
    if (work && !current(work)) finish(true);
    query.validate();
    if (starting) {
      const read = port.read();
      if (!read.enabled || !same(starting, read.context)) {
        starting = undefined;
        revision++;
      }
    }
  }

  function execute(value: Work, apply: () => void) {
    if (!current(value)) {finish(true); return;}
    work = undefined;
    canvas.removeAttribute('data-initial-axis-active');
    try {apply();} finally {
      releaseCapture(value.id);
      if (!disposed) port.settled();
    }
  }

  function pointerDown(event: PointerEvent) {
    if (disposed) return;
    if (paired === event.pointerId) {
      consume(event);
      if (work) finish(true);
      return;
    }
    if (work) {
      finish(true);
      // A new pointer intent supersedes a pending center query and follows its normal route.
    }
    if (paired !== undefined || event.target !== canvas || event.button !== 1 || !altOnly(event)
      || event.pointerType && event.pointerType !== 'mouse'
      || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const read = port.read();
    if (!read.enabled) return;
    const initialAxisMode = read.initialAxisMode ?? 'relative';
    const context = [...read.context];
    const ticket = ++revision;
    starting = context;
    paired = event.pointerId;
    consume(event);
    const permitted = () => {
      const next = port.read();
      return !disposed && revision === ticket && next.enabled
        && (next.initialAxisMode ?? 'relative') === initialAxisMode && same(context, next.context);
    };
    try {
      canvas.focus({preventScroll: true});
      if (!permitted()) return;
      port.prepare();
      if (!permitted()) return;
      const rect = canvas.getBoundingClientRect();
      if (![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) return;
      const value: Work = {id: event.pointerId, x: event.clientX, y: event.clientY,
        snapshot: snapshot(), phase: 'press', clickEligible: true, crossed: false};
      work = value;
      canvas.setAttribute('data-initial-axis-active', 'press');
      try {canvas.setPointerCapture(value.id);} catch { /* Window listeners cover capture failure. */ }
      if (!current(value)) {finish(true); return;}
      port.started();
      if (work === value && !current(value)) finish(true);
    } finally {starting = undefined;}
  }

  function pointerMove(event: PointerEvent) {
    if (paired !== event.pointerId) return;
    consume(event);
    const value = work;
    if (!value || value.phase !== 'press') return;
    if (!current(value)) {finish(true); return;}
    if (!(event.buttons & 4)) {paired = undefined; finish(true); return;}
    if (event.buttons & 3) {finish(true); return;}
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {finish(true); return;}
    const dx = event.clientX - value.x;
    const dy = event.clientY - value.y;
    if (Math.abs(dx) <= 3 && Math.abs(dy) <= 3) return;
    value.crossed = true;
    value.clickEligible = false;
    const axis = direction(dx, dy);
    if (port.read().initialAxisMode === 'absolute') {
      if (port.absolute && axis !== 'south-west' && axis !== 'south-east') {
        execute(value, () => port.absolute!(axis));
      }
    } else if (axis === 'north' || axis === 'south' || axis === 'east' || axis === 'west') {
      execute(value, () => port.relative(axis));
    }
  }

  function pointerUp(event: PointerEvent) {
    if (paired !== event.pointerId) return;
    consume(event);
    if (event.button !== 1 && (event.buttons & 4)) return;
    paired = undefined;
    const value = work;
    if (!value || value.phase !== 'press') return;
    if (!current(value)) {finish(true); return;}
    const rect = canvas.getBoundingClientRect();
    if (event.target !== canvas || event.button !== 1 || !altOnly(event) || !value.clickEligible || value.crossed
      || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
      || Math.abs(event.clientX - value.x) > 3 || Math.abs(event.clientY - value.y) > 3
      || event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom) {finish(true); return;}
    value.phase = 'query';
    canvas.setAttribute('data-initial-axis-active', 'query');
    releaseCapture(value.id);
    if (!current(value)) {finish(true); return;}
    query.start(signal => {
      signal.addEventListener('abort', () => {if (work === value) finish(true);}, {once: true});
      return port.queryCenter(value.x, value.y, signal);
    }, point => {
      if (!current(value)) {finish(true); return;}
      if (point && ![point.x, point.y, point.z].every(Number.isFinite)) {
        finish(true);
        port.error?.(new Error('Center query returned a non-finite point.'));
        return;
      }
      execute(value, () => {if (point) port.centered(point.clone());});
    });
  }

  function pointerCancel(event: PointerEvent) {
    if (paired !== event.pointerId) return;
    consume(event);
    paired = undefined;
    finish(true);
  }

  function lostCapture(event: PointerEvent) {
    if (work?.phase === 'press' && work.id === event.pointerId) finish(true);
  }

  function keyboard(event: KeyboardEvent) {
    if (!work) return;
    if (!current(work) || event.target !== canvas) {finish(true); return;}
    if (event.type === 'keydown' && !event.repeat) {
      finish(true);
      return;
    }
    if (event.type === 'keyup' && work.phase === 'press') work.clickEligible = false;
  }

  function focus(event: FocusEvent) {
    if (work && event.target !== canvas) finish(true);
  }
  function blur(event: Event) {
    if (!(event.target instanceof Node) || event.target === canvas) {
      paired = undefined;
      finish(true);
    }
  }
  const resize = () => {if (work && !current(work)) finish(true);};
  const wheel = () => {if (work) finish(true);};
  const listeners: [string, EventListener][] = [
    ['pointerdown', pointerDown as EventListener], ['pointermove', pointerMove as EventListener],
    ['pointerup', pointerUp as EventListener], ['pointercancel', pointerCancel as EventListener],
    ['lostpointercapture', lostCapture as EventListener], ['keydown', keyboard as EventListener],
    ['keyup', keyboard as EventListener], ['focusin', focus as EventListener], ['blur', blur],
    ['resize', resize], ['wheel', wheel],
  ];
  const ownedListeners = listeners.map(([name, listener]) => {
    const guarded: EventListener = event => {
      try {listener(event);} catch (cause) {
        try {finish(true);} finally {port.error?.(cause);}
      }
    };
    view.addEventListener(name, guarded, {capture: true, passive: false});
    return [name, guarded] as const;
  });

  return {
    active: () => Boolean(work || starting),
    ownsPointer: () => paired !== undefined,
    cancel: () => finish(false),
    validate,
    dispose() {
      if (disposed) return;
      disposed = true;
      finish(false);
      paired = undefined;
      query.dispose();
      for (const [name, listener] of ownedListeners) view.removeEventListener(name, listener, true);
    },
  };
}
