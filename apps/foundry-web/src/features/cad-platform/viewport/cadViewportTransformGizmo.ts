import * as THREE from 'three';
import {cadCopyTransform, type CadTransformConstraint, type CadTransformKind} from '../modeling/cadObjectTransform';
import type {CadObjectGroupMember, CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';
import type {CadObjectGroupGesturePreview} from '../modeling/cadObjectGroupGesture';
import type {Cad3dCursorPosition, Cad3dCursorRotation} from '../modeling/cad3dCursor';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import {cadTransformGizmoFrame, type CadTransformGizmoPose} from '../modeling/cadTransformGizmoGesture';
import {
  cadResolveTransformReferences, cadSnapshotTransformReferences, type CadTransformReferences,
} from '../modeling/cadTransformReferences';
import {createCadViewportTransformGizmoInput, type CadViewportGizmoAxis} from './cadViewportTransformGizmoInput';
import {createCadViewportGroupTransformInteraction} from './cadViewportGroupTransformInteraction';
import type {CadViewportCamera} from './cadViewportCamera';
import type {
  CadViewportTransformFinishReason, CadViewportTransformNavigationFinish,
  CadViewportTransformNavigationPoint, CadViewportTransformState,
  CadViewportTransformTerminalReason,
} from './cadViewportTransformInteraction';

export interface CadViewportTransformGizmoEditing {
  enabled: boolean;
  kind: CadTransformKind | null;
  owner?: unknown;
  context: readonly unknown[];
  members: readonly CadObjectGroupMember[];
  activeId: string;
  references?: CadTransformReferences;
  displayReferences?: CadTransformReferences;
  pivotMode: CadObjectGroupPivotMode;
  orientation: CadTransformOrientation;
  cursorPosition?: Cad3dCursorPosition;
  cursorRotation?: Cad3dCursorRotation;
  onCommit?: (items: readonly CadObjectGroupTransformItem[]) => void | boolean | Promise<boolean>;
}

export interface CadViewportTransformGizmoPorts {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  camera(): CadViewportCamera;
  target?(): THREE.Vector3;
  read(): CadViewportTransformGizmoEditing;
  prepare(): void;
  navigation(enabled: boolean): void;
  navigationInput?(event: PointerEvent): boolean;
  preview(previews?: readonly CadObjectGroupGesturePreview[]): void;
  state(state: CadViewportTransformState | null): void;
  error?(cause: unknown): void;
}

type Definition = {
  editing: CadViewportTransformGizmoEditing & {references: CadTransformReferences};
  context: readonly unknown[];
  signature: string;
  pose: CadTransformGizmoPose;
  gesturePose: CadTransformGizmoPose;
};
type View = {camera: CadViewportCamera; signature: string; layout: string};
type Operation = Definition & {view: View};

function constraintFor(axis: CadViewportGizmoAxis, orientation: CadTransformOrientation): CadTransformConstraint {
  if (axis === 'XYZ' || axis === 'E' || axis === 'XYZE') return null;
  const plane = axis.length === 2;
  const excluded = plane ? ['X', 'Y', 'Z'].find(value => !axis.includes(value)) : axis;
  if (!excluded || !['X', 'Y', 'Z'].includes(excluded)) return null;
  return {
    axis: excluded.toLowerCase() as 'x' | 'y' | 'z', plane, local: orientation === 'local',
    ...(orientation === 'cursor' ? {orientation: 'cursor' as const} : {}),
  };
}

function finishReason(reason: string): CadViewportTransformFinishReason {
  const reasons: readonly CadViewportTransformFinishReason[] = [
    'confirm', 'escape', 'right-click', 'blur', 'context', 'pointer-cancel',
    'dispose', 'replaced', 'outside-pointer', 'undo', 'cancel',
  ];
  return reasons.find(value => value === reason) ?? 'cancel';
}

/** Hit geometry and physical buttons feed the same session as keyboard transforms. */
export function createCadViewportTransformGizmo(ports: CadViewportTransformGizmoPorts) {
  let disposed = false;
  let operation: Operation | null = null;
  let scope: {owner: unknown; key: string} | undefined;
  let sequence = 0;
  let previews: readonly CadObjectGroupGesturePreview[] | undefined;
  let input: ReturnType<typeof createCadViewportTransformGizmoInput> | undefined;
  const fallbackTarget = new THREE.Vector3();
  const report = (cause: unknown) => {
    try {ports.error?.(cause);} catch { /* Reporting cannot keep a gesture alive. */ }
  };

  function contextKey(owner: CadViewportTransformGizmoEditing): string {
    if (!scope || !Object.is(scope.owner, owner.owner)) {
      // Active gestures use the full definition CAS. Receipt ownership retains
      // the existing document lease across same-owner selection/view changes.
      scope = {owner: owner.owner, key: `gizmo-${++sequence}`};
    }
    return scope.key;
  }

  function definition(owner = ports.read()): Definition | null {
    if (!owner.enabled || !owner.kind || !owner.onCommit) return null;
    const references = cadResolveTransformReferences(owner.members, owner.activeId, owner.references);
    if (!references) return null;
    const pose = cadTransformGizmoFrame(owner.displayReferences === undefined ? owner
      : {...owner, references: owner.displayReferences});
    const gesturePose = cadTransformGizmoFrame(owner);
    if (!pose || !gesturePose) return null;
    const editing = {
      ...owner,
      members: owner.members.map(member => ({id: member.id, transform: cadCopyTransform(member.transform)})),
      references: cadSnapshotTransformReferences(references),
      displayReferences: owner.displayReferences === undefined ? undefined : cadSnapshotTransformReferences(owner.displayReferences),
      cursorPosition: owner.cursorPosition ? [...owner.cursorPosition] as Cad3dCursorPosition : undefined,
      cursorRotation: owner.cursorRotation ? [...owner.cursorRotation] as Cad3dCursorRotation : undefined,
    };
    return {
      editing, pose, gesturePose, context: [...owner.context],
      signature: JSON.stringify([
        owner.kind, owner.activeId, owner.pivotMode, owner.orientation, editing.members,
        editing.references, editing.displayReferences,
        owner.pivotMode === 'cursor' ? editing.cursorPosition : null,
        owner.orientation === 'cursor' ? editing.cursorRotation : null,
      ]),
    };
  }

  function view(): View {
    const camera = ports.camera();
    camera.updateMatrixWorld(true);
    const rect = ports.canvas.getBoundingClientRect();
    const layout = JSON.stringify([rect.left, rect.top, rect.width, rect.height, ports.canvas.width, ports.canvas.height]);
    return {camera, layout, signature: JSON.stringify([camera.matrixWorld.elements, camera.projectionMatrix.elements, layout])};
  }

  function sameDefinition(current: Definition | null, original: Definition): current is Definition {
    return !!current && current.signature === original.signature
      && Object.is(current.editing.owner, original.editing.owner)
      && current.context.length === original.context.length
      && current.context.every((value, index) => Object.is(value, original.context[index]));
  }

  function currentOperation(current: Definition | null): boolean {
    if (!operation || !sameDefinition(current, operation)) return false;
    const camera = view();
    if (camera.layout !== operation.view.layout) return false;
    return modal.navigating() || camera.camera === operation.view.camera && camera.signature === operation.view.signature;
  }

  function helperPose(state: CadViewportTransformState): CadTransformGizmoPose | undefined {
    const original = operation?.pose;
    const delta = previews?.[0]?.matrix;
    if (!original || !delta || !state.valid) return undefined;
    const position = new THREE.Vector3(...original.position);
    const quaternion = new THREE.Quaternion(...original.quaternion);
    const scale = new THREE.Vector3(...original.scale);
    if (state.kind === 'translate') {
      const displacement = new THREE.Vector3();
      for (const preview of previews!) displacement.add(new THREE.Vector3().setFromMatrixPosition(preview.matrix));
      position.add(displacement.divideScalar(previews!.length));
    } else if (state.kind === 'rotate') {
      if (operation!.editing.pivotMode !== 'individual') position.applyMatrix4(delta);
      if (operation!.editing.orientation === 'local') {
        const references = operation!.editing.displayReferences ?? operation!.editing.references;
        const orientationDelta = previews!.find(value => value.id === references.orientation?.id)?.matrix;
        if (orientationDelta) {
          quaternion.premultiply(new THREE.Quaternion().setFromRotationMatrix(orientationDelta).normalize()).normalize();
        }
      }
    } else {
      if (operation!.editing.pivotMode !== 'individual') position.applyMatrix4(delta);
      // Helper feedback transforms the frozen frame only. It never feeds Native TRS.
      const matrix = delta.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...original.position), quaternion, scale));
      scale.setFromMatrixScale(matrix);
    }
    return {position: position.toArray(), quaternion: quaternion.toArray(), scale: scale.toArray()};
  }

  const modal = createCadViewportGroupTransformInteraction({
    inputOwner: 'external', pendingFeedback: true, canvas: ports.canvas,
    camera: ports.camera, target: () => ports.target?.() ?? fallbackTarget,
    editing: () => {
      const owner = ports.read();
      const context = contextKey(owner);
      const current = definition(owner);
      return {
        enabled: !disposed && currentOperation(current), context,
        members: operation?.editing.members ?? [], activeId: operation?.editing.activeId ?? '',
        references: operation?.editing.references, pivotMode: operation?.editing.pivotMode ?? 'median',
        orientation: operation?.editing.orientation ?? 'global',
        cursorPosition: operation?.editing.cursorPosition, cursorRotation: operation?.editing.cursorRotation,
        onCommit: items => {
          const latest = definition();
          if (!currentOperation(latest)) return false;
          return latest!.editing.onCommit!(items);
        },
      };
    },
    navigation: ports.navigation,
    previewMembers: value => {
      previews = value;
      if (value) ports.preview(value);
      else ports.preview();
    },
    state: state => {
      if (state) {
        let handle: CadViewportGizmoAxis = state.kind === 'rotate' ? 'E' : 'XYZ';
        if (state.constraint) {
          const axis = state.constraint.axis.toUpperCase() as 'X' | 'Y' | 'Z';
          handle = state.constraint.plane && state.kind !== 'rotate'
            ? ['X', 'Y', 'Z'].filter(value => value !== axis).join('') as CadViewportGizmoAxis : axis;
        }
        input?.presentation({mode: state.kind, axis: handle, visible: state.rotationMode !== 'trackball'});
        const pose = helperPose(state);
        if (pose) input?.display(pose);
      }
      ports.state(state);
    },
    onFinish: reason => input?.cancel(reason),
    error: report,
  });

  input = createCadViewportTransformGizmoInput({
    scene: ports.scene, canvas: ports.canvas, camera: ports.camera,
    enabled: () => {
      if (disposed || modal.pending()) return false;
      const current = definition();
      return modal.active() ? currentOperation(current) : Boolean(current);
    },
    active: modal.active, navigating: modal.navigating,
    begin({axis, operationAxis, pose, point}) {
      if (disposed || modal.active() || modal.pending()) return false;
      const original = definition();
      if (!original || JSON.stringify(original.pose) !== JSON.stringify(pose)) return false;
      ports.prepare();
      const prepared = definition();
      if (!sameDefinition(prepared, original)) {
        ports.navigation(true);
        return false;
      }
      operation = {...prepared, view: view()};
      const started = modal.start(prepared.editing.kind!, axis === 'XYZE' ? 'trackball' : undefined, {
        point, constraint: constraintFor(operationAxis, prepared.editing.orientation), inputMethod: 'gizmo',
      });
      if (!started) return false;
      return true;
    },
    move: point => {modal.movePointer(point);},
    keyDown: modal.keyDown,
    keyUp: modal.keyUp,
    beginConstraintSelection: modal.beginConstraintSelection,
    endConstraintSelection: modal.endConstraintSelection,
    terminal: modal.requestTerminal,
    cancel: reason => modal.cancel(finishReason(reason)),
    navigation: event => ports.navigationInput?.(event) ?? false,
    error: report,
  });

  return {
    update() {
      if (disposed) return;
      modal.validate();
      if (modal.active()) return;
      if (modal.pending()) {input!.update(null); return;}
      const current = definition();
      input!.update(current ? {
        mode: current.editing.kind!, space: current.editing.orientation === 'global' ? 'world' : 'local', pose: current.pose,
      } : null);
    },
    active: modal.active,
    pending: modal.pending,
    navigating: modal.navigating,
    expressionInput: modal.expressionInput,
    ownsPointer: (id?: number) => input!.ownsPointer(id),
    beginNavigation: modal.beginNavigation,
    endNavigation(point: CadViewportTransformNavigationPoint, reason?: CadViewportTransformNavigationFinish) {
      if (!operation || !modal.navigating()) return false;
      const admitted = view();
      if (admitted.layout !== operation.view.layout) {
        modal.cancel('context');
        return false;
      }
      // End navigation evaluates and may synchronously dispatch the final batch.
      // Admit its owned view before those callbacks recheck the original operation.
      operation.view = admitted;
      const ended = modal.endNavigation(point, reason);
      return ended;
    },
    requestTerminal: (reason: CadViewportTransformTerminalReason) => modal.requestTerminal(reason),
    cancel(reason = 'cancel') {
      if (disposed) return;
      input!.cancel(reason);
      modal.cancel(finishReason(reason));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      modal.dispose();
      input!.dispose();
      operation = null;
      previews = undefined;
    },
  };
}
