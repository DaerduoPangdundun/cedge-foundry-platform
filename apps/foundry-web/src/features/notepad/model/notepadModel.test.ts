import { describe, expect, it } from "vitest";
import type { I18nApi, MessageKey } from "../../../i18n";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import {
  documentPreview,
  documentSummary
} from "./notepadModel";

const i18n = {
  locale: "en-US",
  t: (key: MessageKey, params?: Record<string, string | number>) => {
    if (key === "notepad.sourcePreview") return `Source preview: ${params?.text ?? ""}`;
    if (key === "notepad.sourcePreviewEmpty") return "Source preview: Empty document";
    if (key === "notepad.emptyDocument") return "Empty document";
    return key;
  },
  status: (value?: string | boolean) => String(value ?? ""),
  bool: (value?: boolean) => String(Boolean(value)),
  number: (value: number) => String(value)
} satisfies I18nApi;

describe("notepadModel", () => {
  it("derives document summary and preview from the structured document index", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "heading", attrs: { nodeId: "heading-1", level: 1 }, content: [{ type: "text", text: "Support Guide" }] },
      { type: "paragraph", attrs: { nodeId: "paragraph-1" }, content: [{ type: "text", text: "Tone guidance" }] },
      { type: "heading", attrs: { nodeId: "heading-2", level: 2 }, content: [{ type: "text", text: "Refunds" }] },
      { type: "paragraph", attrs: { nodeId: "paragraph-2" }, content: [{ type: "text", text: "Refund guidance" }] }
    ];

    expect(documentSummary(content, i18n)).toBe("Source preview: Support Guide");
    expect(documentPreview(content, i18n)).toBe("Tone guidance");
  });

  it("falls back to empty document copy when indexed text has no content", () => {
    const content = createEmptyNotepadDocumentContent();

    expect(documentSummary(content, i18n)).toBe("Source preview: Empty document");
    expect(documentPreview(content, i18n)).toBe("Empty document");
  });
});
