import {CadInspectorEditingFocusContext,type CadInspectorEditingFocusCapture} from './useCadInspectorEditingFocus';
import {cadNormalizeModelObjectName} from './cadModelObjectName';
import {useContext, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent,type FocusEvent} from 'react';
import {useCadDraftActivation} from './useCadDraftActivation';
import type {CadModelComponent} from './cadModelingContracts';
import type {CadModelingController} from './useCadModeling';
import type {CadInspectorNameBaseline} from './cadInspectorComponentCommit';

type Options = {
  model: CadModelingController;
  component: CadModelComponent | undefined;
  displayName: string;
  ownerKey: string | undefined;
  canEdit: boolean;
  editingFocus?: CadInspectorEditingFocusCapture;
};
type Draft = {token: object; text: string};
type Committed = Options & {token: object; baseline: CadInspectorNameBaseline};

/** Explicit name transaction; a localized fallback is never a stored name slot. */
export function useCadInspectorNameDraft(options: Options) {
  const {model, component, displayName, ownerKey, canEdit} = options;
  const inheritedFocus = useContext(CadInspectorEditingFocusContext);
  const focusPort = options.editingFocus ?? inheritedFocus;
  const exitHandle = useRef<ReturnType<NonNullable<typeof focusPort>['capture']>>();
  const authority = typeof model.setSelectedId === 'function' ? model.setSelectedId : model.renameComponent;
  const stored = component && Object.hasOwn(model.objectNames, component.id)
    && typeof model.objectNames[component.id] === 'string';
  const baseline: CadInspectorNameBaseline = stored && component
    ? {present: true, value: model.objectNames[component.id]!} : {present: false};
  const nameKey = JSON.stringify(baseline);
  const context = model.historyContext;
  // Ordinary entry/height/TRS changes and busy do not define a different name owner.
  const owner = useMemo(() => ({}), [
    ownerKey, authority, context?.scopeId, context?.navigationVersion,
    model.selectedId, model.selectionEpoch, component?.id, component?.kind, nameKey, displayName, canEdit,
  ]);
  const widgetKey = useMemo(() => crypto.randomUUID(), [owner]);
  const {token, isCurrent} = useCadDraftActivation(owner);
  const committed = useRef<Committed>();
  const editing = useRef<Draft>();
  const editToken = useRef<object>();
  const skipBlur = useRef<object>();
  const [draft, setDraft] = useState<Draft>();

  useLayoutEffect(() => {
    if (editToken.current !== token) {
      editing.current = undefined;
      exitHandle.current = undefined;
      editToken.current = token;
    }
    const next = {...options, token, baseline};
    committed.current = next;
    return () => { if (committed.current === next) committed.current = undefined; };
  });

  function current() {
    const latest = committed.current;
    return isCurrent(token) && latest?.token === token && latest.canEdit && !latest.model.busy
      && latest.component && latest.model.selectedId === latest.component.id ? latest : undefined;
  }
  function clear(pending: Draft) {
    if (editing.current !== pending) return;
    editing.current = undefined;
    setDraft(undefined);
  }
  function change(text: string) {
    if (!current()) return;
    const next = {token, text};
    editing.current = next;
    setDraft(next);
  }
  function cancel() {
    if (!current()) return;
    editing.current = undefined;
    setDraft(undefined);
  }
  function commit(): boolean {
    const latest = current(), pending = editing.current;
    if (!latest?.component || !pending || pending.token !== token) return false;
    const normalized = cadNormalizeModelObjectName(pending.text);
    if (!normalized) { clear(pending); return false; }
    if (normalized === latest.displayName) { clear(pending); return true; }
    const context = latest.model.historyContext, submit = latest.model.commitInspectorComponent;
    if (!context || !submit || !Number.isSafeInteger(latest.model.selectionEpoch) || latest.model.selectionEpoch < 0) return false;
    const accepted = submit({kind: 'name', scopeId: context.scopeId, selectionEpoch: latest.model.selectionEpoch,
      navigationVersion: context.navigationVersion, id: latest.component.id,
      originalName: {...latest.baseline}, name: normalized,
      publishGuard: () => current() === latest});
    if (accepted) clear(pending);
    return accepted;
  }
  function focus(event: FocusEvent<HTMLInputElement>) {
    skipBlur.current = undefined;
    exitHandle.current = current() ? focusPort?.capture(event.currentTarget) : undefined;
  }
  function blur() {
    exitHandle.current = undefined;
    if (skipBlur.current === token) { skipBlur.current = undefined; return; }
    commit();
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation();
    const finishFocus = !event.repeat && !event.nativeEvent.isComposing && current()
      ? exitHandle.current?.prepareExit(event.currentTarget, event.key === 'Escape' ? 'cancel' : 'confirm') : undefined;
    exitHandle.current = undefined;
    try {
      if (event.key === 'Enter') commit(); else cancel();
      // Only an actual focus-owned exit may suppress its following blur.
      skipBlur.current = document.activeElement === event.currentTarget ? token : undefined;
      event.currentTarget.blur();
      finishFocus?.finish();
    } finally {finishFocus?.cancel();}
  }
  return {widgetKey, text: draft?.token === token ? draft.text : displayName, change, commit, cancel, focus, blur, keyDown};
}
