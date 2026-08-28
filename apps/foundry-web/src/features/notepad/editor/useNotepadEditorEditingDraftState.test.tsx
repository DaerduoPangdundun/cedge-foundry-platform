// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import {
  useNotepadEditorEditingDraftState,
  type NotepadEditorEditingDraftState
} from "./useNotepadEditorEditingDraftState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("clears pending editor commands before another document becomes active", () => {
  const root = createRoot(document.createElement("div"));
  let current: NotepadEditorEditingDraftState | null = null;

  function Harness({ documentId }: { documentId: string }) {
    current = useNotepadEditorEditingDraftState(documentId);
    return null;
  }

  act(() => root.render(<Harness documentId="document-a" />));
  const initial = current as unknown as NotepadEditorEditingDraftState;

  act(() => {
    initial.setLinkDialogOpen(true);
    initial.setLinkUrl("https://document-a.example");
    initial.setCommentBody("Comment for document A");
    initial.setCommentReplyByThread({ "thread-a": "Reply for document A" });
    initial.setTrackedReplacement("Replacement for document A");
    initial.setFindQuery("document A");
    initial.setReplaceValue("document B");
    initial.setActiveMatchIndex(4);
    initial.setRubyAnnotation("旧注音");
    initial.setPasteSpecialOpen(true);
    initial.setPasteSpecialMode("plain");
  });

  act(() => root.render(<Harness documentId="document-b" />));
  const next = current as unknown as NotepadEditorEditingDraftState;

  expect(next.linkDialogOpen).toBe(false);
  expect(next.linkUrl).toBe("");
  expect(next.commentBody).toBe("");
  expect(next.commentReplyByThread).toEqual({});
  expect(next.trackedReplacement).toBe("");
  expect(next.findQuery).toBe("");
  expect(next.replaceValue).toBe("");
  expect(next.activeMatchIndex).toBe(-1);
  expect(next.rubyAnnotation).toBe("");
  expect(next.pasteSpecialOpen).toBe(false);
  expect(next.pasteSpecialMode).toBe("formatted");

  act(() => root.unmount());
});
