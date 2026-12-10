import {cadResolveTransformReferences,cadSnapshotTransformReferences,type CadTransformReferences} from '../modeling/cadTransformReferences';
import type {Cad3dCursorPosition,Cad3dCursorRotation} from '../modeling/cad3dCursor';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import {cadEvaluateNativeObjectGesture} from '../modeling/cadEvaluateNativeObjectGesture';
import type {CadDuplicateTransform,CadDuplicateTranslation} from '../modeling/cadDuplicateIntent';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';
import type {CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import type {CadViewportAcceptedLocalMembers,CadViewportLocalViewRequest} from './cadViewportLocalView';
import * as THREE from 'three';
import { cadCopyTransform, cadTransformDelta, cadValidTransform, type CadObjectTransform } from '../modeling/cadObjectTransform';
import type { CadModelResult } from '../modeling/cadModelingContracts';
import type { CadViewportModel } from './cadViewportDisplayModel';
import { createCadViewportTransformInteraction, type CadViewportTransformState, type CadViewportTransformFinishReason, type CadViewportTransformNavigationPoint, type CadViewportTransformNavigationFinish, type CadViewportTransformTerminalReason, type CadViewportTransformTerminalResult } from './cadViewportTransformInteraction';
import { createCadViewportGroupTransformInteraction } from './cadViewportGroupTransformInteraction';
import type { CadViewportCamera } from './cadViewportCamera';

export interface CadViewportDuplicatePreviewReceipt {
  readonly createdIds: readonly string[];
  readonly activeId: string;
  readonly selectedIds?:readonly string[];
  readonly selectionApplied: boolean;
  readonly scopeId: string;
  readonly entryId: string;
  readonly navigationVersion: number;
  readonly model: CadModelResult;
}
export interface CadViewportDuplicatePreviewRequest {
  readonly token: object;
  readonly baselineModel: CadViewportModel;
  readonly viewportOwner: string;
  readonly context: string;
  readonly orientation?:CadTransformOrientation;
  readonly cursorRotation?:Cad3dCursorRotation;
  readonly cursorPosition?:Cad3dCursorPosition;
  readonly pivotMode?:CadObjectGroupPivotMode;
  readonly copies: readonly { sourceId: string; copyId: string; originalTransform?: CadObjectTransform }[];
  readonly activeCopyId: string;
  /** Stored Base after publication, separate from the copy proxy. */
  readonly activeId?:string;
  readonly references?:CadTransformReferences;
  readonly isCurrent: () => boolean;
  readonly isSubmissionCurrent?: () => boolean;
  readonly onSubmit: (delta: CadDuplicateTransform, publishGuard: () => boolean) => Promise<CadViewportDuplicatePreviewReceipt | false>;
  readonly onRelease?: (reason: 'discarded' | 'failed' | 'admitted' | 'detached') => void;
}

type Part = { surface: THREE.Mesh; edges: THREE.LineSegments };
/** Runtime: borrowed accepted geometry, owned presentation only. */
export function createCadViewportDuplicatePreview(port: {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  pointerPosition?: () => Readonly<{x: number; y: number}> | null;
  camera: () => CadViewportCamera;
  target: () => THREE.Vector3;
  read: () => { request?: CadViewportDuplicatePreviewRequest; model: CadViewportModel | null; owner?: string; context?: string; enabled: boolean; fingerprint: string; admissionState?:string; localView?:CadViewportLocalViewRequest; wire: boolean; edges: boolean };
  acceptedModel: () => CadViewportModel | null;
  rememberAccepted?: (addition:CadViewportAcceptedLocalMembers)=>void;
  parts: () => readonly Part[];
  navigation: (enabled: boolean) => void;
  state: (state: CadViewportTransformState | null) => void;
  error: (message: string) => void;
}) {
  type Phase = 'editing' | 'pending' | 'awaiting-admission';
  type Active = {
    request: CadViewportDuplicatePreviewRequest; phase: Phase; fingerprint: string;referenceKey:string;activeBaseId:string;localSession?:{ownerKey:string;sessionId:number;copyIds:readonly string[]};
    root: THREE.Group; materials: Set<THREE.Material>; borrowed: Set<THREE.BufferGeometry>;
    nodes: { copyId:string; surface: THREE.Mesh; edge: THREE.LineSegments; fill: THREE.Mesh; outline: THREE.LineSegments; world: THREE.Matrix4 }[];
    modal: ReturnType<typeof createCadViewportTransformInteraction>;
    items?:readonly CadObjectGroupTransformItem[]; deltas:Map<string,readonly [number,number,number]>; hud: CadViewportTransformState | null; baselineHud?: CadViewportTransformState; receipt?: CadViewportDuplicatePreviewReceipt;
    retired: boolean; revoked:boolean;detached:boolean; disposeSource: () => void;
  };
  let active: Active | undefined;
  const retiredModals = new Set<Active["modal"]>();
  let waiting: { request: CadViewportDuplicatePreviewRequest; fingerprint: string;referenceKey:string } | undefined;
  const referenceKey=(request:CadViewportDuplicatePreviewRequest)=>JSON.stringify([request.activeId,request.references,request.orientation,request.pivotMode,request.cursorPosition,request.cursorRotation,request.copies]);
  const seen = new WeakSet<object>();
  let disposed = false;
  let pointer: Readonly<{x: number; y: number}> | null = null;
  const observePointer = (event: PointerEvent) => {
    if (disposed || event.target !== port.canvas || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const rect = port.canvas.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
    pointer = {x: event.clientX, y: event.clientY};
  };
  const forgetWindowPointer = (event: Event) => {if (event.target === window) pointer = null;};

  const permits = (request: CadViewportDuplicatePreviewRequest) => {
    try { return !disposed && port.read().request?.token === request.token && port.read().owner === request.viewportOwner && request.isCurrent() === true; }
    catch { return false; }
  };
  const report = (error: unknown) => port.error(error instanceof Error ? error.message : String(error));
  const submissionCurrent=(current:Active)=>{
    if(current.revoked)return false;
    try{return current.request.isSubmissionCurrent?current.request.isSubmissionCurrent()===true:!current.detached&&permits(current.request);}
    catch{return false;}
  };


  function rememberAccepted(current:Active) {
    const receipt=current.receipt,session=current.localSession,read=port.read();
    if(!receipt||!session||!session.copyIds.length||read.owner!==current.request.viewportOwner||!read.localView
      ||read.localView.ownerKey!==session.ownerKey||read.localView.sessionId!==session.sessionId)return;
    try{port.rememberAccepted?.({ownerKey:session.ownerKey,sessionId:session.sessionId,ids:session.copyIds,provenance:{scopeId:receipt.scopeId,entryId:receipt.entryId}});}
    catch(error){report(error);}
  }
  function release(reason: 'discarded' | 'failed' | 'admitted' | 'detached') {
    const current = active;
    if (!current) {
      const queued = waiting;
      if (!queued) return;
      waiting = undefined; seen.add(queued.request.token);
      port.navigation(true); port.state(null);
      try { queued.request.onRelease?.(reason); } catch (error) { report(error); }
      return;
    }
    rememberAccepted(current);
    if(reason==='detached')current.detached=true;else current.revoked=true;
    active = undefined;
    if (!disposed && current.modal.ownsPointer()) {
      // Retire gesture authority now, but retain the held MMB release listener.
      retiredModals.add(current.modal);
      current.modal.cancel();
    } else current.modal.dispose();
    current.root.removeFromParent(); current.root.clear();
    for (const geometry of current.borrowed) geometry.removeEventListener('dispose', current.disposeSource);
    for (const material of current.materials) { try { material.dispose(); } catch (error) { report(error); } }
    current.materials.clear(); current.borrowed.clear(); current.nodes.length = 0;
    port.navigation(true); port.state(null);
    try { current.request.onRelease?.(reason); } catch (error) { report(error); }
  }
  function apply(matrix: THREE.Matrix4) {
    const current = active;
    if (!current) return;
    current.deltas=new Map(current.request.copies.map(copy=>[copy.copyId,matrix.elements.slice(12,15) as [number,number,number]]));
    for (const node of current.nodes) {
      for (const object of [node.surface, node.edge, node.fill, node.outline]) {
        object.matrix.copy(matrix).multiply(node.world); object.matrixWorldNeedsUpdate = true;
      }
    }
  }
  function applyMembers(items: readonly CadObjectGroupTransformItem[] | undefined) {
    const current = active;
    if (!current) return;
    const copies = current.request.copies;
    const byId = new Map(items?.map(item => [item.id, item]));
    if (!items || items.length !== copies.length || byId.size !== copies.length) {
      release('failed');
      return;
    }
    const captured: CadObjectGroupTransformItem[] = [];
    const matrices = new Map<string, THREE.Matrix4>();
    const deltas = new Map<string, readonly [number, number, number]>();
    for (const copy of copies) {
      const item = byId.get(copy.copyId);
      const original = cadCopyTransform(copy.originalTransform);
      if (!item || JSON.stringify(item.originalTransform) !== JSON.stringify(original)
          || !cadValidTransform(item.nextTransform)) {
        release('failed');
        return;
      }
      const next = cadCopyTransform(item.nextTransform);
      const matrix = cadTransformDelta(original, next);
      if (!matrix.elements.every(Number.isFinite)) {
        release('failed');
        return;
      }
      captured.push({id: copy.copyId, originalTransform: original, nextTransform: next});
      matrices.set(copy.copyId, matrix);
      deltas.set(copy.copyId, next.location.map((value, index) => value - original.location[index]) as [number, number, number]);
    }
    current.items = captured;
    current.deltas = deltas;
    for (const node of current.nodes) {
      const matrix = matrices.get(node.copyId)!;
      for (const object of [node.surface, node.edge, node.fill, node.outline]) {
        object.matrix.copy(matrix).multiply(node.world);
        object.matrixWorldNeedsUpdate = true;
      }
    }
  }
  function show() {
    const current = active;
    if (!current) return;
    const style = port.read();
    for (const node of current.nodes) {
      node.surface.visible = !style.wire;
      node.edge.visible = style.wire || style.edges;
      (node.fill.material as THREE.MeshBasicMaterial).wireframe = style.wire;
    }
  }
  async function submit(zero: boolean) {
    const current = active;
    if (!current || current.phase !== 'editing') return;
    const latest = port.read();
    if (!permits(current.request) || referenceKey(current.request)!==current.referenceKey || latest.model !== current.request.baselineModel || latest.context !== current.request.context || latest.fingerprint !== current.fingerprint || port.acceptedModel() !== current.request.baselineModel) { release('discarded'); return; }
    if (zero) {
      apply(new THREE.Matrix4());
      current.items = current.request.copies.map(copy => ({
        id: copy.copyId,
        originalTransform: cadCopyTransform(copy.originalTransform),
        nextTransform: cadCopyTransform(copy.originalTransform),
      }));
    }
    const perCopy=current.request.copies.map(copy=>({copyId:copy.copyId,delta:current.deltas.get(copy.copyId)}));
    if(perCopy.some(item=>!item.delta)){release('failed');return;}
    const first=perCopy[0]!.delta!,common=perCopy.every(item=>item.delta!.every((value,index)=>value===first[index]));
    const translation:CadDuplicateTranslation=common?[...first]:{items:perCopy.map(item=>({copyId:item.copyId,delta:[...item.delta!] as [number,number,number]}))};
    if (!current.items || current.items.length !== current.request.copies.length) { release('failed'); return; }
    const delta: CadDuplicateTransform = !zero && current.hud?.kind !== 'translate'
      ? {kind: 'transforms', items: current.items}
      : translation;
    current.phase = 'pending'; port.navigation(true);
    if (current.hud) {
      current.hud = {
        ...(zero && current.hud.kind !== 'translate' ? current.baselineHud ?? current.hud : current.hud), duplicate: true, pending: true, numeric: '', translationInput: undefined, selectingConstraint: undefined,
        displayValue: zero ? '0 / 0 / 0' : current.hud.displayValue,
        transform: zero ? cadCopyTransform(current.baselineHud?.transform) : current.hud.transform,
        valid: true, reason: undefined,
      };
      port.state(current.hud);
    }
    const guard = () => current.phase === 'pending' && submissionCurrent(current);
    try {
      const receipt = await current.request.onSubmit(delta, guard);
      if (active !== current) return;
      if (!receipt || !submissionCurrent(current)) { release(receipt ? 'discarded' : 'failed'); return; }
      const ids = current.request.copies.map(copy => copy.copyId);
      if (receipt.createdIds.length !== ids.length || new Set(receipt.createdIds).size !== ids.length
        || ids.some(id => !receipt.createdIds.includes(id)) || receipt.activeId !== current.activeBaseId
        || receipt.selectedIds!==undefined&&(!Array.isArray(receipt.selectedIds)||new Set(receipt.selectedIds).size!==receipt.selectedIds.length||receipt.selectedIds.some(id=>typeof id!=='string'||id===''))
        || !receipt.model || !receipt.entryId || !receipt.scopeId || !Number.isSafeInteger(receipt.navigationVersion)) {
        throw new Error('Invalid duplicate commit receipt.');
      }
      current.receipt = {...receipt,createdIds:[...receipt.createdIds],selectedIds:receipt.selectedIds?[...receipt.selectedIds]:undefined}; current.phase = 'awaiting-admission';rememberAccepted(current);
      if (port.acceptedModel() === receipt.model) release('admitted');
    } catch (error) {
      if (active === current) { release('failed'); report(error); }
    }
  }
  function finished(reason: CadViewportTransformFinishReason) {
    if (!active || active.phase !== 'editing') return;
    if (reason === 'escape' || reason === 'right-click') void submit(true);
    else if (reason === 'confirm') void submit(false);
    else release('discarded');
  }
  function start(request: CadViewportDuplicatePreviewRequest) {
    const read = port.read();
    if (!read.enabled || port.acceptedModel() !== request.baselineModel || read.model !== request.baselineModel
      || read.context !== request.context || !permits(request) || !request.copies.length || request.copies.length > 100
      || new Set(request.copies.map(copy => copy.copyId)).size !== request.copies.length
      || new Set(request.copies.map(copy => copy.sourceId)).size !== request.copies.length
      || !request.copies.some(copy => copy.copyId === request.activeCopyId)) return;
    const resolved=request.references===undefined?undefined:cadResolveTransformReferences([],request.activeId??request.activeCopyId,request.references);
    if(resolved===null){request.onRelease?.('failed');return;}
    const references=resolved?cadSnapshotTransformReferences(resolved):undefined;
    const capturedReferenceKey=referenceKey(request);
    const activeBaseId=request.activeId??request.activeCopyId;
    const root = new THREE.Group(), materials = new Set<THREE.Material>();
    const borrowed = new Set<THREE.BufferGeometry>(), nodes: Active['nodes'] = [];
    const own = <T extends THREE.Material>(material: T): T => { materials.add(material); return material; };
    const geometry = (value: THREE.BufferGeometry) => { borrowed.add(value); return value; };
    try {
      const parts = port.parts();
      const sourceIds = new Set(parts.map(part => String(part.surface.userData.componentId)));
      for (const copy of request.copies) {
        if (!copy.copyId || sourceIds.has(copy.copyId)) throw new Error('Invalid duplicate copy identity.');
        const matches = parts.filter(part => part.surface.userData.componentId === copy.sourceId);
        if (!matches.length) throw new Error('Duplicate source has no accepted mesh.');
        for (const source of matches) {
          const sourceMaterial = Array.isArray(source.surface.material) ? source.surface.material : [source.surface.material];
          const surfaceMaterials = sourceMaterial.map(material => own(material.clone()));
          const surface = new THREE.Mesh(geometry(source.surface.geometry), Array.isArray(source.surface.material) ? surfaceMaterials : surfaceMaterials[0]);
          const edgeMaterials = (Array.isArray(source.edges.material) ? source.edges.material : [source.edges.material]).map(material => own(material.clone()));
          const edge = new THREE.LineSegments(geometry(source.edges.geometry), Array.isArray(source.edges.material) ? edgeMaterials : edgeMaterials[0]);
          const fill = new THREE.Mesh(geometry(source.surface.geometry), own(new THREE.MeshBasicMaterial({ color: 0xffa552, transparent: true, opacity: .055, depthWrite: false, depthTest: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })));
          const outline = new THREE.LineSegments(geometry(source.edges.geometry), own(new THREE.LineBasicMaterial({ color: copy.copyId === activeBaseId ? 0xffa552 : 0xf47b20, transparent: true, opacity: .96, depthWrite: false, depthTest: true })));
          outline.renderOrder = 12;
          for (const object of [surface, edge, fill, outline]) {
            object.matrixAutoUpdate = false; object.userData = { duplicateCopyId: copy.copyId }; root.add(object);
          }
          nodes.push({ copyId:copy.copyId, surface, edge, fill, outline, world: source.surface.matrixWorld.clone() });
        }
      }
      const useGroup = request.copies.length > 1 || request.pivotMode === 'cursor';
      const cachedPointer = port.pointerPosition ? port.pointerPosition() : pointer;
      const rect = port.canvas.getBoundingClientRect();
      const initialPointer = cachedPointer && Number.isFinite(cachedPointer.x) && Number.isFinite(cachedPointer.y)
        && cachedPointer.x >= rect.left && cachedPointer.x <= rect.right && cachedPointer.y >= rect.top && cachedPointer.y <= rect.bottom
        ? {x: cachedPointer.x, y: cachedPointer.y} : undefined;
      const common = {
        initialPointer,
        canvas: port.canvas, camera: port.camera, target: port.target, navigation: port.navigation,
        state: (state: CadViewportTransformState | null) => {
          if (state && active) {
            if (!state.valid) {
              if (active.hud && active.hud.kind !== state.kind) apply(new THREE.Matrix4());
              active.items = undefined;
            }
            else if (!useGroup) applyMembers([{
              id: request.activeCopyId,
              originalTransform: cadCopyTransform(request.copies[0].originalTransform),
              nextTransform: cadCopyTransform(state.transform),
            }]);
            if (!active) return;
            active.baselineHud ??= {...state, transform: cadCopyTransform(state.transform)};
            active.hud = { ...state, duplicate: true };
            port.state(active.hud);
          }
        },
        onFinish: finished, cancelOnUndo: true,
      };
      const context = request.context + ':duplicate';
      const onCommit = () => { void submit(false); return true; };
      const modal = useGroup
        ? createCadViewportGroupTransformInteraction({ ...common, previewMembers:(previews,items)=>{if(previews)applyMembers(items);}, editing: () => ({ enabled: active?.phase === 'editing' && permits(request)&&referenceKey(request)===capturedReferenceKey, activeId:activeBaseId,references, context, members: request.copies.map(copy => ({ id: copy.copyId, transform: copy.originalTransform })), pivotMode: request.pivotMode??'median', cursorPosition:request.cursorPosition, orientation:request.orientation??'global', cursorRotation:request.cursorRotation, onCommit }) })
        : createCadViewportTransformInteraction({ ...common, preview:()=>{}, evaluate:references===undefined?cadEvaluateNativeObjectGesture:undefined,editing: () => ({ enabled: active?.phase === 'editing' && permits(request)&&referenceKey(request)===capturedReferenceKey, id: request.activeCopyId,activeId:activeBaseId,references, pivotMode:request.pivotMode??'median', cursorPosition:request.cursorPosition, orientation:request.orientation??'global', cursorRotation:request.cursorRotation, context, transform: request.copies[0].originalTransform, onCommit }) });
      const disposeSource = () => {
        if (!active || active.request !== request) return;
        active.retired = true; root.removeFromParent();
        if (active.receipt && port.acceptedModel() === active.receipt.model) release('admitted');
        else if (active.phase === 'editing') release('discarded');
      };
      active = { request, phase: 'editing', fingerprint: read.fingerprint,referenceKey:capturedReferenceKey,activeBaseId,localSession:read.localView?{ownerKey:read.localView.ownerKey,sessionId:read.localView.sessionId,copyIds:Object.freeze(request.copies.filter(copy=>read.localView!.ids.includes(copy.sourceId)).map(copy=>copy.copyId))}:undefined, root, materials, borrowed, nodes, modal, deltas:new Map(), hud: null, retired: false,revoked:false,detached:false, disposeSource };
      for (const source of borrowed) source.addEventListener('dispose', disposeSource);
      port.scene.add(root); apply(new THREE.Matrix4()); show();
      if (!modal.start('translate')) release('failed');
    } catch (error) {
      if (active?.request === request) release('failed');
      else { root.removeFromParent(); root.clear(); for (const material of materials) { try { material.dispose(); } catch (cleanup) { report(cleanup); } } try { request.onRelease?.('failed'); } catch (cleanup) { report(cleanup); } }
      report(error);
    }
  }
  const pendingBlur = () => { if (waiting) release('discarded'); };
  const pendingPointer = () => { if (waiting) release('discarded'); };
  const waitingFocus=(event:FocusEvent)=>{if(waiting&&event.target!==port.canvas)release('discarded');};
  const pendingKey = (event: KeyboardEvent) => {
    if (waiting && event.code !== 'Escape' && !((event.ctrlKey || event.metaKey) && event.code === 'KeyZ')) { release('discarded'); return; }
    if (!waiting && (!active || active.phase === 'editing')) return;
    if(active?.phase==='awaiting-admission'&&(event.ctrlKey||event.metaKey)&&event.code==='KeyZ'){release('detached');return;}
    if (event.code === 'Escape' || (event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault(); event.stopImmediatePropagation(); release('discarded');
    }
  };
  if (!port.pointerPosition) {
    window.addEventListener('pointermove', observePointer, {capture: true, passive: true});
    window.addEventListener('pointerdown', observePointer, {capture: true, passive: true});
    window.addEventListener('pointerup', observePointer, {capture: true, passive: true});
    window.addEventListener('blur', forgetWindowPointer);
  }
  window.addEventListener('blur',pendingBlur);
  port.canvas.addEventListener('pointerdown', pendingPointer, true);
  document.addEventListener('focusin',waitingFocus,true);
  port.canvas.addEventListener('blur', pendingBlur);
  port.canvas.addEventListener('keydown', pendingKey, true);
  return {
    acceptedLocalMembers(model:CadViewportModel|null,owner:string|undefined,request:CadViewportLocalViewRequest|undefined):CadViewportAcceptedLocalMembers|undefined {
      const current=active,session=current?.localSession,receipt=current?.receipt;
      if(!current||!receipt||!session||!session.copyIds.length||model!==receipt.model||owner!==current.request.viewportOwner||!request
        ||request.ownerKey!==session.ownerKey||request.sessionId!==session.sessionId||!permits(current.request))return;
      return {ownerKey:session.ownerKey,sessionId:session.sessionId,ids:session.copyIds,provenance:{scopeId:receipt.scopeId,entryId:receipt.entryId}};
    },
    snapshot: () => ({phase:waiting?'waiting' as const:active?.phase??'none' as const,copies:waiting?.request.copies.length??active?.request.copies.length??0,parts:active?.root.parent?active.nodes.length:0}),
    active: () => Boolean(active || waiting),
    interacting: () => Boolean(waiting || active?.phase === 'editing'),
    editing: () => active?.phase === 'editing',
    beginNavigation(point?: CadViewportTransformNavigationPoint) {
      if (!active || active.phase !== 'editing') return false;
      return active.modal.beginNavigation(point);
    },
    endNavigation(point: CadViewportTransformNavigationPoint, reason?: CadViewportTransformNavigationFinish) {
      return active?.modal.endNavigation(point, reason) ?? false;
    },
    navigating: () => active?.modal.navigating() ?? false,
    requestTerminal: (reason: CadViewportTransformTerminalReason): CadViewportTransformTerminalResult => active?.modal.requestTerminal(reason) ?? 'rejected',
    cancel:()=>{if(waiting||active?.phase==='editing')release('discarded');},
    ownsPointer: () => Boolean(active?.modal.ownsPointer()) || [...retiredModals].some(modal => modal.ownsPointer()),
    update() {
      if (disposed) return;
      for (const modal of retiredModals) {
        if (!modal.ownsPointer()) { retiredModals.delete(modal); modal.dispose(); }
      }
      const read = port.read();
      if (active) {
        const current=active;rememberAccepted(current);
        const localChanged=Boolean(current.localSession)!==Boolean(read.localView)
          ||Boolean(current.localSession&&read.localView&&(current.localSession.ownerKey!==read.localView.ownerKey||current.localSession.sessionId!==read.localView.sessionId));
        if(current.phase!=='editing'&&!submissionCurrent(current))release('discarded');
        else if(current.phase!=='editing'&&(localChanged||read.owner!==current.request.viewportOwner||read.request?.token!==current.request.token))release('detached');
        else if(current.receipt&&read.admissionState==='failed')release('failed');
        else if(current.receipt&&read.admissionState==='cancelled')release('detached');
        else if(current.phase==='editing'&&(!permits(current.request)||referenceKey(current.request)!==current.referenceKey||read.model!==current.request.baselineModel||read.context!==current.request.context||read.fingerprint!==current.fingerprint)
          ||current.receipt&&read.model!==current.request.baselineModel&&read.model!==current.receipt.model) {
          release('discarded');
        } else {
          active.modal.validate(); show();
          if (active.receipt && port.acceptedModel() === active.receipt.model) release('admitted');
        }
      }
      if (waiting) {
        if(read.admissionState==='failed'||read.admissionState==='cancelled'){release(read.admissionState==='failed'?'failed':'discarded');}
        else if (!permits(waiting.request) || referenceKey(waiting.request)!==waiting.referenceKey || read.model !== waiting.request.baselineModel
          || read.context !== waiting.request.context || read.fingerprint !== waiting.fingerprint) {
          release('discarded');
        } else if (read.enabled && port.acceptedModel() === waiting.request.baselineModel) {
          const request = waiting.request;
          waiting = undefined; seen.add(request.token); start(request);
        }
      }
      if (!active && !waiting && read.request && !seen.has(read.request.token)) {
        const request = read.request;
        if (!permits(request) || read.model !== request.baselineModel || read.context !== request.context) {
          seen.add(request.token);
          try { request.onRelease?.('discarded'); } catch (error) { report(error); }
        } else if (read.enabled && port.acceptedModel() === request.baselineModel) {
          seen.add(request.token); start(request);
        } else {
          waiting = { request, fingerprint: read.fingerprint,referenceKey:referenceKey(request) };
          port.navigation(false);
          port.state({ duplicate: true, pending: true, kind: 'translate', constraint: null,
            numeric: '', valid: true, transform: cadCopyTransform(request.copies[0]?.originalTransform),
            objectCount: request.copies.length });
        }
      }
    },
    bounds() {
      if (!active) return null;
      const bounds = active.request.baselineModel.geometry.boundsMetres,box=new THREE.Box3();
      for(const node of active.nodes){
        const source=node.surface.geometry.boundingBox;
        if(source)box.union(source.clone().applyMatrix4(node.surface.matrix));
        else{const fallback=new THREE.Box3(new THREE.Vector3(...bounds.slice(0,3)),new THREE.Vector3(...bounds.slice(3,6)));box.union(fallback.applyMatrix4(new THREE.Matrix4().makeTranslation(...active.deltas.get(node.copyId)!)));}
      }
      return box.isEmpty()?null:box;
    },
    discard: () => release('discarded'),
    cancelGesture:()=>{if(waiting||active?.phase==='editing')release('discarded');},
    admissionFailed: () => { if (waiting||active?.phase === 'awaiting-admission') release('failed'); },
    admissionCancelled:()=>{if(waiting)release('discarded');else if(active?.phase==='awaiting-admission')release('detached');},
    dispose() {
      pointer = null;
      window.removeEventListener('pointermove', observePointer, true);
      window.removeEventListener('pointerdown', observePointer, true);
      window.removeEventListener('pointerup', observePointer, true);
      window.removeEventListener('blur', forgetWindowPointer);
      disposed = true;release(active&&active.phase!=='editing'&&submissionCurrent(active)?'detached':'discarded');
      for (const modal of retiredModals) modal.dispose();
      retiredModals.clear();
      window.removeEventListener('blur',pendingBlur);
      port.canvas.removeEventListener('pointerdown', pendingPointer, true);
      document.removeEventListener('focusin',waitingFocus,true);
      port.canvas.removeEventListener('blur', pendingBlur);
      port.canvas.removeEventListener('keydown', pendingKey, true);
    },
  };
}
