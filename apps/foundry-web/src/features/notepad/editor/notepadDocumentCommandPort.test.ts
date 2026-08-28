import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { Editor, createNotepadEditorExtensions } from "#notepad-runtime/editor";
import { createNotepadDocumentCommandPort } from "./notepadDocumentCommandPort";

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe("Notepad neutral document command port", () => {
  it("advances the local revision for authored document changes but not selection movement", () => {
    editor = createEditor();
    const port = createNotepadDocumentCommandPort(editor);
    const initial = port.currentRevision();

    editor.commands.setTextSelection(2);
    expect(port.currentRevision().yjsStateVector).toBe(initial.yjsStateVector);

    const emptyParagraph = editor.schema.nodes.paragraph?.create({ nodeId: "schema-trailing-empty" });
    if (!emptyParagraph) throw new Error("Notepad paragraph schema is unavailable");
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, emptyParagraph));
    expect(port.currentRevision().yjsStateVector).toBe(initial.yjsStateVector);

    editor.view.dispatch(editor.state.tr.insertText("X", 2));
    const changed = port.currentRevision();
    expect(changed.yjsStateVector).toBe("local-document:1");
    expect(changed.yjsStateVector).not.toBe(initial.yjsStateVector);
  });

  it("applies a fingerprinted text replacement after an exact revision check", async () => {
    editor = createEditor();
    const port = createNotepadDocumentCommandPort(editor);
    const result = await port.apply(port.currentRevision(), [{
      mutationId: "replace-1",
      type: "replaceText",
      targetNodeId: "paragraph-1",
      fromOffset: 0,
      toOffset: 4,
      text: "平台级 Platform-level",
      expectedTextSha256: hash("客户支持")
    }]);

    expect(result).toMatchObject({ appliedMutationIds: ["replace-1"], rejectedMutationIds: [] });
    expect(editor.getText()).toContain("平台级 Platform-level policy");
  });

  it("appends an accepted continuation to the stable paragraph inside a list item", async () => {
    const authoredText = "Track the escalation owner.";
    const continuation = " Record the next checkpoint.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "bulletList",
          attrs: { nodeId: "list-1", bulletStyle: "disc" },
          content: [{
            type: "listItem",
            attrs: { nodeId: "list-item-1" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "list-paragraph-1" },
              content: [{ type: "text", text: authoredText }]
            }]
          }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "continue-list-paragraph",
      type: "replaceText",
      targetNodeId: "list-paragraph-1",
      fromOffset: authoredText.length,
      toOffset: authoredText.length,
      text: continuation,
      expectedTextSha256: hash("")
    }]);

    expect(result).toMatchObject({
      appliedMutationIds: ["continue-list-paragraph"],
      rejectedMutationIds: []
    });
    const document = editor.getJSON() as unknown as {
      content?: Array<{
        content?: Array<{
          content?: Array<{
            attrs?: Record<string, unknown>;
            content?: Array<{ text?: string }>;
          }>;
        }>;
      }>;
    };
    const paragraph = document.content?.[0]?.content?.[0]?.content?.[0];
    expect(paragraph?.attrs?.nodeId).toBe("list-paragraph-1");
    expect(paragraph?.content?.[0]?.text).toBe(`${authoredText}${continuation}`);
  });

  it("maps an accepted plain-text continuation past an inline citation without deleting it", async () => {
    const prefix = "Policy ";
    const suffix = "remains active";
    const authoredText = `${prefix}${suffix}`;
    const continuation = " under the same review rules.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "cited-continuation-target" },
          content: [{ type: "text", text: prefix }, {
            type: "citation",
            attrs: {
              nodeId: "cited-continuation-reference",
              sourceId: "source-policy",
              citationStyle: "authorYear",
              locator: null,
              resolvedText: "(Tan, 2026)",
              sourceStatus: "resolved"
            }
          }, { type: "text", text: suffix }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "continue-after-citation",
      type: "replaceText",
      targetNodeId: "cited-continuation-target",
      fromOffset: authoredText.length,
      toOffset: authoredText.length,
      text: continuation,
      expectedTextSha256: hash("")
    }]);

    expect(result).toMatchObject({
      appliedMutationIds: ["continue-after-citation"],
      rejectedMutationIds: []
    });
    const paragraph = editor.getJSON().content?.[0] as {
      attrs?: Record<string, unknown>;
      content?: Array<{ type?: string; attrs?: Record<string, unknown>; text?: string }>;
    };
    expect(paragraph.attrs?.nodeId).toBe("cited-continuation-target");
    expect(paragraph.content?.find((node) => node.type === "citation")?.attrs?.nodeId)
      .toBe("cited-continuation-reference");
    expect(paragraph.content?.filter((node) => node.type === "text").map((node) => node.text).join(""))
      .toBe(`${authoredText}${continuation}`);
  });

  it("keeps polish before a trailing citation and appends continuation after that citation", async () => {
    const authoredText = "Policy applies.";
    const polishedText = "Policy remains applicable.";
    const continuation = " The review cycle continues.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "trailing-citation-target" },
          content: [{ type: "text", text: authoredText }, {
            type: "citation",
            attrs: {
              nodeId: "trailing-citation-reference",
              sourceId: "source-policy",
              citationStyle: "authorYear",
              locator: null,
              resolvedText: "(Tan, 2026)",
              sourceStatus: "resolved"
            }
          }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const polish = await port.apply(port.currentRevision(), [{
      mutationId: "polish-before-trailing-citation",
      type: "replaceText",
      targetNodeId: "trailing-citation-target",
      fromOffset: 0,
      toOffset: authoredText.length,
      fromAffinity: "before",
      toAffinity: "before",
      text: polishedText,
      expectedTextSha256: hash(authoredText)
    }]);
    expect(polish.appliedMutationIds).toEqual(["polish-before-trailing-citation"]);
    let paragraph = editor.getJSON().content?.[0] as {
      content?: Array<{ type?: string; attrs?: Record<string, unknown>; text?: string }>;
    };
    expect(paragraph.content?.map((node) => node.type)).toEqual(["text", "citation"]);
    expect(paragraph.content?.[1]?.attrs?.nodeId).toBe("trailing-citation-reference");

    const append = await port.apply(port.currentRevision(), [{
      mutationId: "continue-after-trailing-citation",
      type: "replaceText",
      targetNodeId: "trailing-citation-target",
      fromOffset: polishedText.length,
      toOffset: polishedText.length,
      text: continuation,
      expectedTextSha256: hash("")
    }]);
    expect(append.appliedMutationIds).toEqual(["continue-after-trailing-citation"]);
    paragraph = editor.getJSON().content?.[0] as typeof paragraph;
    expect(paragraph.content?.map((node) => node.type)).toEqual(["text", "citation", "text"]);
    expect(paragraph.content?.[1]?.attrs?.nodeId).toBe("trailing-citation-reference");
    expect(paragraph.content?.[2]?.text).toBe(continuation);
  });

  it("polishes text after an inline citation without deleting the citation", async () => {
    const prefix = "Policy ";
    const selected = "remains active.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "middle-citation-target" },
          content: [{ type: "text", text: prefix }, {
            type: "citation",
            attrs: {
              nodeId: "middle-citation-reference",
              sourceId: "source-policy",
              citationStyle: "authorYear",
              locator: null,
              resolvedText: "(Tan, 2026)",
              sourceStatus: "resolved"
            }
          }, { type: "text", text: selected }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "polish-after-middle-citation",
      type: "replaceText",
      targetNodeId: "middle-citation-target",
      fromOffset: prefix.length,
      toOffset: prefix.length + selected.length,
      fromAffinity: "after",
      toAffinity: "before",
      text: "continues to apply.",
      expectedTextSha256: hash(selected)
    }]);

    expect(result.appliedMutationIds).toEqual(["polish-after-middle-citation"]);
    const paragraph = editor.getJSON().content?.[0] as {
      content?: Array<{ type?: string; attrs?: Record<string, unknown>; text?: string }>;
    };
    expect(paragraph.content?.map((node) => node.type)).toEqual(["text", "citation", "text"]);
    expect(paragraph.content?.[0]?.text).toBe(prefix);
    expect(paragraph.content?.[1]?.attrs?.nodeId).toBe("middle-citation-reference");
    expect(paragraph.content?.[2]?.text).toBe("continues to apply.");
  });

  it("inherits visual continuation formatting without extending comment or tracked-change identity", async () => {
    const authoredText = "Reviewed policy";
    const continuation = " remains active.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "review-mark-continuation-target" },
          content: [{
            type: "text",
            text: authoredText,
            marks: [
              { type: "bold" },
              { type: "italic" },
              { type: "commentAnchor", attrs: { threadId: "comment-continuation" } },
              { type: "trackedInsertion", attrs: { changeId: "change-continuation" } }
            ]
          }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "continue-after-review-marks",
      type: "replaceText",
      targetNodeId: "review-mark-continuation-target",
      fromOffset: authoredText.length,
      toOffset: authoredText.length,
      text: continuation,
      expectedTextSha256: hash("")
    }]);

    expect(result.appliedMutationIds).toEqual(["continue-after-review-marks"]);
    const paragraph = editor.getJSON().content?.[0] as {
      content?: Array<{ text?: string; marks?: Array<{ type: string }> }>;
    };
    const inserted = paragraph.content?.find((node) => node.text === continuation);
    expect(inserted?.marks?.map((mark) => mark.type).sort()).toEqual(["bold", "italic"]);
    const source = paragraph.content?.find((node) => node.text === authoredText);
    expect(source?.marks?.map((mark) => mark.type).sort()).toEqual([
      "bold",
      "commentAnchor",
      "italic",
      "trackedInsertion"
    ]);
  });

  it("keeps a continuation outside a paragraph-ending hyperlink", async () => {
    const authoredText = "Policy details";
    const continuation = " remain available.";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "linked-continuation-target" },
          content: [{
            type: "text",
            text: authoredText,
            marks: [
              { type: "bold" },
              { type: "link", attrs: { href: "https://example.com/policy" } }
            ]
          }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "continue-after-link",
      type: "replaceText",
      targetNodeId: "linked-continuation-target",
      fromOffset: authoredText.length,
      toOffset: authoredText.length,
      text: continuation,
      expectedTextSha256: hash("")
    }]);

    expect(result.appliedMutationIds).toEqual(["continue-after-link"]);
    const paragraphContent = () => (editor?.getJSON().content?.[0]?.content ?? []) as Array<{
      text?: string;
      marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
    }>;
    expect(paragraphContent().find((node) => node.text === continuation)?.marks?.map((mark) => mark.type))
      .toEqual(["bold"]);
    expect(paragraphContent().find((node) => node.text === authoredText)?.marks?.map((mark) => mark.type).sort())
      .toEqual(["bold", "link"]);

  });

  it("preserves uniform visual and link marks without copying comment or tracked-change identity", async () => {
    const prefix = "Before ";
    const selected = "critical response";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "formatted-polish-target", textAlign: "center" },
          content: [{ type: "text", text: prefix }, {
            type: "text",
            text: selected,
            marks: [
              { type: "bold" },
              { type: "italic" },
              { type: "link", attrs: { href: "https://example.com/policy" } },
              { type: "commentAnchor", attrs: { threadId: "comment-1" } },
              { type: "trackedInsertion", attrs: { changeId: "change-1" } }
            ]
          }, { type: "text", text: " after" }]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "polish-formatted-selection",
      type: "replaceText",
      targetNodeId: "formatted-polish-target",
      fromOffset: prefix.length,
      toOffset: prefix.length + selected.length,
      text: "prompt response",
      expectedTextSha256: hash(selected)
    }]);

    expect(result.appliedMutationIds).toEqual(["polish-formatted-selection"]);
    const paragraph = (editor.getJSON().content?.[0] ?? {}) as {
      attrs?: Record<string, unknown>;
      content?: Array<{ text?: string; marks?: Array<{ type: string; attrs?: Record<string, unknown> }> }>;
    };
    const replacement = paragraph.content?.find((node) => node.text === "prompt response");
    expect(paragraph.attrs?.nodeId).toBe("formatted-polish-target");
    expect(paragraph.attrs?.textAlign).toBe("center");
    expect(replacement?.marks?.map((mark) => mark.type).sort()).toEqual(["bold", "italic", "link"]);
    expect(replacement?.marks?.find((mark) => mark.type === "link")?.attrs?.href)
      .toBe("https://example.com/policy");
  });

  it("does not spread matching edge formatting across a mixed-format polish selection", async () => {
    const selected = "Bold plain bold";
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "mixed-format-polish-target" },
          content: [
            { type: "text", text: "Bold ", marks: [{ type: "bold" }] },
            { type: "text", text: "plain " },
            { type: "text", text: "bold", marks: [{ type: "bold" }] }
          ]
        }]
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), [{
      mutationId: "polish-mixed-format-selection",
      type: "replaceText",
      targetNodeId: "mixed-format-polish-target",
      fromOffset: 0,
      toOffset: selected.length,
      text: "Clear replacement text",
      expectedTextSha256: hash(selected)
    }]);

    expect(result.appliedMutationIds).toEqual(["polish-mixed-format-selection"]);
    const replacement = editor.getJSON().content?.[0]?.content?.[0] as
      | { text?: string; marks?: Array<{ type: string }> }
      | undefined;
    expect(replacement?.text).toBe("Clear replacement text");
    expect(replacement?.marks ?? []).toEqual([]);
  });

  it("applies a multi-paragraph polish without downstream position drift", async () => {
    const originals = ["First rough sentence.", "Second rough sentence."];
    const polished = ["First clear sentence.", "Second clear sentence."];
    editor = new Editor({
      extensions: createNotepadEditorExtensions(),
      content: {
        type: "doc",
        content: originals.map((text, index) => ({
          type: "paragraph",
          attrs: { nodeId: `atomic-polish-${index + 1}` },
          content: [{ type: "text", text }]
        }))
      }
    });
    const port = createNotepadDocumentCommandPort(editor);

    const result = await port.apply(port.currentRevision(), originals.map((text, index) => ({
      mutationId: `atomic-polish-operation-${index + 1}`,
      type: "replaceText" as const,
      targetNodeId: `atomic-polish-${index + 1}`,
      fromOffset: 0,
      toOffset: text.length,
      text: polished[index]!,
      expectedTextSha256: hash(text)
    })));

    expect(result.appliedMutationIds).toEqual([
      "atomic-polish-operation-1",
      "atomic-polish-operation-2"
    ]);
    const document = editor.getJSON() as unknown as {
      content?: Array<{ content?: Array<{ text?: string }> }>;
    };
    expect(document.content?.map((node) => node.content?.[0]?.text)).toEqual(polished);
  });

  it("rejects stale revisions and mismatched target fingerprints without editing", async () => {
    editor = createEditor();
    const port = createNotepadDocumentCommandPort(editor);
    const stale = await port.apply({ ...port.currentRevision(), yjsStateVector: "advanced" }, [replacement("stale")]);
    expect(stale.appliedMutationIds).toEqual([]);

    const fingerprintMismatch = await port.apply(port.currentRevision(), [replacement("mismatch")]);
    expect(fingerprintMismatch.appliedMutationIds).toEqual([]);
    expect(fingerprintMismatch.reasons.join(" ")).toContain("fingerprint");
    expect(editor.getText()).toContain("客户支持 policy");
  });

  it("inserts governed blocks next to a stable anchor and rejects duplicate node ids", async () => {
    editor = createEditor();
    const port = createNotepadDocumentCommandPort(editor);
    const applied = await port.apply(port.currentRevision(), [{
      mutationId: "insert-1",
      type: "insertBlocks",
      anchorNodeId: "paragraph-1",
      placement: "after",
      blocks: [{
        type: "paragraph",
        attrs: { nodeId: "ai-service-commitment" },
        content: [{ type: "text", text: "我们承诺及时响应。We commit to a timely response." }]
      }]
    }]);
    expect(applied.appliedMutationIds).toEqual(["insert-1"]);
    expect(editor.getText()).toContain("We commit to a timely response.");

    const duplicate = await port.apply(port.currentRevision(), [{
      mutationId: "insert-duplicate",
      type: "insertBlocks",
      anchorNodeId: "paragraph-1",
      placement: "after",
      blocks: [{ type: "paragraph", attrs: { nodeId: "paragraph-1" } }]
    }]);
    expect(duplicate.appliedMutationIds).toEqual([]);
    expect(duplicate.reasons.join(" ")).toContain("stable node id");
  });
});

function createEditor(): Editor {
  return new Editor({
    extensions: createNotepadEditorExtensions(),
    content: {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "paragraph-1" },
        content: [{ type: "text", text: "客户支持 policy" }]
      }]
    }
  });
}

function replacement(mutationId: string) {
  return {
    mutationId,
    type: "replaceText" as const,
    targetNodeId: "paragraph-1",
    fromOffset: 0,
    toOffset: 4,
    text: "新文本",
    expectedTextSha256: "0".repeat(64)
  };
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
