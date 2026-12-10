import {useLayoutEffect, useRef, useState} from 'react';
import type {CadBeginRename, CadRenameSession} from './cadRenameSession';

export interface CadRenameEditorOptions {
  beginRename?: CadBeginRename;
  onRename?: (id: string, text: string) => void;
  ownerKey?: string;
  disabled: boolean;
  targetExists: (id: string) => boolean;
  maxLength: number;
}

type Edit = {
  token: object;
  key: number;
  id: string;
  text: string;
  ownerKey: string | undefined;
  session: CadRenameSession;
  committing: boolean;
};

/** Captures the producer once; later callbacks cannot inherit earlier text. */
export function useCadRenameEditor(options: CadRenameEditorOptions) {
  const committed = useRef<CadRenameEditorOptions>();
  const mounted = useRef(false), active = useRef<Edit>();
  const beginning = useRef<object>(), sequence = useRef(0);
  const [editing, setEditing] = useState<Edit>();

  function release(session: CadRenameSession) {
    try { session.release?.(); } catch { /* Presentation cleanup cannot revive an edit. */ }
  }
  function retire(edit: Edit) {
    if (active.current !== edit) return;
    active.current = undefined;
    setEditing(current => current?.token === edit.token ? undefined : current);
    release(edit.session);
  }
  function valid(edit: Edit) {
    const current = committed.current;
    if (!mounted.current || active.current !== edit || !current
      || current.ownerKey !== edit.ownerKey || !current.targetExists(edit.id)) return false;
    try { return edit.session.isCurrent() === true; } catch { return false; }
  }

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      beginning.current = undefined;
      const previous = active.current;
      if (previous) retire(previous);
      committed.current = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    committed.current = options;
    const previous = active.current;
    if (previous && !valid(previous)) retire(previous);
  });

  function begin(id: string, initialText: string) {
    const current = committed.current;
    if (!mounted.current || !current || current.disabled || !current.targetExists(id)) return false;
    const nonce = {};
    beginning.current = nonce;
    const previous = active.current;
    if (previous) retire(previous);
    let session: CadRenameSession | null = null;
    try {
      if (current.beginRename) session = current.beginRename(id);
      else if (current.onRename) {
        const callback = current.onRename;
        session = {id, initialText, isCurrent: () => true,
          commit: text => { callback(id, text); return true; }};
      }
    } catch { return false; }
    if (!session) return false;
    if (!mounted.current || beginning.current !== nonce || committed.current !== current
      || session.id !== id || typeof session.initialText !== 'string') {
      release(session);
      return false;
    }
    const next: Edit = {token: {}, key: ++sequence.current, id, text: session.initialText,
      ownerKey: current.ownerKey, session, committing: false};
    active.current = next;
    if (!valid(next)) { retire(next); return false; }
    setEditing(next);
    return true;
  }
  function change(token: object, text: string) {
    const current = active.current;
    if (!current || current.token !== token || !valid(current) || committed.current?.disabled || current.committing) return;
    current.text = text;
    setEditing({...current});
  }
  function cancel(token?: object) {
    beginning.current = undefined;
    const current = active.current;
    if (current && (token === undefined || current.token === token)) retire(current);
  }
  function finish(token: object): boolean {
    const current = active.current;
    if (!current || current.token !== token) return false;
    if (!valid(current)) { retire(current); return true; }
    const config = committed.current!;
    if (config.disabled || current.committing) return false;
    const value = current.text.trim();
    if (!value || value.length > config.maxLength || value === current.session.initialText) {
      retire(current);
      return true;
    }
    current.committing = true;
    let accepted = false;
    try { accepted = current.session.commit(value) === true; } catch { /* Retain a current rejected draft. */ }
    current.committing = false;
    // An earlier Enter must not move focus out of a reentrantly opened editor.
    if (active.current !== current) return false;
    if (accepted || !valid(current)) { retire(current); return true; }
    return false;
  }

  return {editing, begin, change, cancel, finish};
}
