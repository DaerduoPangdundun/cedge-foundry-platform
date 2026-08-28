import { describe, expect, it, vi } from "vitest";
import type { NotepadAiProposal } from "#shared/notepad-ai";
import type { NotepadDocumentCommandPort } from "../editor/notepadDocumentCommandPort";
import { createNotepadAiApplicationBridge } from "./notepadAiApplicationBridge";

const revision = {
  editorSchemaVersion: 8,
  collaborationProtocolVersion: 1,
  yjsStateVector: "current",
  capturedAt: "2026-07-13T00:00:00.000Z"
};

describe("Notepad AI/document integration bridge", () => {
  it("translates only supported reviewed operations into neutral document mutations", async () => {
    const apply = vi.fn(async (_revision, mutations) => ({
      appliedMutationIds: mutations.map((mutation: { mutationId: string }) => mutation.mutationId),
      rejectedMutationIds: [],
      reasons: []
    }));
    const bridge = createNotepadAiApplicationBridge(port(apply));
    const proposal = proposalWithOperations();

    expect(bridge.check(proposal)).toMatchObject({
      status: "partiallyApplicable",
      applicableOperationIds: ["insert-1"],
      rejectedOperationIds: ["format-1"]
    });
    await expect(bridge.apply(proposal, ["insert-1", "format-1"])).resolves.toMatchObject({
      appliedOperationIds: ["insert-1"],
      rejectedOperationIds: ["format-1"]
    });
    expect(apply).toHaveBeenCalledWith(revision, [{
      mutationId: "insert-1",
      type: "insertBlocks",
      anchorNodeId: "paragraph-1",
      placement: "after",
      blocks: [{ type: "paragraph", attrs: { nodeId: "generated-1" } }]
    }]);
  });

  it("refuses every operation after the collaborative state advances", async () => {
    const apply = vi.fn();
    const bridge = createNotepadAiApplicationBridge(port(apply, "advanced"));
    const proposal = proposalWithOperations();
    expect(bridge.check(proposal).status).toBe("rebaseRequired");
    await expect(bridge.apply(proposal, ["insert-1"])).resolves.toEqual({
      appliedOperationIds: [],
      rejectedOperationIds: ["insert-1"]
    });
    expect(apply).not.toHaveBeenCalled();
  });
});

function port(apply: NotepadDocumentCommandPort["apply"], yjsStateVector = "current"): NotepadDocumentCommandPort {
  return {
    currentRevision: () => ({ ...revision, yjsStateVector }),
    apply
  };
}

function proposalWithOperations(): NotepadAiProposal {
  return {
    kind: "foundry.notepad.ai.proposal",
    protocolVersion: 1,
    proposalId: "proposal-1",
    requestId: "request-1",
    projectId: "project-1",
    documentId: "document-1",
    createdAt: "2026-07-13T00:00:01.000Z",
    summary: "Insert reviewed service text.",
    baseRevision: revision,
    operations: [{
      operationId: "insert-1",
      type: "insertBlocks",
      yjsField: "default",
      anchorNodeId: "paragraph-1",
      placement: "after",
      blocks: [{ type: "paragraph", attrs: { nodeId: "generated-1" } }]
    }, {
      operationId: "format-1",
      type: "setParagraphStyle",
      yjsField: "default",
      nodeIds: ["paragraph-1"],
      style: "normal"
    }],
    evidence: [],
    warnings: [],
    requiresReview: true
  };
}
