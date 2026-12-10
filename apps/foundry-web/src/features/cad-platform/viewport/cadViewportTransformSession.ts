import {
  cadRebaseTransformNavigationInput,
  cadTransformNavigationView,
  type CadTransformNavigationInput,
  type CadTransformNavigationView,
} from './cadTransformNavigationRebase';
import {cadTransformGizmoFrame} from '../modeling/cadTransformGizmoGesture';
import {
  cadNearestTransformConstraintAxis,
  cadTransformPointerWorldDelta,
  cadProjectTransformTranslation,
  cadTransformConstraintRotationSign,
  type CadTransformProjectionAxes,
} from './cadViewportTransformProjection';
import {
  cadCreateTransformAnglePointer,
  cadMoveTransformAnglePointer,
  cadReadTransformAnglePointer,
  cadCreateTransformSpringPointer,
  cadMoveTransformSpringPointer,
  cadReadTransformSpringPointer,
  cadMoveTransformVirtualPointer,
  type CadTransformAnglePointer,
  type CadTransformSpringPointer,
  type CadTransformVirtualPointer,
} from './cadTransformPointerTrajectory';
import {cadGridPlane, cadGridScale} from './cadViewportGrid';
import {
  cadCaptureTransformModeNumeric,
  cadSwitchTransformModeNumeric,
  cadReadTransformModeNumeric,
  cadEditTransformModeNumeric,
  type CadTransformModeNumeric,
} from './cadTransformModeNumeric';
import {
  cadCreateTransformScaleInput,
  cadEditTransformScaleInput,
  cadReadTransformScaleInput,
  type CadTransformScaleInput,
} from './cadTransformScaleInput';
import {cadObjectTrackballMotion} from '../modeling/cadObjectTrackballMotion';
import {cadCreateTransformRotationInput,cadSetRotationInputMode,cadRotationInputFallback,cadRotationInputSnapEnabled,cadReadTransformRotationInput,cadEditTransformRotationInput,type CadTransformRotationInput,type CadRotationAngles} from './cadTransformRotationInput';
import {cadTransformGestureFeedback} from '../modeling/cadTransformGestureFeedback';
import {cadSnapshotTransformGuideContext,type CadTransformGuideContext} from '../modeling/cadTransformGuideContext';
import {cadValid3dCursorRotation,type Cad3dCursorPosition,type Cad3dCursorRotation} from '../modeling/cad3dCursor';
import {cadResolveTransformReferences,cadSnapshotTransformReferences,type CadTransformReferences} from '../modeling/cadTransformReferences';
import {cadEvaluateObjectGroupGesture} from '../modeling/cadObjectGroupGesture';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import {cadEvaluateNativeObjectGesture} from '../modeling/cadEvaluateNativeObjectGesture';
import type {CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import {cadCreateTransformTranslationInput,cadEditTransformTranslationInput,cadReadTransformTranslationInput,type CadTransformTranslationInput} from './cadTransformTranslationInput';
import * as THREE from "three";
import { cadCameraSpan, type CadViewportCamera } from "./cadViewportCamera";
import { cadCopyTransform, cadCycleTransformConstraint, cadTransformDelta, cadTransformMatrix, cadTransformConstraintOrientation, 
  cadValidTransform, cadSnapTransformIncrement, cadEvaluateTransform, cadIdentityTransform, type CadObjectTransform, type CadTransformConstraint, type CadTransformKind, type CadTransformMotion } from "../modeling/cadObjectTransform";

export type CadViewportTransformFinishReason = 'confirm'|'escape'|'right-click'|'blur'|'context'|'pointer-cancel'|'dispose'|'replaced'|'outside-pointer'|'undo'|'cancel';
export type CadViewportTransformState = {
    selectingConstraint?: 'axis'|'plane';
    numericTransferred?: boolean;
    translationSnap?: boolean;
    translationSnapStep?: number;
    translationValues?: readonly [number, number, number];
    scaleSnap?: boolean;
    scaleInput?: readonly {
      axis: 'x'|'y'|'z';
      display: string;
      active: boolean;
    }[];
    scaleFactors?: readonly [number, number, number];
    rotationMode?: 'trackball';
    numericFull?: boolean;
    rotationSnap?: boolean;
    trackballAngles?: readonly [
        number,
        number
    ];
    trackballInput?: readonly {
        display: string;
        active: boolean;
    }[];
    guideContext?: CadTransformGuideContext;
    inputMethod?: 'gizmo';
    duplicate?: boolean;
    pending?: boolean;
    kind: CadTransformKind;
    constraint: CadTransformConstraint;
    numeric: string;
    componentSpace?: CadTransformOrientation;
    translationInput?: readonly {
        axis: 'x' | 'y' | 'z';
        display: string;
        active: boolean;
    }[];
    valid: boolean;
    transform: CadObjectTransform;
    objectCount?: number;
    displayValue?: string;
    reason?: 'shear' | 'invalid' | 'numeric';
    pivotMode?: CadObjectGroupPivotMode;
};
export type CadViewportEditing = {
  enabled: boolean;
  id: string;
  activeId?: string;
  context?: string;
  commitContext?: string;
  orientation?: CadTransformOrientation;
  cursorRotation?: Cad3dCursorRotation;
  cursorPosition?: Cad3dCursorPosition;
  pivotMode?: CadObjectGroupPivotMode;
  references?: CadTransformReferences;
  guideContext?: CadTransformGuideContext;
  transform?: CadObjectTransform;
  onCommit?: (id: string, value: CadObjectTransform) => void | boolean | Promise<boolean>;
};
export type CadViewportTransformEvaluation={transform:CadObjectTransform;valid:boolean;matrix?:THREE.Matrix4;changed?:boolean;reason?:'shear'|'invalid'};
export type CadViewportTransformNavigationPoint = Readonly<{
  x: number;
  y: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
}>;
export type CadViewportTransformNavigationFinish = 'escape'|'right-click'|'confirm'|'undo';
export type CadViewportTransformTerminalReason = 'confirm'|'release'|'escape'|'right-click'|'undo';
export type CadViewportTransformTerminalResult = 'queued'|'finished'|'rejected';
export type CadViewportTransformKey = Pick<KeyboardEvent,
  'code'|'key'|'repeat'|'shiftKey'|'ctrlKey'|'altKey'|'metaKey'>;
export type CadViewportTransformStartSeed = Readonly<{
  point: CadViewportTransformNavigationPoint;
  constraint: CadTransformConstraint;
  inputMethod: 'gizmo';
}>;

type NavigationPause = {
  terminal?: CadViewportTransformTerminalReason;
  camera: CadViewportCamera;
  target: THREE.Vector3;
  rect: DOMRect;

  resuming?: boolean;
  view: CadTransformNavigationView;
  angle: CadTransformAnglePointer | null;
  spring: CadTransformSpringPointer | null;
  virtual: CadTransformNavigationInput;
};

export type CadViewportTransformSessionOptions = {
  inputOwner?: 'canvas'|'external';
  pendingFeedback?: boolean;
  error?: (cause: unknown) => void;
  initialPointer?: Readonly<{x: number; y: number}>;
  canvas: HTMLCanvasElement; camera: () => CadViewportCamera; target: () => THREE.Vector3;
  editing: () => CadViewportEditing; preview: (id?: string, matrix?: THREE.Matrix4) => void;
  navigation: (enabled: boolean) => void; state: (state: CadViewportTransformState | null) => void;
  evaluate?:(kind:CadTransformKind,original:CadObjectTransform,motion:CadTransformMotion)=>CadViewportTransformEvaluation;
  onFinish?:(reason:CadViewportTransformFinishReason)=>void;
  cancelOnUndo?:boolean;
};

/** Modal operations never write while moving. The owner commits one explicit parameter change. */
export function createCadViewportTransformSession(options: CadViewportTransformSessionOptions) {
  const { canvas } = options;
  let pointer: { x: number; y: number } | null = options.initialPointer ? {x: options.initialPointer.x, y: options.initialPointer.y} : null;
  let middlePair: {id: number; buttons: number} | undefined;
  let suppressContextUntil = 0;
  let settling = false;
  let lastState: CadViewportTransformState | null = null;
  let disposed = false, pendingCommit: {context: string | undefined} | null = null;
  // Group gesture context includes UI constraints; pending writes belong to the document scope.
  const commitContext = (editing: CadViewportEditing) => editing.commitContext ?? editing.context;
  const validatePending = (editing: CadViewportEditing) => {
    if (pendingCommit && pendingCommit.context !== commitContext(editing)) {
      pendingCommit = null;
      if (options.pendingFeedback) publishState(null);
    }
  };
  type Session = {
    inputMethod?: 'gizmo';
    navigation?: NavigationPause;
    anglePointer: CadTransformAnglePointer | null;
    springPointer: CadTransformSpringPointer | null;
    virtualPointer: CadTransformVirtualPointer;
    trajectoryValid: boolean;
    trackballNavigationFactor: number;
    selecting?: {plane: boolean; orientation: CadTransformOrientation};
    guideContext: CadTransformGuideContext | undefined;
    references?: CadTransformReferences;
    referenceKey: string;
    activeId: string;
    pivotMode: CadObjectGroupPivotMode;
    cursorPosition?: Cad3dCursorPosition;
    orientation: CadTransformOrientation;
    cursorRotation?: Cad3dCursorRotation;
    id: string;
    context?: string;
    kind: CadTransformKind;
    modeNumeric?: CadTransformModeNumeric;
    original: CadObjectTransform;
    x: number;
    y: number;
    motionX: number;
    motionY: number;
    rotation: CadTransformRotationInput;
    launch: readonly [number, number];
    trackballAngles?: CadRotationAngles;
    constraint: CadTransformConstraint;
    translation: CadTransformTranslationInput;
    scale: CadTransformScaleInput;
    scaleSnap: boolean;
    translationSnap: boolean;
    translationSnapBaseStep: number;
    precise: boolean;
    snap: boolean;
    current: CadObjectTransform;
    valid: boolean;
    changed?: boolean;
  };
  let session: Session | null = null;
  let finishingSession: Session | null = null;
  const matchesOriginal = (editing: CadViewportEditing, current: NonNullable<typeof session>) =>
    editing.enabled && editing.id === current.id && editing.context===current.context && (editing.orientation??'global')===current.orientation
    && JSON.stringify([editing.references,editing.activeId??editing.id,editing.pivotMode??'median',editing.cursorPosition,editing.guideContext])===current.referenceKey
    && (current.orientation !== 'cursor' || cadValid3dCursorRotation(editing.cursorRotation)
      && JSON.stringify(editing.cursorRotation) === JSON.stringify(current.cursorRotation))
    && JSON.stringify(cadCopyTransform(editing.transform)) === JSON.stringify(current.original);
  const publishState = (state: CadViewportTransformState | null) => {
    if (state && !state.pending) lastState = state;
    options.state(state);
  };
  const finish = (commit: boolean, reason: CadViewportTransformFinishReason = commit ? 'confirm' : 'cancel') => {
    const current = session;
    if (!current || settling) return;
    const editing = options.editing();
    const changed = current.changed ?? JSON.stringify(current.current) !== JSON.stringify(current.original);
    const token = commit && current.valid && changed && matchesOriginal(editing, current) && editing.onCommit
      ? {context: commitContext(editing)} : null;
    settling = true;
    finishingSession = current;
    pendingCommit = token;
    session = null;
    let dispatched = false;
    const release = () => {
      if (!token || pendingCommit !== token) return false;
      const currentOwner = !disposed && commitContext(options.editing()) === token.context;
      pendingCommit = null;
      if (options.pendingFeedback && currentOwner) publishState(null);
      return currentOwner;
    };
    try {
      options.preview();
      if (disposed && reason !== 'dispose') return;
      options.navigation(true);
      if (disposed && reason !== 'dispose') return;
      publishState(null);
      if (disposed && reason !== 'dispose') return;
      options.onFinish?.(reason);
      if (disposed && reason !== 'dispose') return;
      const latest = options.editing();
      if (!token || pendingCommit !== token || !matchesOriginal(latest, current)
        || commitContext(latest) !== token.context || !editing.onCommit) return;
      if (options.pendingFeedback && lastState) publishState({...lastState, pending: true});
      if (disposed || pendingCommit !== token || !matchesOriginal(options.editing(), current)) return;
      dispatched = true;
      const receipt = editing.onCommit(current.id, cadCopyTransform(current.current));
      if (receipt && typeof receipt === 'object') {
        void Promise.resolve(receipt).then(release, cause => {
          if (!release()) return;
          try {
            options.error?.(cause);
          } catch {
            // Reporter failure cannot retain a receipt latch.
          }
        });
      } else {
        release();
      }
    } catch (cause) {
      release();
      throw cause;
    } finally {
      try {
        if (!dispatched && pendingCommit === token) release();
      } finally {
        finishingSession = null;
        settling = false;
      }
    }
  };
  const requestTerminal = (reason: CadViewportTransformTerminalReason): CadViewportTransformTerminalResult => {
    const current = session;
    if (disposed || settling || !current) return 'rejected';
    if (!matchesOriginal(options.editing(), current)) {finish(false, 'context'); return 'finished';}
    if (current.navigation) {
      // Esc/Undo first belong to the navigation owner, which closes/restores the
      // view before calling endNavigation with the corresponding reason.
      if (reason === 'escape' || reason === 'undo') return 'rejected';
      current.navigation.terminal = reason;
      return 'queued';
    }
    if (reason === 'confirm' && !current.valid) return 'rejected';
    const confirm = reason === 'confirm' || reason === 'release' && current.valid;
    finish(confirm, reason === 'release' ? confirm ? 'confirm' : 'cancel' : reason);
    return 'finished';
  };
  const captureTranslationSnapStep = () => {
    const camera = options.camera();
    const target = options.target();
    camera.updateWorldMatrix(true, false);
    return cadGridScale(camera, target, Math.max(canvas.clientHeight, 1), cadGridPlane(camera, target)).unit;
  };
  const operationFrame = (current: NonNullable<typeof session>, orientation: CadTransformOrientation) => {
    const context = current.guideContext;
    if (!context) return null;
    const frame = cadTransformGizmoFrame({...context, orientation});
    if (!frame) return null;
    const matrix = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(...frame.quaternion));
    const axes = [0, 1, 2].map(index => new THREE.Vector3().setFromMatrixColumn(matrix, index).toArray()) as unknown as CadTransformProjectionAxes;
    return {pivot: frame.position, axes};
  };
  const pointerRotationSign = (current: NonNullable<typeof session>): 1|-1|null => {
    if (!current.constraint || current.rotation.mode === 'trackball') return 1;
    const orientation = cadTransformConstraintOrientation(current.constraint);
    const frame = operationFrame(current, orientation);
    if (!frame) return null;
    const index = 'xyz'.indexOf(current.constraint.axis);
    let axis = frame.axes[index]!;
    const members = current.guideContext?.members;
    if (orientation === 'local' && members && members.length > 1) {
      axis = new THREE.Vector3().setFromMatrixColumn(cadTransformMatrix(members[0]!.transform), index).normalize().toArray() as [number, number, number];
    }
    const camera = current.navigation && !current.navigation.resuming ? current.navigation.camera : options.camera();
    camera.updateWorldMatrix(true, false);
    return cadTransformConstraintRotationSign({camera, pivot: frame.pivot, axis});
  };
  const pointerRotationDegrees = (current: NonNullable<typeof session>, motion: CadTransformMotion, snap: boolean) => {
    const raw = current.anglePointer && cadReadTransformAnglePointer(current.anglePointer);
    const sign = current.constraint ? pointerRotationSign(current) : 1;
    if (!current.trajectoryValid || raw === null || sign === null) return NaN;
    // Ordinary modal rotation supplies the source VIEW axis in screenMotion.
    // Constrained rotation additionally applies its source pointer sign.
    const degrees = THREE.MathUtils.radToDeg(raw) * sign;
    return snap ? cadSnapTransformIncrement(degrees, current.precise ? 1 : 5) : degrees;
  };
  const screenMotion = (current: NonNullable<typeof session>): CadTransformMotion => {
    const paused = current.navigation && !current.navigation.resuming ? current.navigation : undefined;
    const camera = paused?.camera ?? options.camera();
    camera.updateMatrixWorld(true);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const target = paused?.target ?? options.target();
    const normal = current.kind === 'rotate' && current.rotation.mode === 'rotate' && !current.constraint
      ? new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).normalize().negate()
      : camera.position.clone().sub(target).normalize();
    const constraint = current.kind === 'rotate' && current.rotation.mode === 'trackball' ? null : current.constraint;
    let translationDelta: readonly [number, number, number] | undefined;
    if (current.kind === 'translate') {
      const frame = operationFrame(current, constraint ? cadTransformConstraintOrientation(constraint) : current.orientation);
      const rect = paused?.rect ?? canvas.getBoundingClientRect();
      const delta = frame && cadTransformPointerWorldDelta({camera, pivot: frame.pivot, width: rect.width, height: rect.height, deltaCSS: [current.motionX, current.motionY]});
      translationDelta = delta && frame
        ? cadProjectTransformTranslation({camera, ...frame, constraint, delta}) ?? [NaN, NaN, NaN]
        : [NaN, NaN, NaN];
    }
    return {
      ...(translationDelta ? {translationDelta} : {}),
      horizontal: current.motionX,
      vertical: current.motionY,
      ...(current.kind === 'scale' ? {numeric: current.trajectoryValid && current.springPointer
        ? cadReadTransformSpringPointer(current.springPointer) ?? NaN : NaN} : {}),
      unitsPerPixel: cadCameraSpan(camera, target) / Math.max(canvas.clientHeight, 1),
      right: right.toArray() as [number, number, number],
      up: up.toArray() as [number, number, number],
      normal: normal.toArray() as [number, number, number],
      constraint,
      componentSpace: current.kind === 'translate' && !constraint ? 'global' : current.orientation,
      cursorRotation: current.cursorRotation,
      snap: current.kind === 'translate' ? (current.modeNumeric?.snapSticky ?? current.translationSnap) !== current.snap : current.snap,
      ...(current.kind === 'translate' ? {translationSnapStep: current.translationSnapBaseStep / (current.precise ? 10 : 1)} : {}),
    };
  };
  const rotationFallback = (current: NonNullable<typeof session>, motion: CadTransformMotion) => {
    if (current.rotation.mode === 'rotate') {
      const degrees = pointerRotationDegrees(current, motion, cadRotationInputSnapEnabled(current.rotation, current.snap));
      return Number.isFinite(degrees) ? [THREE.MathUtils.degToRad(degrees), 0] as const : null;
    }
    let angles: CadRotationAngles = [0, 0];
    if (current.rotation.mode === 'trackball') {
      if (!current.trajectoryValid) return null;
      angles = [
        current.virtualPointer.accumulated[1] * .01 * current.trackballNavigationFactor,
        current.virtualPointer.accumulated[0] * .01 * current.trackballNavigationFactor,
      ];
    }
    const sign = pointerRotationSign(current);
    return sign === null ? null : cadRotationInputFallback(current.rotation, motion, angles, current.snap, current.precise, sign);
  };
  const modeFallback = (current: NonNullable<typeof session>, motion: CadTransformMotion): readonly [number, number, number] => {
    if (current.kind === 'rotate') {
      const angles = rotationFallback(current, motion);
      return [angles?.[0] ?? NaN, angles?.[1] ?? NaN, 0];
    }
    const marker = cadEvaluateTransform(current.kind, cadIdentityTransform(), {...motion, snap: false});
    return current.kind === 'scale' ? marker.scale : marker.location;
  };
  const synchronizeNumeric = (current: NonNullable<typeof session>) => {
    const shared = current.modeNumeric;
    if (!shared) return;
    current.rotation = {
      ...current.rotation, mode: shared.rotationMode,
      slots: [shared.slots[0], shared.slots[1]],
      active: (shared.active % (shared.rotationMode === 'rotate' ? 1 : 2)) as 0|1,
      full: shared.full, snapSticky: shared.snapSticky,
    };
    current.translation = {components: shared.slots, active: shared.active};
    current.scale = {components: shared.slots, active: shared.active, componentMode: shared.componentMode};
    current.scaleSnap = shared.snapSticky;
    current.translationSnap = shared.snapSticky;
  };
  const evaluate = () => {
    const current = session;
    if (!current) return;
    if (!matchesOriginal(options.editing(), current)) { finish(false, 'context'); return; }
    if (current.navigation && !current.navigation.resuming) return;
    let motion = screenMotion(current);
    let translationInput = current.kind === 'translate' ? cadReadTransformTranslationInput(current.translation, current.constraint) : undefined;
    let scaleInput = current.kind === 'scale' ? cadReadTransformScaleInput(current.scale, current.constraint) : undefined;
    let numericValid = translationInput?.valid ?? scaleInput?.valid ?? true;
    let numericDisplay = translationInput?.display ?? scaleInput?.display ?? '';
    let rotationState: Pick<CadViewportTransformState, 'rotationMode'|'numericFull'|'rotationSnap'|'trackballInput'|'trackballAngles'> = {};
    let trackballDisplay: string | undefined;
    let rotationMotionValid = true;
    let numericTransferred = false;
    if (current.modeNumeric) {
      const read = cadReadTransformModeNumeric(current.modeNumeric, current.constraint, modeFallback(current, motion));
      current.modeNumeric = read.state;
      numericValid = read.valid;
      numericDisplay = read.display;
      numericTransferred = read.transferred;
      const snap = current.modeNumeric.snapSticky !== current.snap;
      if (current.kind === 'rotate') {
        const fallback = read.values;
        rotationState = {numericFull: current.modeNumeric.full, rotationSnap: snap};
        if (current.rotation.mode === 'trackball') {
          const adapted = read.valid ? cadObjectTrackballMotion(motion, [fallback[0], fallback[1]]) : null;
          rotationMotionValid = adapted !== null;
          if (adapted) {
            motion = adapted.motion;
            current.trackballAngles = adapted.displayDegrees;
          }
          rotationState = {...rotationState, rotationMode: 'trackball', trackballInput: read.fields.map(field => ({display: field.display, active: field.active})), trackballAngles: current.trackballAngles};
          if (current.trackballAngles) trackballDisplay = current.trackballAngles.map(String).join(' / ');
        } else {
          motion = {...motion, numeric: read.numericDegrees ?? pointerRotationDegrees(current, motion, snap), snap};
        }
      } else if (current.kind === 'translate') {
        translationInput = {...translationInput!, active: read.active, valid: read.valid, values: read.values, translationInput: read.fields, display: read.display};
        motion = {...motion, snap, numeric: undefined, ...(read.active ? {numericTranslation: read.values} : {})};
      } else {
        scaleInput = {...scaleInput!, active: read.active, valid: read.valid, values: read.values, scaleInput: read.fields, display: read.display};
        const excludedAxis = 'xyz'.indexOf(current.constraint?.axis ?? 'x');
        const scalarAxis = current.constraint?.plane ? (excludedAxis === 0 ? 1 : 0) : excludedAxis;
        let numeric = read.active && !current.modeNumeric.componentMode ? read.values[scalarAxis] : motion.numeric;
        if (!read.active && snap) {
          const raw = cadEvaluateTransform('scale', cadIdentityTransform(), {...motion, snap: false}).scale;
          const excluded = 'xyz'.indexOf(current.constraint?.axis ?? 'x');
          const selected = current.constraint?.plane ? (excluded + 1) % 3 : excluded;
          const interval = current.precise ? .01 : .1;
          numeric = cadSnapTransformIncrement(raw[selected]!, interval);
        }
        motion = {...motion, numeric, snap,
          ...(read.active && current.modeNumeric.componentMode ? {numericScale: read.values, ...(!current.constraint ? {componentSpace: 'global' as const} : {})} : {}),
        };
      }
    } else if (current.kind === 'rotate') {
      const fallback = rotationFallback(current, motion);
      const read = cadReadTransformRotationInput(current.rotation, fallback ?? [NaN, NaN]);
      current.rotation = read.input;
      numericValid = read.valid;
      numericDisplay = read.active ? read.display : '';
      const snap = cadRotationInputSnapEnabled(current.rotation, current.snap);
      rotationState = {numericFull: current.rotation.full, rotationSnap: snap};
      if (current.rotation.mode === 'trackball') {
        const adapted = fallback && read.valid && read.anglesRadians ? cadObjectTrackballMotion(motion, read.anglesRadians) : null;
        rotationMotionValid = adapted !== null;
        if (adapted) {
          motion = adapted.motion;
          current.trackballAngles = adapted.displayDegrees;
        }
        rotationState = {...rotationState, rotationMode: 'trackball', trackballInput: read.fields.map(field => ({display: field.display, active: field.active})), trackballAngles: current.trackballAngles};
        if (current.trackballAngles) trackballDisplay = current.trackballAngles.map(value => String(value)).join(' / ');
      } else {
        motion = {...motion, numeric: read.numericDegrees ?? pointerRotationDegrees(current, motion, snap), snap};
        rotationMotionValid = fallback !== null;
      }
    } else if (scaleInput) {
      const snap = current.scaleSnap !== current.snap;
      let numeric = scaleInput.active ? scaleInput.scalarValue : motion.numeric;
      if (!scaleInput.active && snap) {
        const raw = cadEvaluateTransform('scale', cadIdentityTransform(), {...motion, snap: false}).scale;
        const axis = current.constraint ? 'xyz'.indexOf(current.constraint.axis) : 0;
        const selectedAxis = current.constraint?.plane ? (axis + 1) % 3 : axis;
        const interval = current.precise ? .01 : .1;
        numeric = cadSnapTransformIncrement(raw[selectedAxis]!, interval);
      }
      motion = {
        ...motion,
        snap,
        numeric,
        ...(scaleInput.active && scaleInput.componentMode && !current.constraint ? {componentSpace: 'global' as const} : {}),
        ...(scaleInput.active && scaleInput.componentMode ? {numericScale: scaleInput.values} : {}),
      };
    } else {
      motion = {...motion, numeric: undefined, ...(translationInput?.active ? {numericTranslation: translationInput.values} : {})};
    }
    const groupResult = rotationMotionValid && current.references !== undefined && !options.evaluate
      ? cadEvaluateObjectGroupGesture([{id: current.id, transform: current.original}], current.activeId, current.pivotMode, current.kind, motion, current.cursorPosition, current.references) : undefined;
    let evaluated: CadViewportTransformEvaluation;
    if (!rotationMotionValid) {
      evaluated = {transform: cadCopyTransform(current.current), valid: false};
    } else if (groupResult) {
      evaluated = groupResult.valid
        ? {transform: groupResult.items[0]!.nextTransform, matrix: groupResult.previews[0]!.matrix, valid: true, changed: groupResult.changed}
        : {transform: cadCopyTransform(current.original), valid: false, reason: groupResult.reason};
    } else {
      evaluated = options.evaluate?.(current.kind, current.original, motion) ?? cadEvaluateNativeObjectGesture(current.kind, current.original, motion);
    }
    current.current = evaluated.transform;
    current.changed = evaluated.changed;
    const finiteVirtual = [current.current.location, current.current.rotation, current.current.scale].every(vector => Array.isArray(vector) && vector.length === 3 && vector.every(Number.isFinite));
    current.valid = numericValid && evaluated.valid && finiteVirtual && rotationMotionValid;
    if (current.valid) options.preview(current.id, evaluated.matrix ?? cadTransformDelta(current.original, current.current));
    const displayValue = trackballDisplay ?? groupResult?.displayValue ?? cadTransformGestureFeedback(current.kind, current.original, motion);
    const constraint = current.kind === 'rotate' && current.rotation.mode === 'trackball' ? null : current.constraint;
    publishState({
      ...(constraint && current.guideContext ? {guideContext: current.guideContext} : {}),
      ...(current.selecting ? {selectingConstraint: current.selecting.plane ? 'plane' as const : 'axis' as const} : {}),
      ...(current.inputMethod ? {inputMethod: current.inputMethod} : {}),
      kind: current.kind, constraint, numeric: numericDisplay, displayValue,
      ...(current.modeNumeric ? {numericTransferred} : {}),
      ...(current.kind === 'translate' ? {translationSnap: motion.snap, translationSnapStep: motion.translationSnapStep} : {}),
      ...(translationInput ? {translationInput: translationInput.translationInput} : {}),
      ...(current.modeNumeric && translationInput?.active ? {translationValues: translationInput.values} : {}),
      ...(scaleInput ? {scaleSnap: motion.snap} : {}),
      ...(scaleInput?.componentMode ? {
        scaleInput: scaleInput.scaleInput,
        scaleFactors: scaleInput.active ? scaleInput.values : cadEvaluateTransform('scale', cadIdentityTransform(), motion).scale,
      } : {}),
      ...rotationState, valid: current.valid,
      ...(!numericValid ? {reason: 'numeric' as const} : !current.valid && evaluated.reason ? {reason: evaluated.reason} : {}),
      ...(!constraint && (translationInput?.active || scaleInput?.active && scaleInput.componentMode) ? {componentSpace: motion.componentSpace} : {}),
      transform: cadCopyTransform(current.current),
    });
  };
  const start = (kind: CadTransformKind, rotationMode?: 'trackball', seed?: CadViewportTransformStartSeed) => {
    if (disposed || settling || middlePair || rotationMode !== undefined && (rotationMode !== 'trackball' || kind !== 'rotate')) return false;
    const editing = options.editing();
    validatePending(editing);
    if (pendingCommit) return false;
    if (!editing.enabled || !editing.id || !editing.onCommit
      || editing.orientation === 'cursor' && !cadValid3dCursorRotation(editing.cursorRotation)) return false;
    if (session) finish(false,'replaced');
    if (settling || disposed || pendingCommit) return false;
    const rect = canvas.getBoundingClientRect(), origin = seed?.point ?? pointer ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    if (![origin.x, origin.y].every(Number.isFinite)) return false;
    const original = cadCopyTransform(editing.transform);
    const activeId=editing.activeId??editing.id,pivotMode=editing.pivotMode??'median';
    const resolved=editing.references===undefined?undefined:cadResolveTransformReferences([{id:editing.id,transform:original}],activeId,editing.references);
    if(resolved===null)return false;
    const references=resolved?cadSnapshotTransformReferences(resolved):undefined;
    const cursorPosition=editing.cursorPosition?[...editing.cursorPosition] as Cad3dCursorPosition:undefined;
    const cursorRotation = editing.orientation === 'cursor' && cadValid3dCursorRotation(editing.cursorRotation)
      ? Object.freeze([...editing.cursorRotation]) as Cad3dCursorRotation : undefined;
    const guideContext = editing.guideContext ? cadSnapshotTransformGuideContext(editing.guideContext) : cadValidTransform(original) ? cadSnapshotTransformGuideContext({
      members: [{id: editing.id, transform: original}], activeId,
      pivotMode: references === undefined ? 'active' : pivotMode,
      references, cursorPosition, cursorRotation,
    }) : undefined;
    session = {
      inputMethod: seed?.inputMethod,
      references, activeId, pivotMode, cursorPosition,
      referenceKey: JSON.stringify([editing.references, activeId, pivotMode, editing.cursorPosition, editing.guideContext]),
      guideContext,
      orientation: editing.orientation ?? 'global',
      cursorRotation,
      id: editing.id,
      context: editing.context,
      original,
      current: cadCopyTransform(original),
      valid: true,
      anglePointer: null,
      springPointer: null,
      virtualPointer: {previous: [0, 0], accumulated: [0, 0]},
      trajectoryValid: true,
      trackballNavigationFactor: 1,
      kind,
      rotation: cadSetRotationInputMode(cadCreateTransformRotationInput(), rotationMode ?? 'rotate'),
      launch: [origin.x, origin.y],
      x: origin.x,
      y: origin.y,
      motionX: 0,
      motionY: 0,
      constraint: seed?.constraint ? {...seed.constraint} : null,
      translation: cadCreateTransformTranslationInput(),
      scale: cadCreateTransformScaleInput(),
      scaleSnap: false,
      translationSnap: false,
      translationSnapBaseStep: captureTranslationSnapStep(),
      precise: false,
      snap: seed?.point.ctrlKey ?? false,
    };
    initializeTrajectory(session);
    if (!matchesOriginal(options.editing(), session)) {finish(false, 'context'); return false;}
    canvas.focus({ preventScroll: true }); options.navigation(false); evaluate(); return true;
  };
  const navigationView = (current: NonNullable<typeof session>) => {
    const frame = operationFrame(current, current.orientation);
    if (!frame) return null;
    const camera = options.camera();
    camera.updateWorldMatrix(true, false);
    const rect = canvas.getBoundingClientRect();
    const view = cadTransformNavigationView(camera, frame.pivot, rect.width, rect.height);
    return view ? {view, rect} : null;
  };
  const localPointer = (current: NonNullable<typeof session>): readonly [number, number] => {
    const rect = current.navigation && !current.navigation.resuming ? current.navigation.rect : canvas.getBoundingClientRect();
    return [current.x - rect.left, current.y - rect.top];
  };
  const initializeTrajectory = (current: NonNullable<typeof session>) => {
    const capture = current.navigation
      ? {view: current.navigation.view, rect: current.navigation.rect} : navigationView(current);
    if (!capture) {current.trajectoryValid = false; return;}
    const launch = [current.launch[0] - capture.rect.left,
      current.launch[1] - capture.rect.top] as const;
    const point = localPointer(current);
    if (current.kind === 'rotate' && current.rotation.mode === 'rotate') {
      const angle = cadCreateTransformAnglePointer(launch, capture.view.center, capture.rect.height);
      current.anglePointer = angle && cadMoveTransformAnglePointer(angle, point, current.precise);
      current.trajectoryValid = current.anglePointer !== null;
    } else if (current.kind === 'scale') {
      const spring = cadCreateTransformSpringPointer(launch, capture.view.center, capture.rect.height, current.virtualPointer);
      current.springPointer = spring && cadMoveTransformSpringPointer(spring, point, current.precise);
      current.trajectoryValid = current.springPointer !== null;
      if (current.springPointer) current.virtualPointer = {
        previous: current.springPointer.virtualPrevious, accumulated: current.springPointer.virtualAccumulated,
      };
    } else moveTrajectory(current, current.precise);
    if (current.navigation) {
      current.navigation.angle = current.anglePointer;
      current.navigation.spring = current.springPointer;
      current.navigation.virtual = {...current.navigation.virtual, factor: current.trackballNavigationFactor,
        virtualPrevious: current.virtualPointer.previous, virtualAccumulated: current.virtualPointer.accumulated};
    }
  };
  const moveTrajectory = (current: NonNullable<typeof session>, precise: boolean) => {
    const point = localPointer(current);
    if (current.kind === 'rotate' && current.rotation.mode === 'rotate') {
      current.anglePointer = current.anglePointer && cadMoveTransformAnglePointer(current.anglePointer, point, precise);
      current.trajectoryValid = current.anglePointer !== null;
    } else if (current.kind === 'scale') {
      current.springPointer = current.springPointer && cadMoveTransformSpringPointer(current.springPointer, point, precise);
      current.trajectoryValid = current.springPointer !== null;
      if (current.springPointer) current.virtualPointer = {
        previous: current.springPointer.virtualPrevious, accumulated: current.springPointer.virtualAccumulated,
      };
    } else {
      const offset = [current.x - current.launch[0], current.y - current.launch[1]] as const;
      const weight = precise ? current.kind === 'rotate' ? 1 / 30 : .1 : 1;
      const virtual = cadMoveTransformVirtualPointer(current.virtualPointer, offset, weight);
      current.trajectoryValid = virtual !== null;
      if (virtual) {
        current.virtualPointer = virtual;
        if (current.kind === 'translate') {
          current.motionX = virtual.accumulated[0];
          current.motionY = virtual.accumulated[1];
        }
      }
    }
  };
  const captureNavigationPause = (current: NonNullable<typeof session>, capture: NonNullable<ReturnType<typeof navigationView>>, reset: boolean): NavigationPause => {
    const {rect, view} = capture;
    const launch = [current.launch[0] - rect.left, current.launch[1] - rect.top] as const;
    const angle = current.anglePointer && (reset
      ? cadCreateTransformAnglePointer(launch, view.center, rect.height) : current.anglePointer);
    const spring = current.springPointer && (reset
      ? {...current.springPointer, virtualPrevious: [0, 0] as const, virtualAccumulated: [0, 0] as const}
      : current.springPointer);
    const resetVirtual = reset && (current.kind !== 'rotate' || current.rotation.mode === 'trackball');
    const virtual: CadTransformNavigationInput = {
      launch, center: view.center, factor: current.trackballNavigationFactor,
      virtualPrevious: resetVirtual ? [0, 0] : current.virtualPointer.previous,
      virtualAccumulated: resetVirtual ? [0, 0] : current.virtualPointer.accumulated,
    };
    const originalCamera = options.camera();
    const camera = originalCamera.clone() as CadViewportCamera;
    camera.matrix.copy(originalCamera.matrixWorld);
    camera.matrixWorld.copy(originalCamera.matrixWorld);
    camera.matrixWorldInverse.copy(originalCamera.matrixWorldInverse);
    camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
    camera.matrixAutoUpdate = false;
    return {view, rect, camera, target: options.target().clone(), angle, spring, virtual};
  };
  const beginNavigation = (_point?: CadViewportTransformNavigationPoint): boolean => {
    const current = session;
    if (disposed || !current || current.navigation || middlePair) return false;
    if (!matchesOriginal(options.editing(), current)) { finish(false, 'context'); return false; }
    const capture = navigationView(current);
    if (!capture) return false;
    current.navigation = captureNavigationPause(current, capture, current.precise);
    // Blender clears active precision when navigation begins. Typed slots and
    // sticky snapping remain untouched, and no preview is changed while paused.
    current.precise = false;
    return true;
  };
  const endNavigation = (point: CadViewportTransformNavigationPoint, reason?: CadViewportTransformNavigationFinish): boolean => {
    const current = session, pause = current?.navigation;
    if (disposed || !current || !pause || pause.resuming) return false;
    if (!matchesOriginal(options.editing(), current)) { finish(false, 'context'); return false; }
    if (reason === 'escape' || reason === 'undo') {
      current.navigation = undefined;
      finish(false, reason);
      return true;
    }
    if (reason) pause.terminal = reason;
    const capture = navigationView(current);
    if (!capture || !Number.isFinite(point.x) || !Number.isFinite(point.y)) { finish(false, 'context'); return false; }
    const {view, rect} = capture;
    const nextView = {center: view.center, zoomRatio: pause.view.zoom / view.zoom};
    const ordinaryAngle = current.kind === 'rotate' && current.rotation.mode === 'rotate';
    const input = ordinaryAngle
      ? {...pause.virtual, virtualPrevious: undefined, virtualAccumulated: undefined} : pause.virtual;
    const rebased = cadRebaseTransformNavigationInput(input, nextView);
    // INPUT_ANGLE bypasses the common virtual accumulator. Navigation updates
    // its center/previous point while preserving virtual history for a later G/S.
    const virtual = rebased && ordinaryAngle ? {...rebased,
      virtualPrevious: pause.virtual.virtualPrevious, virtualAccumulated: pause.virtual.virtualAccumulated,
    } : rebased;
    if (!virtual?.virtualPrevious || !virtual.virtualAccumulated) {finish(false, 'context'); return false;}
    const local = [point.x - rect.left, point.y - rect.top] as const;
    const physical = local.map((value, index) => value - virtual.launch[index]!) as [number, number];
    current.launch = [virtual.launch[0] + rect.left, virtual.launch[1] + rect.top];
    current.virtualPointer = {previous: virtual.virtualPrevious, accumulated: virtual.virtualAccumulated};
    if (current.kind === 'rotate' && current.rotation.mode === 'rotate' && pause.angle) {
      const rebased = cadRebaseTransformNavigationInput(pause.angle, nextView);
      current.anglePointer = rebased?.anglePrevious ? cadMoveTransformAnglePointer({
        ...pause.angle, ...rebased, anglePrevious: rebased.anglePrevious,
      }, local) : null;
      current.trajectoryValid = current.anglePointer !== null;
    } else if (current.kind === 'scale' && pause.spring) {
      const rebased = cadRebaseTransformNavigationInput(pause.spring, nextView);
      current.springPointer = rebased?.virtualPrevious && rebased.virtualAccumulated
        ? cadMoveTransformSpringPointer({...pause.spring, ...rebased,
          virtualPrevious: rebased.virtualPrevious, virtualAccumulated: rebased.virtualAccumulated,
          regionHeight: rect.height,
        }, local) : null;
      current.trajectoryValid = current.springPointer !== null;
      if (current.springPointer) current.virtualPointer = {
        previous: current.springPointer.virtualPrevious, accumulated: current.springPointer.virtualAccumulated,
      };
    } else {
      const nextVirtual = cadMoveTransformVirtualPointer(current.virtualPointer, physical);
      current.trajectoryValid = nextVirtual !== null;
      if (nextVirtual) current.virtualPointer = nextVirtual;
    }
    current.motionX = current.virtualPointer.accumulated[0];
    current.motionY = current.virtualPointer.accumulated[1];
    current.x = point.x;
    current.y = point.y;
    pointer = {x: point.x, y: point.y};
    current.trackballNavigationFactor = virtual.factor;
    current.translationSnapBaseStep = captureTranslationSnapStep();
    current.snap = point.ctrlKey ?? current.snap;
    pause.resuming = true;
    evaluate();
    if (session !== current) return false;
    const terminal = pause.terminal;
    if (terminal) {
      if (terminal === 'confirm' && !current.valid) {
        current.navigation = reason === 'confirm' ? captureNavigationPause(current, capture, false) : undefined;
        return false;
      }
      const confirm = terminal === 'confirm' || terminal === 'release' && current.valid;
      finish(confirm, terminal === 'release' ? confirm ? 'confirm' : 'cancel' : terminal);
      return true;
    }
    current.navigation = undefined;
    return true;
  };
  const stop = (event: Event) => { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); };
  const updateKeyModifiers = (current: NonNullable<typeof session>, event: CadViewportTransformKey) => {
    if (current.inputMethod !== 'gizmo') current.precise = event.shiftKey;
    else if (!current.navigation && ['ShiftLeft', 'ShiftRight'].includes(event.code)) current.precise = event.shiftKey;
    current.snap = event.ctrlKey;
  };
  const applyKeyDown = (event: CadViewportTransformKey) => {
    if (!session) return;
    if (event.code === "Escape") { requestTerminal('escape'); return; }
    if ((options.cancelOnUndo || session.inputMethod === 'gizmo') && (event.ctrlKey || event.metaKey) && event.code === 'KeyZ') { requestTerminal('undo'); return; }
    const numericKey = event.code === 'NumpadSubtract' ? '-' : event.code === 'NumpadDivide' ? '/' : event.code === 'Equal' && event.ctrlKey ? '=' : event.key;
    if (session.modeNumeric) {
      updateKeyModifiers(session, event);
      const edited = cadEditTransformModeNumeric(session.modeNumeric, numericKey, session.constraint, modeFallback(session, screenMotion(session)), session.rotation, event);
      if (edited.handled) {
        session.modeNumeric = edited.state;
        synchronizeNumeric(session);
        evaluate();
        return;
      }
    }
    const nextKind = ({KeyG: 'translate', KeyR: 'rotate', KeyS: 'scale'} as const)[event.code as 'KeyG'|'KeyR'|'KeyS'];
    const capturesText = session.kind === 'rotate' && (session.modeNumeric?.full ?? session.rotation.full);
    if (nextKind && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && !capturesText) {
      if (event.repeat) return;
      if (nextKind !== session.kind || session.modeNumeric && nextKind === 'rotate') {
        const shared = session.modeNumeric ?? {
          ...cadCaptureTransformModeNumeric(session.kind, session.rotation, session.translation, session.scale),
          snapSticky: session.kind === 'translate' ? session.translationSnap : session.kind === 'scale' ? session.scaleSnap : session.rotation.snapSticky,
        };
        const nextRotation = nextKind === session.kind && session.rotation.mode === 'rotate' ? 'trackball' : 'rotate';
        session.modeNumeric = cadSwitchTransformModeNumeric(shared, nextKind, nextRotation);
        session.kind = nextKind;
        if (nextKind === 'rotate' && nextRotation === 'trackball') session.trackballNavigationFactor = 1;
        synchronizeNumeric(session);
        initializeTrajectory(session);
        if (session.kind === 'rotate' && session.rotation.mode === 'trackball') session.selecting = undefined;
        session.current = cadCopyTransform(session.original);
        session.changed = false;
        const switching = session;
        options.preview();
        if (session !== switching) return;
        evaluate();
        return;
      }
      if (nextKind !== 'rotate') return;
    }
    if (session.kind === 'rotate') {
      updateKeyModifiers(session, event);
      const key = event.code === 'NumpadSubtract' ? '-' : event.code === 'NumpadDivide' ? '/' : event.code === 'Equal' && event.ctrlKey ? '=' : event.key;
      const fallback = rotationFallback(session, screenMotion(session));
      const edited = cadEditTransformRotationInput(session.rotation, key, fallback ?? [NaN, NaN], event);
      if (edited.handled) {
        session.rotation = edited.input;
        evaluate();
        return;
      }
      if (event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (!event.repeat) {
          session.rotation = cadSetRotationInputMode(session.rotation, session.rotation.mode === 'rotate' ? 'trackball' : 'rotate');
          if (session.rotation.mode === 'trackball') {session.selecting = undefined;session.trackballNavigationFactor = 1;}
          initializeTrajectory(session);
        }
        evaluate();
        return;
      }
    }
    if (event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space") {
      if (event.code === "Space" && event.repeat) return;
      requestTerminal('confirm');
      return;
    }
    if (session.kind === 'rotate' && session.rotation.mode === 'trackball') {
      evaluate();
      return;
    }
    const axis = ({ KeyX: "x", KeyY: "y", KeyZ: "z" } as const)[event.code as "KeyX" | "KeyY" | "KeyZ"];
    if (event.code === 'KeyC' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      if (event.repeat) return;
      session.selecting = undefined;
      session.constraint = null;
    } else if (axis) {
      if(event.repeat)return;
      session.selecting = undefined;
      session.constraint = cadCycleTransformConstraint(session.constraint, axis, session.kind !== "rotate" && event.shiftKey, session.orientation);
    } else if (session.kind === 'translate' && event.code === 'Tab' && !event.altKey && !event.metaKey) {
      if (event.shiftKey && !event.ctrlKey) {
        if (!event.repeat) session.translationSnap = !session.translationSnap;
      } else {
        session.translation = cadEditTransformTranslationInput(session.translation, 'Tab', session.constraint, event.repeat, event.ctrlKey);
      }
    } else if (session.kind === 'scale' && event.code === 'Tab' && !event.altKey && !event.metaKey) {
      if (event.shiftKey && !event.ctrlKey) {
        if (!event.repeat) session.scaleSnap = !session.scaleSnap;
      } else {
        session.scale = cadEditTransformScaleInput(session.scale, 'Tab', session.constraint, event.repeat, event.ctrlKey);
      }
    } else if(event.code==='Backspace'){
      if(session.kind==='translate')session.translation=cadEditTransformTranslationInput(session.translation,'Backspace',session.constraint,event.repeat);
      else if(session.kind==='scale')session.scale=cadEditTransformScaleInput(session.scale,'Backspace',session.constraint,event.repeat);
    }
    else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      const key=event.code==='Backspace'?'Backspace':event.code==='NumpadSubtract'?'-':event.code==='NumpadDivide'?'/':event.key;
      if(session.kind==='translate')session.translation=cadEditTransformTranslationInput(session.translation,key,session.constraint,event.repeat);
      else if(session.kind==='scale')session.scale=cadEditTransformScaleInput(session.scale,key,session.constraint,event.repeat);
    }
    updateKeyModifiers(session, event); evaluate();
  };
  const keyDown = (event: CadViewportTransformKey): boolean => {
    if (disposed || !session) return false;
    if (session.navigation && (event.code === 'Escape' || (event.ctrlKey || event.metaKey) && event.code === 'KeyZ')) return false;
    if (session.navigation && ['ShiftLeft', 'ShiftRight'].includes(event.code)) return true;
    applyKeyDown(event);
    return true;
  };
  const keydown = (event: KeyboardEvent) => {
    if (!session) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) return;
      const kind = ({KeyG: 'translate', KeyR: 'rotate', KeyS: 'scale'} as const)[event.code as 'KeyG'|'KeyR'|'KeyS'];
      if (kind && start(kind)) stop(event);
      return;
    }
    if (keyDown(event)) stop(event);
  };
  const keyUp = (event: CadViewportTransformKey): boolean => {
    if (disposed || !session) return false;
    if (session.navigation && ['ShiftLeft', 'ShiftRight'].includes(event.code)) return true;
    updateKeyModifiers(session, event);
    evaluate();
    return true;
  };
  const keyup = (event: KeyboardEvent) => {
    if (keyUp(event)) stop(event);
  };
  const recordPoint = (point: CadViewportTransformNavigationPoint) => {
    pointer = {x: point.x, y: point.y};
    if (session) {
      session.x = point.x;
      session.y = point.y;
      const precise = session.inputMethod === 'gizmo' ? session.precise : point.shiftKey ?? false;
      moveTrajectory(session, precise);
      session.precise = precise;
      session.snap = point.ctrlKey ?? false;
    }
  };
  const recordPointer = (event: PointerEvent) => {
    if (!session && event.target !== canvas) return;
    recordPoint({x: event.clientX, y: event.clientY, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey});
  };
  const movePointer = (point: CadViewportTransformNavigationPoint): boolean => {
    if (disposed || !session || session.navigation) return false;
    recordPoint(point);
    if (session?.selecting) selectConstraint(session);
    evaluate();
    return true;
  };
  const selectConstraint = (current: NonNullable<typeof session>) => {
    const selecting = current.selecting;
    if (!selecting) return;
    const frame = operationFrame(current, selecting.orientation);
    const camera = options.camera();
    camera.updateWorldMatrix(true, false);
    const rect = canvas.getBoundingClientRect();
    const axis = frame && cadNearestTransformConstraintAxis({
      camera, ...frame, width: rect.width, height: rect.height,
      launch: [current.launch[0] - rect.left, current.launch[1] - rect.top],
      current: [current.x - rect.left, current.y - rect.top],
    });
    if (axis) current.constraint = {axis, plane: selecting.plane, local: selecting.orientation === 'local',
      ...(selecting.orientation === 'cursor' ? {orientation: 'cursor' as const} : {})};
  };
  const releaseMiddlePair = () => {
    const pair = middlePair;
    if (!pair) return;
    middlePair = undefined;
    try { if (canvas.hasPointerCapture(pair.id)) canvas.releasePointerCapture(pair.id); } catch { /* Window listeners retain the terminal event. */ }
    if (!session && !disposed) options.navigation(true);
  };
  const startConstraintSelection = (current: NonNullable<typeof session>, plane: boolean) => {
    const oldConstraint = current.constraint;
    current.selecting = {
      plane,
      orientation: current.orientation,
    };
    current.constraint = null;
    if (!oldConstraint) selectConstraint(current);
  };
  const beginConstraintSelection = (point: CadViewportTransformNavigationPoint, plane: boolean): boolean => {
    const current = session;
    if (disposed || !current || current.navigation || current.kind === 'rotate' && current.rotation.mode === 'trackball'
      || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    if (!matchesOriginal(options.editing(), current)) {finish(false, 'context'); return false;}
    recordPoint(point);
    startConstraintSelection(current, plane);
    evaluate();
    return session === current;
  };
  const endConstraintSelection = (point: CadViewportTransformNavigationPoint): boolean => {
    const current = session;
    if (disposed || !current || current.navigation) return false;
    current.selecting = undefined;
    recordPoint(point);
    evaluate();
    return session === current;
  };
  const beginMiddle = (event: PointerEvent) => {
    const current = session;
    if (!current || event.target !== canvas || event.altKey || event.ctrlKey || event.metaKey
      || current.kind === 'rotate' && current.rotation.mode === 'trackball'
      || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
    if (!matchesOriginal(options.editing(), current)) { finish(false, 'context'); return false; }
    stop(event);
    recordPointer(event);
    middlePair = {id: event.pointerId, buttons: event.buttons};
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Window capture also covers outside release. */ }
    startConstraintSelection(current, event.shiftKey);
    evaluate();
    return true;
  };
  const move = (event: PointerEvent) => {
    if (session?.navigation) return;
    if (!middlePair && event.button === 1 && (event.buttons & 4) && beginMiddle(event)) return;
    const pair = middlePair;
    if (pair) {
      if (event.pointerId !== pair.id) return;
      stop(event);
      const previousButtons = pair.buttons;
      pair.buttons = event.buttons;
      if (session && (event.buttons & 2) && !(previousButtons & 2)) {
        suppressContextUntil = Date.now() + 500;
        finish(false, 'right-click');
      } else if (session && (event.buttons & 1) && !(previousButtons & 1)) {
        if (session.valid) finish(true);
      }
    }
    recordPointer(event);
    if (session?.selecting) selectConstraint(session);
    if (pair && !(event.buttons & 4) && session) session.selecting = undefined;
    evaluate();
    if (pair && event.buttons === 0) releaseMiddlePair();
  };
  const down = (event: PointerEvent) => {
    if (session?.navigation) return;
    if (middlePair) {
      if (event.pointerId !== middlePair.id) return;
      stop(event);
      middlePair.buttons = event.buttons;
      if (event.button === 2) { suppressContextUntil = Date.now() + 500; finish(false, 'right-click'); }
      else if (event.button === 0 && session?.valid) finish(true);
      return;
    }
    if (event.button === 1 && beginMiddle(event)) return;
    if (!session) return;
    // Editor chrome cancels the operation before its own normal action runs.
    if (event.target !== canvas) { finish(false, 'outside-pointer'); return; }
    if (event.button === 0) { stop(event); if (session.valid) finish(true); }
    else if (event.button === 2) { stop(event); suppressContextUntil = Date.now() + 500; finish(false, 'right-click'); }
  };
  const up = (event: PointerEvent) => {
    if (!middlePair || event.pointerId !== middlePair.id) return;
    stop(event);
    middlePair.buttons = event.buttons;
    if (session) {
      recordPointer(event);
      if (event.button === 1 || !(event.buttons & 4)) session.selecting = undefined;
      evaluate();
    }
    if (event.buttons === 0) releaseMiddlePair();
  };
  const blur = (event: Event) => {
    finish(false, 'blur');
    // Element focus changes retain a held pair; window deactivation can lose its release.
    if (!(event.target instanceof Node)) releaseMiddlePair();
  };
  const context = (event: Event) => { if (session || middlePair || Date.now() < suppressContextUntil) { stop(event); suppressContextUntil = 0; finish(false,'right-click'); } };
  const pointerCancel = (event: PointerEvent) => {
    if (!middlePair && event.target !== canvas) return;
    if (middlePair && event.pointerId !== middlePair.id) return;
    if (middlePair) stop(event);
    finish(false, 'pointer-cancel');
    releaseMiddlePair();
  };
  const lostCapture = (event: PointerEvent) => {
    if (middlePair?.id === event.pointerId) { finish(false, 'pointer-cancel'); releaseMiddlePair(); }
  };
  return {
    input: {up, lostCapture, keydown, keyup, move, down, blur, context, pointerCancel},
    start,
    movePointer,
    keyDown,
    keyUp,
    requestTerminal,
    beginConstraintSelection,
    endConstraintSelection,
    expressionInput: () => Boolean(session?.kind === 'rotate' && (session.modeNumeric?.full ?? session.rotation.full)),
    beginNavigation,
    endNavigation,
    navigating: () => Boolean(session?.navigation || finishingSession?.navigation),
    ownsPointer: () => Boolean(middlePair),
    cancel: (reason: CadViewportTransformFinishReason = 'cancel') => finish(false, reason),
    validate() {
      if (disposed || !session && !pendingCommit) return;
      const editing = options.editing();
      validatePending(editing);
      if (session && !matchesOriginal(editing, session)) finish(false, 'context');
    },
    active: () => Boolean(session || finishingSession),
    pending() {
      if (disposed || !pendingCommit) return false;
      validatePending(options.editing());
      return pendingCommit !== null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const pending = pendingCommit !== null;
      pendingCommit = null;
      try {
        finish(false, 'dispose');
        if (pending && options.pendingFeedback) publishState(null);
      } finally {
        releaseMiddlePair();
      }
    },
  };
}
