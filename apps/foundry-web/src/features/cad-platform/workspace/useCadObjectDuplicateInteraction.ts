import {cadSnapshotTransformReferences} from '../modeling/cadTransformReferences';
import type {CadObjectGroupPivotMode,CadObjectGroupMember} from '../modeling/cadObjectGroupTransform';
import {cadValid3dCursorPosition,cadValid3dCursorRotation,type Cad3dCursorPosition,type Cad3dCursorRotation} from '../modeling/cad3dCursor';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CadModelingController, CadModelHistoryContext } from '../modeling/useCadModeling';
import type { CadDuplicateIntent, CadDuplicateIntentCommitReceipt } from '../modeling/cadDuplicateIntent';
import type { CadViewportDuplicatePreviewRequest } from '../viewport/cadViewportDuplicatePreview';
type Options = {
    model: CadModelingController;
    ownerKey: string;
    canEdit: boolean;
    editingEnabled: boolean;
    selectedIds: readonly string[];
    activeId: string;
    activeObject?: CadObjectGroupMember|null;
    viewportOwner: string;
    context: CadModelHistoryContext;
    transformContext: string;
    transformOrientation?:CadTransformOrientation;
    cursorRotation?:Cad3dCursorRotation;
    cursorPosition?:Cad3dCursorPosition;
    pivotMode?:CadObjectGroupPivotMode;
    /** Applies the accepted membership, including unaffected selected objects. */
    onSelectCopies: (ids: readonly string[], activeId: string) => void;
    onError?: (message: string) => void;
};
export type CadDuplicateInteractionView = Readonly<{
    items: readonly Readonly<{
        id: string;
        label: string;
    }>[];
    activeId: string;
    phase: 'editing' | 'submitting' | 'accepted';
}>;
type Session = {
    intent: CadDuplicateIntent;
    phase: 'editing' | 'submitting' | 'accepted';
    ownerKey: string;
    viewportOwner: string;
    authority: CadModelingController['setSelectedId'];
    baselineKey: string;
    contextKey: string;
    selectionKey: string;
    referenceKey: string;
    selectionChanged: boolean;
    detached: boolean;
    release: NonNullable<CadModelingController['releaseDuplicateIntent']>;
    commit: NonNullable<CadModelingController['commitDuplicateIntent']>;
    request: CadViewportDuplicatePreviewRequest;
    receipt?: CadDuplicateIntentCommitReceipt;
};
const contextKey = (context: CadModelHistoryContext) => JSON.stringify([context.scopeId, context.entryId, context.navigationVersion]);
const selectionKey = (options: Options) => JSON.stringify([options.selectedIds, options.activeId]);
const referenceKey=(options:Options)=>JSON.stringify([options.activeId,options.model.parameters?.components.find(component=>component.id===options.activeId)?.transform,options.activeObject]);
function sameEditingFrame(options:Options,request:CadViewportDuplicatePreviewRequest):boolean {
    if ((options.pivotMode??'median') !== (request.pivotMode??'median')) return false;
    if (request.pivotMode === 'cursor' && (!cadValid3dCursorPosition(options.cursorPosition)
        || !options.cursorPosition.every((value,index)=>value===request.cursorPosition?.[index]))) return false;
    if ((options.transformOrientation??'global') !== (request.orientation??'global')) return false;
    if (request.orientation !== 'cursor') return true;
    return cadValid3dCursorRotation(options.cursorRotation)
        && options.cursorRotation.every((value,index)=>value===request.cursorRotation?.[index]);
}
/** Owns a duplicate preview intent through native acceptance and display admission. */
export function useCadObjectDuplicateInteraction(options: Options) {
    const committed = useRef<Options | null>(null);
    const current = useRef<Session | null>(null);
    const [request, setRequest] = useState<CadViewportDuplicatePreviewRequest>();
    const [active, setActive] = useState(false);
    const [view, setView] = useState<CadDuplicateInteractionView>();
    const coarseCurrent = (session: Session) => {
        const latest = committed.current;
        return current.current === session && !!latest && latest.canEdit
            && latest.ownerKey === session.ownerKey && latest.viewportOwner === session.viewportOwner
            && latest.model.setSelectedId === session.authority;
    };
    const baselineCurrent = (session: Session) => {
        const latest = committed.current;
        return coarseCurrent(session) && !!latest
            && contextKey(latest.context) === session.contextKey
            && latest.transformContext === session.request.context
            && JSON.stringify(latest.model.getDocumentSnapshot(false)) === session.baselineKey;
    };
    const drop = (session: Session) => {
        if (current.current !== session)
            return;
        // Consume before release: synchronous abort listeners cannot revive this session.
        current.current = null;
        setRequest(undefined);
        setActive(false);
        setView(undefined);
        session.release(session.intent);
    };
    const cancel = () => {
        const session = current.current;
        if (session)
            drop(session);
    };
    useLayoutEffect(() => {
        committed.current = options;
        const session = current.current;
        if (session) {
            if (session.phase !== 'accepted' && options.model.result === session.request.baselineModel
                && selectionKey(options) !== session.selectionKey)
                session.selectionChanged = true;
            if (!coarseCurrent(session))
                drop(session);
            else if (session.phase === 'editing' && (!options.editingEnabled || !sameEditingFrame(options,session.request) || referenceKey(options)!==session.referenceKey || !baselineCurrent(session) || session.selectionChanged))
                drop(session);
            else if (session.phase === 'submitting' && options.model.result === session.request.baselineModel
                && !baselineCurrent(session))
                drop(session);
            else if (session.phase === 'accepted' && session.receipt
                && (contextKey(options.context) !== JSON.stringify([session.receipt.scopeId, session.receipt.entryId, session.receipt.navigationVersion])
                    || options.model.result !== session.receipt.model))
                drop(session);
            // During submitting, the controller publishGuard owns baseline CAS. An own
            // accepted render can precede the await continuation; do not revoke it as
            // an external edit solely because the result reference changed here.
        }
    });
    useLayoutEffect(() => () => {
        const session = current.current;
        current.current = null;
        committed.current = null;
        if (session)
            session.release(session.intent);
    }, []);
    const begin = (ids: readonly string[]) => {
        const latest = committed.current;
        if (current.current || !latest?.canEdit || !latest.editingEnabled || !latest.model.result || latest.model.dirty || !latest.context.ready
            || !latest.model.prepareDuplicateIntent || !latest.model.commitDuplicateIntent || !latest.model.releaseDuplicateIntent)
            return false;
        if (latest.transformOrientation==='cursor'&&!cadValid3dCursorRotation(latest.cursorRotation)) return false;
        if (latest.pivotMode==='cursor'&&!cadValid3dCursorPosition(latest.cursorPosition)) return false;
        const intent = latest.model.prepareDuplicateIntent(ids, latest.activeId);
        if (!intent)
            return false;
        const activeId=intent.activeId??intent.activeCopyId;
        const activeCopy=intent.copies.find(copy=>copy.id===activeId);
        const activeSource=latest.model.parameters?.components.find(component=>component.id===activeId);
        const active=activeCopy??activeSource??null;
        const orientation=activeCopy??(latest.activeObject===undefined?activeSource??null:latest.activeObject);
        const references=cadSnapshotTransformReferences({active,orientation});
        const session = {} as Session;
        const ownedRequest: CadViewportDuplicatePreviewRequest = {
            token: intent,
            baselineModel: latest.model.result,
            viewportOwner: latest.viewportOwner,
            context: latest.transformContext,
            orientation:latest.transformOrientation??'global',
            pivotMode:latest.pivotMode??'median',
            cursorPosition:latest.pivotMode==='cursor'?Object.freeze([...latest.cursorPosition!] as [number,number,number]):undefined,
            cursorRotation:latest.transformOrientation==='cursor'?Object.freeze([...latest.cursorRotation!] as [number,number,number]):undefined,
            copies: intent.items,
            activeCopyId: intent.activeCopyId,
            activeId,
            references,
            isCurrent: () => coarseCurrent(session),
            isSubmissionCurrent: () => coarseCurrent(session),
            onSubmit: async (delta, viewportGuard) => {
                if (session.phase !== 'editing' || !committed.current?.editingEnabled || !sameEditingFrame(committed.current,session.request) || referenceKey(committed.current)!==session.referenceKey || !baselineCurrent(session))
                    return false;
                session.phase = 'submitting';
                setView(previous => current.current === session && previous ? Object.freeze({ ...previous, phase: 'submitting' }) : previous);
                const mayPublish = () => {
                    if (!baselineCurrent(session))
                        return false;
                    try {
                        if (!session.detached && viewportGuard() !== true)
                            return false;
                    }
                    catch {
                        return false;
                    }
                    return baselineCurrent(session);
                };
                let receipt: CadDuplicateIntentCommitReceipt | false;
                try {
                    receipt = await session.commit(intent, delta, { publishGuard: mayPublish });
                }
                catch {
                    const latest = committed.current;
                    const report = coarseCurrent(session) ? latest?.onError : undefined;
                    drop(session);
                    report?.(latest?.model.error || 'The CAD modeling service could not complete this request.');
                    return false;
                }
                if (!coarseCurrent(session))
                    return false;
                if (!receipt) {
                    const message = committed.current?.model.error;
                    drop(session);
                    if (message)
                        committed.current?.onError?.(message);
                    return false;
                }
                session.phase = 'accepted';
                if (!session.detached)
                    setView(previous => current.current === session && previous ? Object.freeze({ ...previous, phase: 'accepted' }) : previous);
                session.receipt = receipt;
                if (receipt.selectionApplied && !session.selectionChanged)
                    committed.current?.onSelectCopies(receipt.selectedIds??receipt.createdIds, receipt.activeId);
                if (session.detached)
                    drop(session);
                return receipt;
            },
            onRelease: reason => {
                if (current.current !== session)
                    return;
                if (reason === 'detached' && session.phase === 'submitting' && coarseCurrent(session)) {
                    // Presentation can retire after confirmation. Keep the owned
                    // request/ACK alive; this never starts another Move on return.
                    session.detached = true;
                    setRequest(undefined);
                    setView(undefined);
                    return;
                }
                drop(session);
            },
        };
        Object.assign(session, {
            intent, phase: 'editing', ownerKey: latest.ownerKey, viewportOwner: latest.viewportOwner,
            authority: latest.model.setSelectedId, baselineKey: JSON.stringify(latest.model.getDocumentSnapshot(false)),
            contextKey: contextKey(latest.context), selectionKey: selectionKey(latest), referenceKey: referenceKey(latest), selectionChanged: false, detached: false,
            release: latest.model.releaseDuplicateIntent, commit: latest.model.commitDuplicateIntent, request: ownedRequest,
        });
        current.current = session;
        setRequest(ownedRequest);
        setActive(true);
        setView(Object.freeze({
            items: Object.freeze(intent.copies.map(copy => Object.freeze({ id: copy.id, label: intent.names[copy.id] ?? copy.id }))),
            activeId,
            phase: 'editing',
        }));
        return true;
    };
    const interceptUndo = () => {
        const session = current.current;
        if (!session)
            return false;
        const consume = session.phase !== 'accepted';
        drop(session);
        return consume;
    };
    const canBegin = !active && options.canEdit && options.editingEnabled && !!options.model.result && !options.model.dirty && options.context.ready
        && !!options.model.prepareDuplicateIntent && !!options.model.commitDuplicateIntent && !!options.model.releaseDuplicateIntent;
    return { begin, request, cancel, interceptUndo, active, canBegin, view };
}
