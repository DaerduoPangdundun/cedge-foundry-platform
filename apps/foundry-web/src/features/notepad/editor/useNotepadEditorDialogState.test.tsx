// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import {
  useNotepadEditorDialogState,
  type NotepadEditorDialogState
} from "./useNotepadEditorDialogState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("closes dialogs and discards operation results when the document changes", () => {
  const root = createRoot(document.createElement("div"));
  let current: NotepadEditorDialogState | null = null;

  function Harness({ documentId }: { documentId: string }) {
    current = useNotepadEditorDialogState(documentId);
    return null;
  }

  act(() => root.render(<Harness documentId="document-a" />));
  const initial = current as unknown as NotepadEditorDialogState;

  act(() => {
    initial.setAdvancedFontOpen(true);
    initial.setFontDialogError("old font error");
    initial.setPageSetupDialogOpen(true);
    initial.setPageSetupError("old page setup error");
    initial.setColumnDialogOpen(true);
    initial.setStatisticsDialogOpen(true);
    initial.setInterchangeError("old import error");
    initial.setDocxBusy(true);
    initial.setDocxError("old DOCX error");
    initial.setImageUploading(true);
  });

  act(() => root.render(<Harness documentId="document-b" />));
  const next = current as unknown as NotepadEditorDialogState;

  expect(next.advancedFontOpen).toBe(false);
  expect(next.fontDialogError).toBeNull();
  expect(next.pageSetupDialogOpen).toBe(false);
  expect(next.pageSetupError).toBeNull();
  expect(next.columnDialogOpen).toBe(false);
  expect(next.statisticsDialogOpen).toBe(false);
  expect(next.interchangeError).toBeNull();
  expect(next.docxBusy).toBe(false);
  expect(next.docxError).toBeNull();
  expect(next.imageUploading).toBe(false);

  act(() => root.unmount());
});
