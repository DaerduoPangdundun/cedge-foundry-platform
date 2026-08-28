import { afterEach, describe, expect, it } from "vitest";
import { Editor, createNotepadEditorExtensions } from "#notepad-runtime/editor";
import {
  emptyNotepadEditorSnapshot,
  notepadEditorSnapshot
} from "./notepadEditorSnapshot";

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe("Notepad editor snapshot projection", () => {
  it("provides a stable UI state before an editor instance is available", () => {
    expect(emptyNotepadEditorSnapshot).toMatchObject({
      paragraphStyle: "normal",
      fontFamily: null,
      table: false,
      currentSectionId: "root",
      currentSection: 1
    });
  });

  it("projects governed character and paragraph state without React ownership", () => {
    const text = "平台 Alpha 2026";
    editor = createEditor([{
      type: "paragraph",
      attrs: {
        nodeId: "styled-paragraph",
        paragraphStyle: "bodyFirstLine",
        textAlign: "justify",
        lineSpacingMode: "exact",
        exactLineSpacingPt: 20,
        paragraphDirection: "ltr",
        compactSpacing: true,
        leftIndentMm: 12.5,
        keepLinesTogether: true,
        keepWithNext: true,
        widowOrphanControl: false
      },
      content: [{
        type: "text",
        text,
        marks: [{ type: "bold" }, {
          type: "textStyle",
          attrs: {
            fontFamily: "Arial",
            fontSizePt: 14,
            color: "#123456",
            language: "zh-CN"
          }
        }]
      }]
    }]);
    editor.commands.setTextSelection({ from: 1, to: text.length + 1 });

    expect(notepadEditorSnapshot(editor)).toMatchObject({
      fontFamily: "Arial",
      fontFamilyMixed: false,
      fontSizePt: 14,
      textColor: "#123456",
      language: "zh-CN",
      bold: true,
      paragraphStyle: "bodyFirstLine",
      alignJustify: true,
      lineSpacingMode: "exact",
      exactLineSpacingPt: 20,
      paragraphDirection: "ltr",
      compactSpacing: true,
      leftIndentMm: 12.5,
      keepLinesTogether: true,
      keepWithNext: true,
      widowOrphanControl: false
    });
  });

  it("reports mixed marks and the current section", () => {
    editor = createEditor([{
      type: "paragraph",
      attrs: { nodeId: "first-paragraph" },
      content: [{
        type: "text",
        text: "First",
        marks: [{ type: "textStyle", attrs: { fontSizePt: 12 } }]
      }, {
        type: "text",
        text: "Second",
        marks: [{ type: "textStyle", attrs: { fontSizePt: 18 } }]
      }]
    }, {
      type: "pageBreak",
      attrs: { nodeId: "page-break" }
    }, {
      type: "sectionBreak",
      attrs: { nodeId: "section-break", sectionId: "section-two", breakType: "nextPage" }
    }, {
      type: "paragraph",
      attrs: { nodeId: "second-section-paragraph" },
      content: [{ type: "text", text: "After break" }]
    }]);

    editor.commands.setTextSelection({ from: 1, to: 12 });
    const mixed = notepadEditorSnapshot(editor);
    expect(mixed.fontSizePt).toBeNull();
    expect(mixed.fontSizePtMixed).toBe(true);
    expect(mixed.mixedTextStyleAttributes).toContain("fontSizePt");

    const secondSectionPosition = nodePosition(editor, "second-section-paragraph");
    editor.commands.setTextSelection(secondSectionPosition + 1);
    expect(notepadEditorSnapshot(editor)).toMatchObject({
      currentSection: 2,
      currentSectionId: "section-two"
    });
  });
});

function createEditor(content: Array<Record<string, unknown>>): Editor {
  return new Editor({
    extensions: createNotepadEditorExtensions(),
    content: { type: "doc", content }
  });
}

function nodePosition(instance: Editor, nodeId: string): number {
  let result = -1;
  instance.state.doc.descendants((node, position) => {
    if (node.attrs.nodeId === nodeId) {
      result = position;
      return false;
    }
    return result < 0;
  });
  if (result < 0) throw new Error(`Missing Notepad node ${nodeId}`);
  return result;
}
