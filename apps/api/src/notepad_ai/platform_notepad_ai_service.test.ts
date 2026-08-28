import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_REQUEST_KIND,
  type NotepadAiProposal,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import {
  PlatformNotepadAiError,
  createPlatformNotepadAiService
} from "./platform_notepad_ai_service.js";

const revision = {
  editorSchemaVersion: 8,
  collaborationProtocolVersion: 1,
  yjsStateVector: "AQID",
  capturedAt: "2026-07-12T00:00:00.000Z"
};

function request(): NotepadAiRequest {
  return {
    kind: NOTEPAD_AI_REQUEST_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    requestId: "request-1",
    projectId: "project-1",
    documentId: "document-1",
    runMode: "quick",
    intent: "rewrite",
    instruction: "Rewrite the selected 中英混排 paragraph.",
    locale: "zh-CN",
    revision,
    selection: {
      yjsField: "default",
      sectionId: "root",
      from: 1,
      to: 10,
      nodeIds: ["paragraph-1"],
      selectedText: "客户支持 Support",
      truncated: false
    },
    allowedOperations: ["replaceText"],
    allowPlatformTools: false,
    maxProposalOperations: 2
  };
}

function proposal(): NotepadAiProposal {
  return {
    kind: NOTEPAD_AI_PROPOSAL_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    proposalId: "proposal-1",
    requestId: "request-1",
    projectId: "project-1",
    documentId: "document-1",
    createdAt: "2026-07-12T00:00:01.000Z",
    summary: "Rewrite the selected paragraph.",
    baseRevision: revision,
    operations: [{
      operationId: "operation-1",
      type: "replaceText",
      yjsField: "default",
      targetNodeId: "paragraph-1",
      fromOffset: 0,
      toOffset: 10,
      text: "客户支持政策 Customer support policy",
      expectedTextSha256: "a".repeat(64)
    }],
    evidence: [],
    warnings: [],
    requiresReview: true
  };
}

test("Notepad AI service validates platform output and emits proposal progress", async () => {
  const events: string[] = [];
  const service = createPlatformNotepadAiService({
    generateProposal: async () => proposal()
  });

  const result = await service.generateProposal(request(), {
    progress: async (event) => { events.push(`${event.phase}:${event.status}`); }
  });

  assert.equal(result.proposalId, "proposal-1");
  assert.deepEqual(events, ["context:completed", "proposal:completed"]);
});

test("Notepad AI service rejects resource-scope and capability escapes", async () => {
  const escaped = proposal();
  escaped.documentId = "other-document";
  await assert.rejects(
    createPlatformNotepadAiService({ generateProposal: async () => escaped }).generateProposal(request()),
    (error: unknown) => error instanceof PlatformNotepadAiError && error.status === 502
  );

  const forbidden = proposal();
  forbidden.operations = [{
    operationId: "operation-2",
    type: "deleteBlocks",
    yjsField: "default",
    nodeIds: ["paragraph-1"]
  }];
  await assert.rejects(
    createPlatformNotepadAiService({ generateProposal: async () => forbidden }).generateProposal(request()),
    /outside the request capability envelope/u
  );
});

test("Notepad AI service rejects proposals based on another collaborative revision", async () => {
  const stale = proposal();
  stale.baseRevision = { ...stale.baseRevision, yjsStateVector: "different" };
  await assert.rejects(
    createPlatformNotepadAiService({ generateProposal: async () => stale }).generateProposal(request()),
    (error: unknown) => error instanceof PlatformNotepadAiError && error.status === 409
  );
});

test("Notepad AI service classifies model candidate rejection separately from infrastructure failure", async () => {
  for (const message of [
    "Platform writing model returned meta text instead of a polished selection",
    "NOTEPAD_AI_POLISH_SEMANTIC_DRIFT:mandatory-obligation",
    "NOTEPAD_AI_UNGROUNDED_CONTINUATION:language-mismatch"
  ]) {
    await assert.rejects(
      createPlatformNotepadAiService({
        generateProposal: async () => { throw new Error(message); }
      }).generateProposal(request()),
      (error: unknown) => error instanceof PlatformNotepadAiError
        && error.status === 422
        && error.message === message
    );
  }
});

test("Notepad AI service classifies an authoritative polish selection change as a revision conflict", async () => {
  await assert.rejects(
    createPlatformNotepadAiService({
      generateProposal: async () => {
        throw new Error("The authoritative Notepad selection changed before polishing");
      }
    }).generateProposal(request()),
    (error: unknown) => error instanceof PlatformNotepadAiError && error.status === 409
  );
});
