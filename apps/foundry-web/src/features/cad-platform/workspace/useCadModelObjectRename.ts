import {cadNormalizeModelObjectName} from '../modeling/cadModelObjectName';
import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {cadDisplayObjectName} from '../i18n/cadEditorCopy';
import type {CadModelingController} from '../modeling/useCadModeling';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import type {CadBeginRename, CadRenameSession} from './cadRenameSession';

type Options = {projectId: string; model: CadModelingController; locale: string; enabled: boolean};
type Committed = Options & {token: object};

/** Bind an explicit row's text to its committed document, independently of selection. */
export function useCadModelObjectRename(options: Options) {
  const {projectId, model, enabled} = options, context = model.historyContext;
  const owner = useMemo(() => ({}), [projectId, model.setSelectedId,
    context?.scopeId, context?.navigationVersion, enabled]);
  const {token, isCurrent} = useCadDraftActivation(owner);
  const ownerKey = useMemo(() => crypto.randomUUID(), [token]);
  const committed = useRef<Committed>();
  const sessions = useRef(new Set<CadRenameSession>());
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    committed.current = {...options, token};
    // Child layout precedes this provider's layout. Notify children when the newly
    // committed fallback/locale retires a session; custom aliases remain valid.
    let retired = false;
    for (const session of sessions.current) if (!session.isCurrent()) {
      session.release?.();
      retired = true;
    }
    if (retired) refresh(version => version + 1);
  });

  const beginRename: CadBeginRename = id => {
    const start = committed.current;
    if (!isCurrent(token) || start?.token !== token || !start.enabled || start.model.busy) return null;
    const component = start.model.parameters?.components.find(item => item.id === id);
    const capture = start.model.captureModelObjectName, commit = start.model.commitModelObjectName;
    const ownsIntent = start.model.isModelObjectNameIntentCurrent;
    if (!component || !capture || !commit || !ownsIntent) return null;
    const intent = capture(id), presented = start.model.historyContext;
    // An old row event must not mint a new-document intent between ACK and layout.
    if (!intent || intent.scopeId !== presented?.scopeId || intent.navigationVersion !== presented.navigationVersion) return null;
    const initialText = cadDisplayObjectName(start.model.objectNames, component, start.locale);
    const absent = !Object.hasOwn(start.model.objectNames, id);
    if (intent.originalName.present !== !absent
      || intent.originalName.present && intent.originalName.value !== start.model.objectNames[id]) return null;
    let released = false;
    const current = () => {
      const latest = committed.current;
      if (released || !isCurrent(token) || latest?.token !== token || !latest.enabled || !ownsIntent(intent)) return false;
      const row = latest.model.parameters?.components.find(item => item.id === id);
      if (!row) return false;
      return !absent || cadDisplayObjectName(latest.model.objectNames, row, latest.locale) === initialText;
    };
    const session: CadRenameSession = {
      id, initialText, isCurrent: current,
      commit: text => {
        const latest = committed.current;
        if (!current() || !latest || latest.model.busy) return false;
        const name = cadNormalizeModelObjectName(text);
        // Leaving a localized default untouched must not materialize a stored alias.
        if (!name || name === initialText) return true;
        return commit({intent, name, publishGuard: current});
      },
      release: () => {released = true; sessions.current.delete(session);},
    };
    sessions.current.add(session);
    return session;
  };
  return {beginRename, ownerKey};
}
