import {cadDrawingInsertBezierNode} from './cadDrawingBezierInsert';
import { cadDrawingAppendBezierNode, cadDrawingBezierNodes, cadDrawingSetSplineClosed } from './cadDrawingBezier';
import type {CadDrawingBezierHandleType} from './cadDrawingBezierHandles';
import { cadDrawingSetBezierHandleType, cadDrawingBezierOppositeHandle } from './cadDrawingSplineControls';
import { cadValidateDrawingDocument, cadDrawingValidatePoint, type CadDrawingPoint } from './cadDrawingDocument';
import { cadDrawingAssertControlOwner, cadDrawingCreateControlSelection, type CadDrawingControlSelection, type CadDrawingControlRef } from './cadDrawingControlSelection';
import { cadDrawingControlHistorySnapshot, cadDrawingControlOwnerSnapshot, cadDrawingAcknowledgeControlCommit, cadDrawingObserveControlCommit, type CadDrawingCommittedControlOwner, type CadDrawingControlCommitCandidate } from './cadDrawingControlCommit';
export type CadDrawingBezierEdit = {kind:'insert-node';entityId:string;segment:number;t:number} | {
    kind: 'extend';
    endpoint: 'start' | 'end';
    point: CadDrawingPoint;
} | {
    kind: 'align-opposite' | 'mirror-opposite';
} | {
    kind: 'set-closed';
    closed: boolean;
} | {
    kind: 'set-handle-type';
    handleType: CadDrawingBezierHandleType;
};
export type CadDrawingControlBezierEditCandidate = CadDrawingControlCommitCandidate & {
    operation: CadDrawingBezierEdit;
    operationKey: string;
    sourceSelectionKey: string;
    editEntityIdsAfter: string[];
    controlsAfter: CadDrawingControlRef[];
};
const label = 'Bezier edit publication';
function fail(message: string): never { throw Error(label + ': ' + message); }
function selectionKey(selection: CadDrawingControlSelection) { return JSON.stringify([selection.editEntityIds, selection.controls, selection.revision]); }
function build(selection: CadDrawingControlSelection, operation: CadDrawingBezierEdit) {
    const entities = cadDrawingAssertControlOwner(selection, selection.owner, selection.revision);
    if(operation.kind==='insert-node'){
        const entity=entities.find(e=>e.id===operation.entityId);if(entity?.kind!=='spline')fail('insert into a selected Bezier curve');
        const replacement=cadDrawingInsertBezierNode(entity,operation.segment,operation.t);
        const document=cadValidateDrawingDocument({...selection.owner.document,entities:selection.owner.document.entities.map(e=>e.id===entity.id?replacement:e)});
        return {document,editEntityIdsAfter:[...selection.editEntityIds],controlsAfter:[{entityId:entity.id,kind:'vertex' as const,index:operation.segment*3+3}]};
    }
    if (operation.kind === 'set-handle-type') {
        if (!selection.controls.length) fail('select Bezier nodes or handles');
        const groups = new Map<string, number[]>();
        for (const ref of selection.controls) {
            if (ref.kind !== 'vertex') fail('select Bezier controls');
            const entity = entities.find(entity => entity.id === ref.entityId);
            if (entity?.kind !== 'spline' || !cadDrawingBezierNodes(entity)) fail('select composite Bezier curves');
            const indices = groups.get(ref.entityId) ?? [];
            indices.push(ref.index);
            groups.set(ref.entityId, indices);
        }
        const replacements = new Map([...groups].map(([id, indices]) => {
            const entity = entities.find(entity => entity.id === id)!;
            if (entity.kind !== 'spline') fail('select a spline');
            return [id, cadDrawingSetBezierHandleType(entity, indices, operation.handleType)];
        }));
        const document = cadValidateDrawingDocument({...selection.owner.document, entities: selection.owner.document.entities.map(entity => replacements.get(entity.id) ?? entity)});
        return {document, editEntityIdsAfter: [...selection.editEntityIds], controlsAfter: selection.controls.map(ref => ({...ref}))};
    }
    if (selection.controls.length !== 1)
        fail('select exactly one Bezier node or handle');
    const ref = selection.controls[0];
    if (ref.kind !== 'vertex')
        fail('select a Bezier control');
    const entity = entities.find(entity => entity.id === ref.entityId);
    if (entity?.kind !== 'spline' || operation.kind !== 'set-closed' && !cadDrawingBezierNodes(entity))
        fail('select an open composite Bezier curve');
    let replacement = entity, index = ref.index;
    if (operation.kind === 'extend') {
        const expected = operation.endpoint === 'start' ? 0 : entity.controlPoints.length - 1;
        if (ref.index !== expected)
            fail('extend a terminal Bezier node');
        replacement = cadDrawingAppendBezierNode(entity, operation.endpoint, operation.point);
        index = operation.endpoint === 'start' ? 0 : replacement.controlPoints.length - 1;
    }
    else if (operation.kind === 'set-closed') {
        if (entity.closed === operation.closed)
            fail('closure is already set');
        replacement = cadDrawingSetSplineClosed(entity, operation.closed);
    }
    else
        replacement = cadDrawingBezierOppositeHandle(entity, index, operation.kind);
    const document = cadValidateDrawingDocument({ ...selection.owner.document, entities: selection.owner.document.entities.map(entity => entity.id === replacement.id ? replacement : entity) });
    return { document, editEntityIdsAfter: [...selection.editEntityIds], controlsAfter: [{ entityId: entity.id, kind: 'vertex' as const, index }] };
}
function assertResult(candidate: CadDrawingControlBezierEditCandidate) {
    if (selectionKey(candidate.sourceSelection) !== candidate.sourceSelectionKey || JSON.stringify(candidate.operation) !== candidate.operationKey)
        fail('prepared selection or command changed');
    if (JSON.stringify(cadValidateDrawingDocument(candidate.sourceSelection.owner.document)) !== candidate.sourceDocumentKey)
        fail('source document changed');
    const expected = build(candidate.sourceSelection, candidate.operation);
    if (JSON.stringify(expected.document) !== candidate.documentKey || JSON.stringify(cadValidateDrawingDocument(candidate.document)) !== candidate.documentKey || JSON.stringify(expected.editEntityIdsAfter) !== JSON.stringify(candidate.editEntityIdsAfter) || JSON.stringify(expected.controlsAfter) !== JSON.stringify(candidate.controlsAfter))
        fail('prepared geometry or control mapping changed');
}
export async function cadDrawingControlBezierEditCandidateAsync(selection: CadDrawingControlSelection, owner: CadDrawingCommittedControlOwner, revision: number, operation: CadDrawingBezierEdit, runtime: {
    signal?: AbortSignal;
    yieldControl?: () => Promise<void>;
} = {}): Promise<CadDrawingControlBezierEditCandidate> {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation))
        fail('invalid Bezier command');
    const allowed = operation.kind === 'insert-node' ? ['kind','entityId','segment','t'] : operation.kind === 'extend' ? ['kind', 'endpoint', 'point'] : operation.kind === 'set-closed' ? ['kind', 'closed'] : operation.kind === 'set-handle-type' ? ['kind', 'handleType'] : ['kind'];
    if (!['insert-node','extend', 'align-opposite', 'mirror-opposite', 'set-closed', 'set-handle-type'].includes(operation.kind) || Object.keys(operation).some(key => !allowed.includes(key)))
        fail('invalid Bezier command fields');
    if (operation.kind === 'extend' && operation.endpoint !== 'start' && operation.endpoint !== 'end')
        fail('invalid Bezier endpoint');
    if (operation.kind === 'set-closed' && typeof operation.closed !== 'boolean')
        fail('invalid closure flag');
    if (operation.kind === 'set-handle-type' && !['auto', 'vector', 'aligned', 'free'].includes(operation.handleType)) fail('invalid handle type');
    const signal = runtime.signal, yieldControl = runtime.yieldControl;
    signal?.throwIfAborted();
    cadDrawingAssertControlOwner(selection, owner, revision);
    if (revision === Number.MAX_SAFE_INTEGER || owner.committedGeneration === Number.MAX_SAFE_INTEGER)
        fail('revision exhausted');
    const sourceHistoryContext = cadDrawingControlHistorySnapshot(owner, label), sourceSelection = cadDrawingCreateControlSelection(owner, selection.editEntityIds, selection.controls, revision), sourceSelectionKey = selectionKey(selection), sourceDocumentKey = JSON.stringify(cadValidateDrawingDocument(owner.document)), operationKey = JSON.stringify(operation);
    const captured = operation.kind === 'extend' ? { ...operation, point: cadDrawingValidatePoint(operation.point) } : { ...operation };
    const check = () => {
        signal?.throwIfAborted();
        cadDrawingAssertControlOwner(selection, owner, revision);
        const h = cadDrawingControlHistorySnapshot(owner, label);
        if (selectionKey(selection) !== sourceSelectionKey || JSON.stringify(cadValidateDrawingDocument(owner.document)) !== sourceDocumentKey || JSON.stringify(operation) !== operationKey || JSON.stringify(h) !== JSON.stringify(sourceHistoryContext))
            fail('source selection, command or history changed');
    };
    await (yieldControl ?? (() => Promise.resolve()))();
    check();
    const result = build(sourceSelection, captured);
    check();
    return { ...result, operation: captured, operationKey, sourceSelectionKey, commitState: 'prepared', ...(signal ? { abortSignal: signal } : {}), sourceSelection, sourceHistoryContext, sourceDocumentKey, documentKey: JSON.stringify(result.document), acknowledgement: { owner: cadDrawingControlOwnerSnapshot(owner, label), documentAccepted: false, targetEntryId: null } };
}
export function cadDrawingAssertControlBezierEditCandidate(candidate: CadDrawingControlBezierEditCandidate, owner: CadDrawingCommittedControlOwner, selection: CadDrawingControlSelection) {
    candidate.abortSignal?.throwIfAborted();
    if (candidate.commitState !== 'prepared')
        fail('token consumed');
    cadDrawingAssertControlOwner(candidate.sourceSelection, owner, candidate.sourceSelection.revision);
    cadDrawingAssertControlOwner(selection, owner, candidate.sourceSelection.revision);
    if (selectionKey(selection) !== candidate.sourceSelectionKey || JSON.stringify(cadDrawingControlHistorySnapshot(owner, label)) !== JSON.stringify(candidate.sourceHistoryContext))
        fail('selection or history changed');
    assertResult(candidate);
    return candidate;
}
export function cadDrawingAcknowledgeControlBezierEditCommit(candidate: CadDrawingControlBezierEditCandidate, accepted: boolean): CadDrawingControlBezierEditCandidate { return { ...candidate, ...cadDrawingAcknowledgeControlCommit(candidate, accepted, label) }; }
export function cadDrawingObserveControlBezierEditCandidate(candidate: CadDrawingControlBezierEditCandidate, owner: CadDrawingCommittedControlOwner): CadDrawingControlBezierEditCandidate { const observed = cadDrawingObserveControlCommit(candidate, owner, label); return observed === candidate ? candidate : { ...candidate, ...observed }; }
export function cadDrawingPublishControlBezierEditCandidate(candidate: CadDrawingControlBezierEditCandidate, owner: CadDrawingCommittedControlOwner) {
    const observed = cadDrawingObserveControlBezierEditCandidate(candidate, owner), ack = observed.acknowledgement;
    if (!ack.documentAccepted || ack.targetEntryId === null || ack.owner.historyEntryId !== ack.targetEntryId || ack.owner.committedGeneration <= candidate.sourceSelection.owner.committedGeneration)
        fail('wait for actual document and history acknowledgement');
    assertResult(candidate);
    if (JSON.stringify(cadValidateDrawingDocument(owner.document)) !== candidate.documentKey)
        fail('accepted geometry changed');
    return cadDrawingCreateControlSelection(owner, candidate.editEntityIdsAfter, candidate.controlsAfter, candidate.sourceSelection.revision + 1);
}
