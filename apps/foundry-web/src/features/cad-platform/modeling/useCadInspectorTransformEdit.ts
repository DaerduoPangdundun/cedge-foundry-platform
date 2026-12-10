import {useLayoutEffect, useRef, useState} from 'react';
import type {CadInspectorTransformAxisCommit} from './cadInspectorComponentCommit';
import type {CadModelingController} from './useCadModeling';

/** Snapshot ownership for selected-object transform-property edits. */
export function useCadInspectorTransformEdit({model, ownerKey, canEdit, visibleIds}: {
  model:CadModelingController; ownerKey:string; canEdit:boolean;
  /** User visibility, independently of the viewport's Local View projection. */
  visibleIds?:readonly string[];
}) {
  const component = model.selectedComponent, context = model.historyContext;
  const selectedTransformIds = [...(model.selectedIds ?? (model.selectedId ? [model.selectedId] : []))];
  const visibleTransformIds = new Set(visibleIds ?? model.parameters?.components.map(item => item.id) ?? []);
  const targetTransformIds = selectedTransformIds.filter(id => visibleTransformIds.has(id));
  const transformMembers = new Set([model.selectedId, ...targetTransformIds]);
  const originalTransformComponents = model.parameters?.components.filter(item => transformMembers.has(item.id)) ?? [];
  const transformSelectionOwner = JSON.stringify([ownerKey, model.selectionRevision ?? null,
    selectedTransformIds, targetTransformIds, originalTransformComponents]);
  type TransformBaseline = Omit<CadInspectorTransformAxisCommit, 'kind' | 'channel' | 'axis' | 'mode' | 'value' | 'publishGuard'>;
  const transformCommitted = useRef<{key:string;model:CadModelingController;baseline:TransformBaseline} | null>(null);
  const [transformFailure, setTransformFailure] = useState<string>();
  const canCommitTransformSelection = Boolean(canEdit && !model.busy && !model.source && component
    && context?.entryId && model.commitInspectorComponent && Number.isSafeInteger(model.selectionRevision));
  useLayoutEffect(() => {
    const revision = model.selectionRevision;
    if (!canCommitTransformSelection || !context?.entryId || !component || typeof revision !== 'number') {
      transformCommitted.current = null;
      return;
    }
    const committed = {key:transformSelectionOwner, model, baseline:{
      scopeId:context.scopeId, entryId:context.entryId, navigationVersion:context.navigationVersion,
      selectionEpoch:model.selectionEpoch, selectionRevision:revision, id:component.id,
      selectedIds:[...selectedTransformIds], targetIds:[...targetTransformIds],
      originalComponents:structuredClone(originalTransformComponents),
    }};
    transformCommitted.current = committed;
    return () => {if (transformCommitted.current === committed) transformCommitted.current = null;};
  });
  function commitTransformSelection(
    channel:CadInspectorTransformAxisCommit['channel'], axis:0|1|2, value:number,
    mode:CadInspectorTransformAxisCommit['mode'], owner:string,
  ):boolean {
    const committed = transformCommitted.current;
    if (!committed || committed.key !== owner || !canCommitTransformSelection) return false;
    const commit = committed.model.commitInspectorComponent;
    if (!commit) return false;
    const accepted = commit({...committed.baseline, kind:'transform-axis', channel, axis, value, mode,
      publishGuard:() => transformCommitted.current === committed && canCommitTransformSelection});
    setTransformFailure(accepted ? undefined : owner);
    return accepted;
  }
  return {ownerKey:transformSelectionOwner, available:canCommitTransformSelection,
    count:originalTransformComponents.length, failed:transformFailure===transformSelectionOwner,
    commit:commitTransformSelection};
}
