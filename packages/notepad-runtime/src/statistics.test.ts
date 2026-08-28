import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { notepadTextStatistics } from "./statistics.js";
import { createNotepadSchemaExtensions } from "./schema.js";

function statisticsDocument() {
  const schema = getSchema(createNotepadSchemaExtensions());
  return schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "statistics-title", level: 1 },
        content: [{ type: "text", text: "企业政策 Enterprise Policy 2026" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "statistics-body" },
        content: [
          { type: "text", text: "客户支持 " },
          { type: "text", text: "keeps bilingual", marks: [{ type: "bold" }] },
          { type: "text", text: " terms and 3,500 requests." },
          { type: "hardBreak" },
          { type: "text", text: "旧承诺", marks: [{ type: "trackedDeletion", attrs: { changeId: "deleted-policy" } }] },
          { type: "text", text: "新承诺 New commitment" }
        ]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "statistics-empty" }
      }
    ]
  });
}

test("Notepad derives governed bilingual document statistics without counting tracked deletions", () => {
  const statistics = notepadTextStatistics(statisticsDocument());
  assert.deepEqual(statistics, {
    charactersWithSpaces: 91,
    charactersWithoutSpaces: 80,
    cjkCharacters: 11,
    latinWords: 9,
    numericTokens: 2,
    words: 22,
    paragraphs: 3,
    lines: 4,
    readingTimeMinutes: 1
  });
});

test("Notepad statistics merge adjacent formatting runs and bound selection reads", () => {
  const document = statisticsDocument();
  const bodyPosition = document.child(0).nodeSize;
  const from = bodyPosition + 1;
  const to = from + "客户支持 keeps bilingual".length;
  const statistics = notepadTextStatistics(document, { from, to });
  assert.deepEqual(statistics, {
    charactersWithSpaces: 20,
    charactersWithoutSpaces: 18,
    cjkCharacters: 4,
    latinWords: 2,
    numericTokens: 0,
    words: 6,
    paragraphs: 1,
    lines: 1,
    readingTimeMinutes: 1
  });
  assert.equal(notepadTextStatistics(document, { from, to: from }).words, 0);
});
