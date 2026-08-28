import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export interface NotepadInlineAiSuggestion {
  id: string;
  keyboardHint: string;
  position: number;
  text: string;
  onAccept: () => void;
  onDismiss: () => void;
}

interface NotepadInlineAiPluginState {
  suggestion: NotepadInlineAiSuggestion | null;
  decorations: DecorationSet;
}

interface NotepadInlineAiPluginMeta {
  suggestion: NotepadInlineAiSuggestion | null;
}

const NOTEPAD_INLINE_AI_PLUGIN_KEY = new PluginKey<NotepadInlineAiPluginState>("notepadInlineAi");

export const NotepadInlineAi = Extension.create({
  name: "notepadInlineAi",
  priority: 1_000,

  addProseMirrorPlugins() {
    return [createNotepadInlineAiPlugin()];
  }
});

export function createNotepadInlineAiPlugin(): Plugin<NotepadInlineAiPluginState> {
  return new Plugin<NotepadInlineAiPluginState>({
    key: NOTEPAD_INLINE_AI_PLUGIN_KEY,
    state: {
      init: () => emptyState(),
      apply: (transaction, current, _oldState, nextState) => {
        const meta = transaction.getMeta(NOTEPAD_INLINE_AI_PLUGIN_KEY) as NotepadInlineAiPluginMeta | undefined;
        if (meta) return stateForSuggestion(nextState.doc, meta.suggestion);
        if (current.suggestion && (transaction.docChanged || transaction.selectionSet)) return emptyState();
        return current;
      }
    },
    props: {
      decorations: (state) => NOTEPAD_INLINE_AI_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty,
      handleKeyDown: (view, event) => handleSuggestionKeyDown(view, event)
    }
  });
}

export function setNotepadInlineAiSuggestion(
  editor: Editor,
  suggestion: NotepadInlineAiSuggestion | null
): void {
  const normalized = suggestion && normalizeSuggestion(editor, suggestion);
  const current = NOTEPAD_INLINE_AI_PLUGIN_KEY.getState(editor.state)?.suggestion ?? null;
  if (!normalized && !current) return;
  if (normalized && current
    && normalized.id === current.id
    && normalized.position === current.position
    && normalized.text === current.text) return;
  editor.view.dispatch(editor.state.tr
    .setMeta(NOTEPAD_INLINE_AI_PLUGIN_KEY, { suggestion: normalized })
    .setMeta("addToHistory", false));
}

function handleSuggestionKeyDown(view: EditorView, event: KeyboardEvent): boolean {
  const suggestion = NOTEPAD_INLINE_AI_PLUGIN_KEY.getState(view.state)?.suggestion;
  if (!suggestion || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (event.key !== "Tab" && event.key !== "Escape") return false;
  event.preventDefault();
  view.dispatch(view.state.tr
    .setMeta(NOTEPAD_INLINE_AI_PLUGIN_KEY, { suggestion: null })
    .setMeta("addToHistory", false));
  if (event.key === "Tab") suggestion.onAccept();
  else suggestion.onDismiss();
  return true;
}

function normalizeSuggestion(
  editor: Editor,
  suggestion: NotepadInlineAiSuggestion
): NotepadInlineAiSuggestion | null {
  const keyboardHint = suggestion.keyboardHint.trim();
  if (!suggestion.id || !suggestion.text.trim() || !keyboardHint || !Number.isInteger(suggestion.position)) return null;
  if (suggestion.position < 0 || suggestion.position > editor.state.doc.content.size) return null;
  return { ...suggestion, keyboardHint };
}

function stateForSuggestion(
  document: Parameters<typeof DecorationSet.create>[0],
  suggestion: NotepadInlineAiSuggestion | null
): NotepadInlineAiPluginState {
  if (!suggestion || suggestion.position < 0 || suggestion.position > document.content.size) return emptyState();
  const decoration = Decoration.widget(suggestion.position, () => {
    const element = globalThis.document.createElement("span");
    element.className = "notepad-ai-inline-suggestion";
    element.contentEditable = "false";
    element.dataset.notepadAiInlineSuggestion = suggestion.id;
    element.dataset.notepadAiInlineKeyboardHint = suggestion.keyboardHint;
    element.textContent = suggestion.text;
    element.setAttribute("aria-label", `${suggestion.text} ${suggestion.keyboardHint}`);
    return element;
  }, {
    key: `notepad-inline-ai:${suggestion.id}`,
    side: 1
  });
  return {
    suggestion,
    decorations: DecorationSet.create(document, [decoration])
  };
}

function emptyState(): NotepadInlineAiPluginState {
  return { suggestion: null, decorations: DecorationSet.empty };
}
