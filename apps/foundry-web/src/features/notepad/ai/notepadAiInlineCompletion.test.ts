import { describe, expect, it } from "vitest";
import {
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  type NotepadAiProposal
} from "#shared/notepad-ai";
import type { NotepadEditorContextSnapshot } from "../editor/notepadEditorContracts";
import {
  notepadAiInlineCompletionCandidate,
  notepadAiInlineCompletionSignature,
  notepadAiInlineCompletionTarget
} from "./notepadAiInlineCompletion";

describe("Notepad AI inline completion", () => {
  it("is eligible only for a non-empty stable text block at its collapsed end cursor", () => {
    const context = inlineContext();
    expect(notepadAiInlineCompletionTarget(context)).toEqual({ nodeId: "paragraph-1", textOffset: 8 });
    expect(notepadAiInlineCompletionSignature("document-1", context)).toContain("paragraph-1");
    expect(notepadAiInlineCompletionSignature("document-1", {
      ...context,
      cursor: { ...context.cursor, atTextblockEnd: false }
    })).toBeNull();
    expect(notepadAiInlineCompletionSignature("document-1", {
      ...context,
      cursor: { ...context.cursor, isComposing: true }
    })).toBeNull();
    expect(notepadAiInlineCompletionSignature("document-1", {
      ...context,
      cursor: { ...context.cursor, nodeType: "heading" }
    })).toBeNull();
    expect(notepadAiInlineCompletionSignature("document-1", {
      ...context,
      selection: { ...context.selection, to: 4, selectedText: "文" }
    })).toBeNull();
  });

  it("starts a new empty paragraph only when nearby authored context exists", () => {
    const context = inlineContext();
    const emptyParagraphContext: NotepadEditorContextSnapshot = {
      ...context,
      selection: {
        ...context.selection,
        from: 20,
        to: 20,
        nodeIds: ["paragraph-empty"]
      },
      cursor: {
        ...context.cursor,
        nodeId: "paragraph-empty",
        textOffset: 0
      },
      nearbyText: "The previous paragraph establishes the verified customer outcome.",
      targetNodes: [{ nodeId: "paragraph-empty", text: "", truncated: false }]
    };

    expect(notepadAiInlineCompletionTarget(emptyParagraphContext)).toEqual({
      nodeId: "paragraph-empty",
      textOffset: 0
    });
    expect(notepadAiInlineCompletionTarget({
      ...emptyParagraphContext,
      nearbyText: ""
    })).toBeNull();
  });

  it("targets the deepest stable text block inside a list item", () => {
    const context = inlineContext();
    const listText = "Track the owner and next checkpoint.";
    const listContext: NotepadEditorContextSnapshot = {
      ...context,
      selection: {
        ...context.selection,
        nodeIds: ["list-1", "list-item-1", "list-paragraph-1"]
      },
      cursor: {
        ...context.cursor,
        nodeId: "list-paragraph-1",
        textOffset: listText.length
      },
      targetNodes: [
        { nodeId: "list-1", text: listText, truncated: false },
        { nodeId: "list-item-1", text: listText, truncated: false },
        { nodeId: "list-paragraph-1", text: listText, truncated: false }
      ]
    };

    expect(notepadAiInlineCompletionTarget(listContext)).toEqual({
      nodeId: "list-paragraph-1",
      textOffset: listText.length
    });
  });

  it("accepts only an applicable pure insertion exactly at the captured cursor", () => {
    const context = inlineContext();
    const proposal = inlineProposal();
    expect(notepadAiInlineCompletionCandidate(proposal, context, {
      status: "applicable",
      applicableOperationIds: ["inline-operation-1"],
      rejectedOperationIds: [],
      reasons: []
    })).toEqual({ operationId: "inline-operation-1", text: "，这是受控续写。" });
    const operation = proposal.operations[0];
    if (!operation || operation.type !== "replaceText") throw new Error("Expected replaceText fixture");
    expect(notepadAiInlineCompletionCandidate({
      ...proposal,
      operations: [{ ...operation, fromOffset: 0 }]
    }, context, {
      status: "applicable",
      applicableOperationIds: ["inline-operation-1"],
      rejectedOperationIds: [],
      reasons: []
    })).toBeNull();
  });

  it("rejects multi-operation and multi-paragraph responses from automatic continuation", () => {
    const context = inlineContext();
    const proposal = inlineProposal();
    const operation = proposal.operations[0];
    if (!operation || operation.type !== "replaceText") throw new Error("Expected replaceText fixture");
    expect(notepadAiInlineCompletionCandidate({
      ...proposal,
      operations: [operation, { ...operation, operationId: "inline-operation-2" }]
    }, context, {
      status: "applicable",
      applicableOperationIds: ["inline-operation-1", "inline-operation-2"],
      rejectedOperationIds: [],
      reasons: []
    })).toBeNull();
    expect(notepadAiInlineCompletionCandidate({
      ...proposal,
      operations: [{ ...operation, text: "\nThis must start a new paragraph." }]
    }, context, {
      status: "applicable",
      applicableOperationIds: ["inline-operation-1"],
      rejectedOperationIds: [],
      reasons: []
    })).toBeNull();
  });

  it("rejects leading whitespace when a continuation starts an empty paragraph", () => {
    const context: NotepadEditorContextSnapshot = {
      ...inlineContext(),
      cursor: { ...inlineContext().cursor, nodeId: "paragraph-empty", textOffset: 0 },
      nearbyText: "A preceding governed paragraph supplies enough context.",
      targetNodes: [{ nodeId: "paragraph-empty", text: "", truncated: false }]
    };
    const proposal = inlineProposal();
    const operation = proposal.operations[0];
    if (!operation || operation.type !== "replaceText") throw new Error("Expected replaceText fixture");
    expect(notepadAiInlineCompletionCandidate({
      ...proposal,
      operations: [{
        ...operation,
        targetNodeId: "paragraph-empty",
        fromOffset: 0,
        toOffset: 0,
        text: " Leading whitespace must not enter a new paragraph."
      }]
    }, context, {
      status: "applicable",
      applicableOperationIds: ["inline-operation-1"],
      rejectedOperationIds: [],
      reasons: []
    })).toBeNull();
  });
});

