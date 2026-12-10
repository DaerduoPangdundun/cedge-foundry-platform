import {useCadDraftActivation} from './useCadDraftActivation';
import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {CadProfile} from './cadModelingContracts';
import type {CadModelingController} from './useCadModeling';

type Options = {
  model: CadModelingController;
  profile: CadProfile | undefined;
  ownerKey: string | undefined;
  canEdit: boolean;
  invalidPoints: string;
};
type Draft = {token: object; text: string; error: string};
type Committed = Options & {token: object; mounted: boolean};

/** Explicit Apply draft: owner changes revoke it; ordinary edits retain it. */
export function useCadProfilePointsDraft(options: Options) {
  const {model, profile, ownerKey, canEdit} = options;
  const authority = typeof model.setSelectedId === 'function'
    ? model.setSelectedId : model.updateComponent;
  const pointsKey = JSON.stringify(profile?.points ?? null);
  const context = model.historyContext;
  // Entry changes also describe ordinary height/TRS/name edits. Navigation has
  // its own version, while imports/new documents have a new scope.
  const owner = useMemo(() => ({}), [
    ownerKey, authority, context?.scopeId, context?.navigationVersion,
    model.selectedId, model.selectionEpoch, profile?.id, pointsKey, canEdit,
  ]);
  const activation = useCadDraftActivation(owner);
  const token = activation.token;
  const committed = useRef<Committed>();
  const editing = useRef<Draft>();
  const [draft, setDraft] = useState<Draft>();
  const [focused,setFocused]=useState<object>();
  const initialText = profile?.points.map(point => point.map(value=>focused===token?String(value):String(Number(value.toFixed(6)))).join(', ')).join('\n') ?? '';
  const text = draft?.token === token ? draft.text : initialText;
  const error = draft?.token === token ? draft.error : '';

  useLayoutEffect(() => {
    if (committed.current?.token !== token) editing.current = undefined;
    committed.current = {...options, token, mounted: true};
  });
  useLayoutEffect(() => () => {
    if (committed.current) committed.current.mounted = false;
    editing.current = undefined;
  }, []);

  function current() {
    const latest = committed.current;
    return activation.isCurrent(token) && latest?.mounted && latest.token === token && latest.canEdit
      && !latest.model.busy && latest.profile
      && latest.model.selectedId === latest.profile.id
      ? latest : undefined;
  }
  function change(nextText: string) {
    const latest = current();
    if (!latest) return;
    const next = {token: latest.token, text: nextText, error: ''};
    editing.current = next;
    setDraft(next);
  }
  function apply(): boolean {
    const latest = current(), pending = editing.current;
    if (!latest?.profile || !pending || pending.token !== latest.token) return false;
    // Keep the existing explicit-Apply parser/limits; no new geometry validation.
    const parsed = pending.text.trim().split(/\r?\n/u)
      .map(line => line.trim().split(/[,，\s]+/u).map(Number));
    if (parsed.length < 3 || parsed.length > 256
      || parsed.some(point => point.length !== 2 || point.some(value => !Number.isFinite(value)))) {
      const next = {...pending, error: latest.invalidPoints};
      editing.current = next;
      setDraft(next);
      return false;
    }
    const context=latest.model.historyContext,commit=latest.model.commitInspectorComponent;
    if(!context||!commit||!Number.isSafeInteger(latest.model.selectionEpoch)||latest.model.selectionEpoch<0)return false;
    const applied=commit({kind:'profile-points',scopeId:context.scopeId,navigationVersion:context.navigationVersion,selectionEpoch:latest.model.selectionEpoch,
      id:latest.profile.id,originalPoints:latest.profile.points,points:parsed as [number,number][],
      publishGuard:()=>current()!==undefined});
    if(!applied)return false;
    if(editing.current===pending){editing.current=undefined;setDraft(undefined);}
    return true;
  }
  return {text, error, change, apply, focus:()=>setFocused(token),blur:()=>setFocused(undefined)};
}
