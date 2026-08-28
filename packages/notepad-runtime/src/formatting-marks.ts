import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const NOTEPAD_FORMATTING_MARKS_PLUGIN_KEY = new PluginKey<DecorationSet>("notepadFormattingMarks");

export const NotepadFormattingMarks = Extension.create({
  name: "notepadFormattingMarks",

  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: NOTEPAD_FORMATTING_MARKS_PLUGIN_KEY,
      state: {
        init: (_, state) => formattingMarkDecorations(state.doc),
        apply: (transaction, current, _oldState, newState) => transaction.docChanged
          ? formattingMarkDecorations(newState.doc)
          : current
      },
      props: {
        decorations: (state) => NOTEPAD_FORMATTING_MARKS_PLUGIN_KEY.getState(state) ?? DecorationSet.empty
      }
    })];
  }
});

function formattingMarkDecorations(document: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  document.descendants((node, position) => {
    if (node.isText && node.text) {
      for (let index = node.text.indexOf(" "); index >= 0; index = node.text.indexOf(" ", index + 1)) {
        decorations.push(Decoration.inline(position + index, position + index + 1, {
          class: "notepad-format-space",
          "data-notepad-format-space": "true"
        }));
      }
      for (let index = node.text.indexOf("\u00a0"); index >= 0; index = node.text.indexOf("\u00a0", index + 1)) {
        decorations.push(Decoration.inline(position + index, position + index + 1, {
          class: "notepad-format-nonbreaking-space",
          "data-notepad-format-nonbreaking-space": "true"
        }));
      }
      for (let index = node.text.indexOf("\t"); index >= 0; index = node.text.indexOf("\t", index + 1)) {
        decorations.push(Decoration.inline(position + index, position + index + 1, {
          class: "notepad-format-tab",
          "data-notepad-format-tab": "true"
        }));
      }
      return false;
    }
    if (node.type.name === "hardBreak") {
      decorations.push(Decoration.widget(position + node.nodeSize, () => {
        const marker = documentNode().createElement("span");
        marker.className = "notepad-hard-break-marker";
        marker.dataset.notepadHardBreakMarker = "true";
        marker.setAttribute("aria-hidden", "true");
        return marker;
      }, {
        key: `notepad-hard-break:${String(position)}`,
        side: -1
      }));
      return false;
    }
    return true;
  });
  return DecorationSet.create(document, decorations);
}

function documentNode(): Document {
  if (typeof document === "undefined") throw new Error("Formatting mark widgets require a browser document");
  return document;
}