function inlineContext(): NotepadEditorContextSnapshot {
  return {
    revision: {
      editorSchemaVersion: 1,
      collaborationProtocolVersion: 1,
      yjsStateVector: "revision-1",
      capturedAt: "2026-07-14T00:00:00.000Z"
    },
    selection: {
      yjsField: "default",
      sectionId: "section-root",
      from: 12,
      to: 12,
      nodeIds: ["paragraph-1"],
      selectedText: "",
      truncated: false
    },
    cursor: { atTextblockEnd: true, isComposing: false, nodeId: "paragraph-1", nodeType: "paragraph", textOffset: 8 },
    nearbyText: "这是一段原始文本",
    targetNodes: [{ nodeId: "paragraph-1", text: "这是一段原始文本", truncated: false }],
    outline: []
  };
}

function inlineProposal(): NotepadAiProposal {
  return {
    kind: NOTEPAD_AI_PROPOSAL_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    proposalId: "proposal-1",
    requestId: "request-1",
    projectId: "project-1",
    documentId: "document-1",
    createdAt: "2026-07-14T00:00:01.000Z",
    summary: "续写建议",
    baseRevision: inlineContext().revision,
    operations: [{
      operationId: "inline-operation-1",
      type: "replaceText",
      yjsField: "default",
      targetNodeId: "paragraph-1",
      fromOffset: 8,
      toOffset: 8,
      text: "，这是受控续写。",
      expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    }],
    evidence: [],
    warnings: [],
    requiresReview: true
  };
}
