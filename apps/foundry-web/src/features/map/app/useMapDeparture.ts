import { useCallback, useLayoutEffect, useRef } from "react";
import { useProductDepartureGuard } from "../../../components/layout/ProductContextActions";
import type { useMapAppController } from "./useMapAppController";

type MapDepartureEditor = Pick<ReturnType<typeof useMapAppController>,
  "embedded" | "getPendingSave" | "handleSaveClick" | "mapResource" | "mapTitle" | "readChanges" | "saveConflict" | "saveMap"
>;

type CommittedMapEditor = { editor: MapDepartureEditor; revision: number };

export async function saveMapBeforeDeparture(currentEditor: () => CommittedMapEditor): Promise<boolean> {
  const pending = currentEditor().editor.getPendingSave();
  let completed = pending ? await pending : undefined;
  if (pending && !completed) return false;
  while (true) {
    const { editor, revision } = currentEditor();
    const changes = editor.readChanges();
    if (!changes.dirty) return !completed?.resource || completed.revision === changes.revision;
    // A state update can precede React's render. Wait for the next navigation intent
    // instead of saving the previous render under the new revision number.
    if (changes.revision !== revision) return false;
    const resource = completed?.resource ?? editor.mapResource;
    if (!resource || editor.saveConflict) {
      editor.handleSaveClick();
      return false;
    }
    completed = await editor.saveMap(editor.mapTitle, undefined, true, resource);
    if (!completed?.resource) return false;
  }
}

export function useMapDeparture(editor: MapDepartureEditor) {
  const committedEditor = useRef({ editor, revision: editor.readChanges().revision });
  const pendingDeparture = useRef<Promise<boolean> | null>(null);
  useLayoutEffect(() => {
    committedEditor.current = { editor, revision: editor.readChanges().revision };
  }, [editor]);
  const guard = useCallback(() => {
    if (!pendingDeparture.current) {
      pendingDeparture.current = saveMapBeforeDeparture(() => committedEditor.current).finally(() => {
        pendingDeparture.current = null;
      });
    }
    return pendingDeparture.current;
  }, []);
  useProductDepartureGuard(editor.embedded ? null : guard);
}
