import { NotepadEditorCanvas } from "./NotepadEditorCanvas";
import { NotepadEditorDialogs } from "./NotepadEditorDialogs";
import { NotepadEditorRibbon } from "./NotepadEditorRibbon";
import type { NotepadEditorProps } from "./notepadEditorContracts";
import { useNotepadEditorComposition } from "./useNotepadEditorComposition";

export type {
  NotepadAiInlineSuggestionPort,
  NotepadEditorContextSnapshot,
  NotepadEditorProps
} from "./notepadEditorContracts";

export function NotepadEditor(props: NotepadEditorProps) {
  const controller = useNotepadEditorComposition(props);
  const { advancedFontOpen, formatPainterActive, formatPainterLocked, i18n } = controller;

  return (
    <section
      className={`notepad-editor-app notepad-editor${formatPainterActive ? " is-format-painter-active" : ""}${formatPainterLocked ? " is-format-painter-locked" : ""}${advancedFontOpen ? " is-font-dialog-open" : ""}`}
      aria-label={i18n.t("notepad.editorAria")}
    >
      <NotepadEditorRibbon controller={controller} />
      <NotepadEditorCanvas controller={controller} />
      <NotepadEditorDialogs controller={controller} />
    </section>
  );
}
