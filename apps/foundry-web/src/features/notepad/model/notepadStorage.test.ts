// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import { readNotepadDocuments, writeNotepadDocuments } from "./notepadStorage";

afterEach(() => {
  window.localStorage.clear();
});

describe("notepadStorage", () => {
  it("round-trips personal documents with structured content", () => {
    const key = "foundry:notepad:personal-test";
    const documents = readNotepadDocuments(key, "personal-test", "Personal");
    const document = {
      ...documents[0],
      id: "personal-doc",
      title: "Personal Notes",
      content: contentWithHeading("Personal Notes")
    };

    writeNotepadDocuments(key, [document]);

    expect(readNotepadDocuments(key, "personal-test", "Personal")).toEqual([document]);
  });

  it("rejects legacy personal documents instead of normalizing them into the editor", () => {
    const key = "foundry:notepad:legacy-test";
    window.localStorage.setItem(key, JSON.stringify([{
      id: "legacy-doc",
      title: "Legacy",
      content: "# Legacy markdown"
    }]));

    const documents = readNotepadDocuments(key, "legacy-test", "Personal");

    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      id: "company-support-policy",
      title: "Company Support Policy"
    });
  });
});

function contentWithHeading(text: string) {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "heading",
    attrs: { level: 1, nodeId: "heading-1" },
    content: [{ type: "text", text }]
  }];
  return content;
}
