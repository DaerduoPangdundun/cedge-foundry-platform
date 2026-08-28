// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import {
  captureNotepadExternalClipboardSnapshot,
  createNotepadEditorExtensions,
  EditorState,
  getSchema,
  ProseMirrorDOMParser,
  TextSelection
} from "#notepad-runtime/editor";
import {
  captureNotepadExternalHtmlClipboardSnapshot,
  sanitizeNotepadExternalClipboardHtml
} from "./notepadExternalClipboard";

describe("Notepad external clipboard adapter", () => {
  it("projects common external presentation without browser or Notepad authority", () => {
    const schema = getSchema(createNotepadEditorExtensions());
    const document = schema.nodeFromJSON({
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "external-adapter-target" },
        content: [{ type: "text", text: "Replace external target" }]
      }]
    });
    const state = EditorState.create({
      schema,
      doc: document,
      selection: TextSelection.create(document, 1, document.content.size - 1)
    });
    const html = [
      '<p><strong>External bold</strong> and <em>italic</em> ',
      '<span style="font-family: Arial; font-size: 14pt; color: #c23030">paragraph</span>.</p>',
      '<p><a href="https://example.com/policy" target="_blank">Second governed line</a> and ',
      '<a href="javascript:alert(1)">unsafe link</a>.<img src="invalid" onerror="alert(1)">',
      '<script>alert("clipboard")</script></p>'
    ].join("");
    const plainText = "External bold and italic paragraph.\nSecond governed line and unsafe link.";
    const sanitized = sanitizeNotepadExternalClipboardHtml(html);
    expect(sanitized?.querySelector("img, script, [onerror]")).toBeNull();
    expect(sanitized?.querySelector('a[href^="javascript"]')).toBeNull();
    expect(sanitized?.querySelector('a[href="https://example.com/policy"]')).not.toBeNull();
    expect(sanitized?.querySelector("strong")?.textContent).toBe("External bold");
    expect(sanitized?.querySelector('[data-notepad-font-family="arial"]')?.textContent).toBe("paragraph");
    const slice = ProseMirrorDOMParser.fromSchema(schema).parseSlice(sanitized!, { preserveWhitespace: true });
    expect(
      captureNotepadExternalClipboardSnapshot(state, slice, plainText),
      JSON.stringify(slice.toJSON())
    ).not.toBeNull();
    const snapshot = captureNotepadExternalHtmlClipboardSnapshot(state, html, plainText);
    expect(snapshot).not.toBeNull();
    expect(snapshot?.richPasteAllowed).toBe(true);
  });
});
