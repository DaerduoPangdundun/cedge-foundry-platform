// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import {
  useNotepadEditorReferenceState,
  type NotepadEditorReferenceState
} from "./useNotepadEditorReferenceState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("clears document-bound reference drafts when the active document changes", () => {
  const element = document.createElement("div");
  const root = createRoot(element);
  let current: NotepadEditorReferenceState | null = null;

  function Harness({ documentId }: { documentId: string }) {
    current = useNotepadEditorReferenceState(documentId);
    return null;
  }

  act(() => root.render(<Harness documentId="document-a" />));
  const initial = current as unknown as NotepadEditorReferenceState;

  act(() => {
    initial.setBookmarkName("old-bookmark");
    initial.setReferenceTargetId("node-from-document-a");
    initial.setCitationTitle("Old citation");
    initial.setCitationSourceId("source-from-document-a");
    initial.setNoteText("Old footnote");
  });

  act(() => root.render(<Harness documentId="document-b" />));
  const next = current as unknown as NotepadEditorReferenceState;

  expect(next.bookmarkName).toBe("");
  expect(next.referenceTargetId).toBe("");
  expect(next.citationTitle).toBe("");
  expect(next.citationSourceId).toBe("");
  expect(next.noteText).toBe("");

  act(() => root.unmount());
});
