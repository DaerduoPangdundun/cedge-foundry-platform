import { describe, expect, it, vi } from "vitest";
import {
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  type NotepadAiProposal
} from "#shared/notepad-ai";
import { apiPost } from "../../../shared/api";
import {
  generateNotepadAiProposal,
  notepadAiProposalPath
} from "./notepadAiClient";

vi.mock("../../../shared/api", () => ({ apiPost: vi.fn() }));

const apiPostMock = vi.mocked(apiPost);
const revision = {
  editorSchemaVersion: 8,
  collaborationProtocolVersion: 1,
  yjsStateVector: "AQID",
  capturedAt: "2026-07-12T00:00:00.000Z"
};

const proposal: NotepadAiProposal = {
  kind: NOTEPAD_AI_PROPOSAL_KIND,
  protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
  proposalId: "proposal-1",
  requestId: "request-1",
  projectId: "project-1",
  documentId: "document-1",
  createdAt: "2026-07-12T00:00:01.000Z",
  summary: "Rewrite selected text.",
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
};

const request = {
  kind: "foundry.notepad.ai.request" as const,
  protocolVersion: 1 as const,
  requestId: "request-1",
  projectId: "project-1",
  documentId: "document-1",
  runMode: "quick" as const,
  intent: "rewrite" as const,
  instruction: "Rewrite",
  locale: "zh-CN",
  revision,
  selection: {
    yjsField: "default",
    sectionId: "root",
    from: 1,
    to: 3,
    nodeIds: ["paragraph-1"],
    selectedText: "中英",
    truncated: false
  },
  allowedOperations: ["replaceText" as const],
  allowPlatformTools: false,
  maxProposalOperations: 1
};

describe("Notepad AI client boundary", () => {
  it("uses a document-scoped Notepad route instead of Agent Lite or provider APIs", async () => {
    apiPostMock.mockResolvedValueOnce(proposal);
    expect(notepadAiProposalPath("project one", "document/one"))
      .toBe("/api/projects/project%20one/resources/document%2Fone/notepad-ai/proposals");

    await expect(generateNotepadAiProposal(request)).resolves.toEqual(proposal);
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/projects/project-1/resources/document-1/notepad-ai/proposals",
      request
    );
  });

  it("rejects a proposal returned for another document", async () => {
    apiPostMock.mockResolvedValueOnce({ ...proposal, documentId: "other-document" });
    await expect(generateNotepadAiProposal(request)).rejects.toThrow(/escaped the active document scope/u);
  });
});
