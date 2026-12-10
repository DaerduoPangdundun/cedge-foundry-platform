import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import type {CadModelingController} from '../modeling/useCadModeling';

type DeletionModel = Pick<CadModelingController,
  'historyContext' | 'parameters' | 'result' | 'busy' | 'removeComponent' | 'removeComponents'>;

type DeleteIntent = {
  token: object;
  ids: string[];
  context: DeletionModel['historyContext'];
};

/** One confirmation owns the selected objects and the committed history scope. */
export function useCadModelDeletion({projectId, mode, canEdit, sourceReadOnly, sourceBound, model, canMutate}: {
  projectId: string;
  mode: 'drawing' | 'model';
  canEdit: boolean;
  sourceReadOnly: boolean;
  sourceBound: boolean;
  model: DeletionModel;
  canMutate: () => boolean;
}) {
  const {historyContext, parameters, result, busy} = model;
  const owner = useMemo(() => ({}), [projectId, historyContext?.scopeId, historyContext?.entryId,
    historyContext?.navigationVersion, parameters, result, mode, canEdit, sourceReadOnly, sourceBound, busy]);
  const {token, isCurrent} = useCadDraftActivation(owner);
  const [deleteIntent, setDeleteIntent] = useState<DeleteIntent>();
  const pending = useRef<DeleteIntent>();

  function closeDelete(intent: DeleteIntent | undefined) {
    if (!intent || pending.current !== intent) return;
    pending.current = undefined;
    setDeleteIntent(previous => previous === intent ? undefined : previous);
  }

  useLayoutEffect(() => {
    if (deleteIntent && !isCurrent(deleteIntent.token)) closeDelete(deleteIntent);
  });

  function canDelete() {
    return mode === 'model' && canEdit && !sourceReadOnly && !sourceBound && !busy && canMutate();
  }

  function requestDelete(ids: readonly string[]) {
    if (!canDelete() || !isCurrent(token) || !ids.length) return;
    const known = new Set(parameters?.components.map(component => component.id));
    if (ids.some(id => !known.has(id)) || new Set(ids).size !== ids.length) return;
    const intent = {token, ids: [...ids], context: historyContext ? {...historyContext} : undefined};
    pending.current = intent;
    setDeleteIntent(intent);
  }

  function confirmDelete(intent: DeleteIntent | undefined) {
    if (!intent || pending.current !== intent) return;
    const current = isCurrent(intent.token) && canDelete();
    closeDelete(intent);
    if (!current) return;
    const context: [] | [NonNullable<DeleteIntent['context']>] = intent.context ? [intent.context] : [];
    if (intent.ids.length > 1) model.removeComponents(intent.ids, ...context);
    else model.removeComponent(intent.ids[0], ...context);
  }

  return {deleteIntent, requestDelete, confirmDelete, closeDelete};
}
