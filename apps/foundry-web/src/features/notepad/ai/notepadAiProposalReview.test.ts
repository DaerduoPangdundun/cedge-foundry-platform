import { describe, expect, it } from "vitest";
import {
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  type NotepadAiProposal
} from "#shared/notepad-ai";
import type { NotepadEditorContextSnapshot } from "../editor/notepadEditorContracts";
import { notepadAiProposalReviewItems } from "./notepadAiProposalReview";

describe("Notepad AI proposal review", () => {
  it("projects governed text replacements into readable before and after cards", () => {
    const proposal = reviewProposal();
    expect(notepadAiProposalReviewItems(proposal, reviewContext())).toEqual([
      {
        operationId: "replace-1",
        type: "replaceText",
        mode: "replace",
        before: "原始文本",
        after: "清晰文本",
        rationale: "Improve clarity",
        truncated: false
      },
      {
        operationId: "insert-1",
        type: "insertBlocks",
        mode: "insert",
        before: "",
        after: "新增段落",
        truncated: false
      }
    ]);
  });

  it("does not invent original text when captured context cannot prove the range", () => {
    const proposal = reviewProposal();
    expect(notepadAiProposalReviewItems(proposal, null)[0]).toMatchObject({
      mode: "replace",
      before: null,
      after: "清晰文本"
    });
  });
});

function reviewContext(): NotepadEditorContextSnapshot {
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
      from: 1,
      to: 5,
      nodeIds: ["paragraph-1"],
      selectedText: "原始文本",
      truncated: false
    },
    cursor: { atTextblockEnd: false, isComposing: false, nodeId: null, nodeType: null, textOffset: null },
    nearbyText: "前缀原始文本后缀",
    targetNodes: [{ nodeId: "paragraph-1", text: "前缀原始文本后缀", truncated: false }],
    outline: []
  };
}

function reviewProposal(): NotepadAiProposal {
  return {
    kind: NOTEPAD_AI_PROPOSAL_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    proposalId: "proposal-review-1",
    requestId: "request-review-1",
    projectId: "project-a",
    documentId: "doc-1",
    createdAt: "2026-07-14T00:00:01.000Z",
    summary: "Review two changes",
    baseRevision: reviewContext().revision,
    operations: [{
      operationId: "replace-1",
      type: "replaceText",
      yjsField: "default",
      targetNodeId: "paragraph-1",
      fromOffset: 2,
      toOffset: 6,
      text: "清晰文本",
      expectedTextSha256: "hash",
      rationale: "Improve clarity"
    }, {
      operationId: "insert-1",
      type: "insertBlocks",
      yjsField: "default",
      anchorNodeId: "paragraph-1",
      placement: "after",
      blocks: [{
        type: "paragraph",
        attrs: { nodeId: "ai-paragraph-1" },
        content: [{ type: "text", text: "新增段落" }]
      }]
    }],
    evidence: [],
    warnings: [],
    requiresReview: true
  };
}
