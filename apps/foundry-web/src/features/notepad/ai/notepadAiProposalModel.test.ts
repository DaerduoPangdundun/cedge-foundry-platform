import { describe, expect, it } from "vitest";
import type { NotepadAiProposal } from "#shared/notepad-ai";
import { defaultNotepadAiProposalApplicationCheck } from "./notepadAiProposalModel";

const revision = {
  editorSchemaVersion: 8,
  collaborationProtocolVersion: 1,
  yjsStateVector: "AQID",
  capturedAt: "2026-07-12T00:00:00.000Z"
};

const proposal = {
  kind: "foundry.notepad.ai.proposal",
  protocolVersion: 1,
  proposalId: "proposal-1",
  requestId: "request-1",
  projectId: "project-1",
  documentId: "document-1",
  createdAt: "2026-07-12T00:00:01.000Z",
  summary: "Rewrite",
  baseRevision: revision,
  operations: [{
    operationId: "operation-1",
    type: "replaceText",
    yjsField: "default",
    targetNodeId: "paragraph-1",
    fromOffset: 0,
    toOffset: 2,
    text: "中英 bilingual",
    expectedTextSha256: "a".repeat(64)
  }],
  evidence: [],
  warnings: [],
  requiresReview: true
} satisfies NotepadAiProposal;

describe("Notepad AI proposal model", () => {
  it("allows only proposals based on the current collaborative revision", () => {
    expect(defaultNotepadAiProposalApplicationCheck(proposal, revision).status).toBe("applicable");
    expect(defaultNotepadAiProposalApplicationCheck(proposal, {
      ...revision,
      yjsStateVector: "advanced"
    }).status).toBe("rebaseRequired");
  });

  it("rejects proposals from another editor schema", () => {
    expect(defaultNotepadAiProposalApplicationCheck(proposal, {
      ...revision,
      editorSchemaVersion: 9
    }).status).toBe("invalid");
  });
});
