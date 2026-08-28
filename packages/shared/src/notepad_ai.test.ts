import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_JOB_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_REQUEST_KIND,
  NOTEPAD_AI_SESSION_KIND,
  NOTEPAD_AI_SESSION_MESSAGE_KIND,
  isNotepadAiProposal,
  isNotepadAiJobRecord,
  isNotepadAiApplicationPreparationRequest,
  isNotepadAiRequest,
  isNotepadAiSessionMessageRecord,
  isNotepadAiSessionRecord,
  type NotepadAiProposal,
  type NotepadAiJobRecord,
  type NotepadAiRequest
} from "./notepad_ai.js";

const revision = {
  editorSchemaVersion: 8,
  collaborationProtocolVersion: 1,
  yjsStateVector: "AQIDBA==",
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
    instruction: "将选中内容改写为专业、清晰的 bilingual policy text。",
    locale: "zh-CN",
    revision,
    selection: {
      yjsField: "default",
      sectionId: "root",
      from: 10,
      to: 36,
      nodeIds: ["paragraph-1"],
      selectedText: "退款申请 Refund request",
      truncated: false
    },
    nearbyText: "客户可以提交退款申请。Customers may submit a refund request.",
    outline: [{ nodeId: "heading-1", level: 1, title: "客户支持政策 Support policy" }],
    referencedResources: [{
      projectId: "project-1",
      resourceId: "dataset-1",
      resourceType: "dataset",
      title: "Support SLA"
    }],
    allowedOperations: ["replaceText", "setParagraphStyle"],
    allowPlatformTools: true,
    maxProposalOperations: 20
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
    summary: "重写选中段落并保留中英术语。",
    baseRevision: revision,
    operations: [
      {
        operationId: "operation-1",
        type: "replaceText",
        yjsField: "default",
        targetNodeId: "paragraph-1",
        fromOffset: 0,
        toOffset: 21,
        text: "客户可提交退款申请 Customers may submit a refund request.",
        expectedTextSha256: "a".repeat(64)
      },
      {
        operationId: "operation-2",
        type: "insertBlocks",
        yjsField: "default",
        anchorNodeId: "paragraph-1",
        placement: "after",
        blocks: [{
          type: "paragraph",
          attrs: { nodeId: "ai-paragraph-1", paragraphStyle: "normal" },
          content: [{ type: "text", text: "下一步 Next action" }]
        }]
      },
      {
        operationId: "operation-3",
        type: "setTableFormat",
        yjsField: "default",
        tableNodeId: "table-1",
        attributes: { tableStyle: "headerAccent", layoutMode: "fixed", widthPct: 100 }
      }
    ],
    evidence: [{
      evidenceId: "evidence-1",
      sourceType: "platformResource",
      title: "Support SLA",
      sourceRef: "project-1/dataset-1",
      excerpt: "Refund requests are accepted within 30 days."
    }],
    warnings: [],
    requiresReview: true
  };
}

describe("Notepad AI boundary contract", () => {
  it("accepts a bounded document context without editor or provider state", () => {
    assert.equal(isNotepadAiRequest(request()), true);
    assert.equal(isNotepadAiRequest({
      ...request(),
      cursorInsertion: { nodeId: "paragraph-1", textOffset: 21 }
    }), true);
    assert.equal(isNotepadAiRequest({
      ...request(),
      cursorInsertion: { nodeId: "paragraph-1", textOffset: -1 }
    }), false);
    const continuationRetry: NotepadAiRequest = {
      ...request(),
      intent: "draft",
      cursorInsertion: { nodeId: "paragraph-1", textOffset: 21 },
      previousSuggestionTexts: [" A previous governed continuation."],
      allowedOperations: ["replaceText"],
      allowPlatformTools: false,
      maxProposalOperations: 1
    };
    assert.equal(isNotepadAiRequest(continuationRetry), true);
    assert.equal(isNotepadAiRequest({ ...continuationRetry, previousSuggestionTexts: [] }), false);
    assert.equal(isNotepadAiRequest({
      ...continuationRetry,
      previousSuggestionTexts: ["First suggestion", "Second suggestion"]
    }), false);
    assert.equal(isNotepadAiRequest({ ...continuationRetry, intent: "expand" }), false);
  });

  it("accepts only exact, ordered selection polish targets", () => {
    const paragraphText = "The SLA response is due in 30 days.";
    const selectedText = "SLA response is due in 30 days";
    const polishRequest: NotepadAiRequest = {
      ...request(),
      selection: {
        ...request().selection,
        from: 4,
        to: 34,
        nodeIds: ["paragraph-1"],
        selectedText,
        truncated: false
      },
      targetNodes: [{ nodeId: "paragraph-1", text: paragraphText, truncated: false }],
      selectionReplacements: [{
        nodeId: "paragraph-1",
        fromOffset: 4,
        toOffset: 34,
        fromAffinity: "after",
        toAffinity: "before"
      }],
      allowedOperations: ["replaceText"],
      allowPlatformTools: false,
      maxProposalOperations: 1
    };

    assert.equal(isNotepadAiRequest(polishRequest), true);
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      previousSuggestionTexts: ["The SLA response is expected within 30 days."]
    }), true);
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      previousSuggestionTexts: []
    }), false);
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      previousSuggestionTexts: ["   "]
    }), false);
    assert.equal(isNotepadAiRequest({
      ...request(),
      previousSuggestionTexts: ["Previous suggestion"]
    }), false);
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      selectionReplacements: [{ ...polishRequest.selectionReplacements![0]!, fromOffset: 5 }]
    }), false);
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      selectionReplacements: [{ ...polishRequest.selectionReplacements![0]!, fromAffinity: "inside" }]
    }), false);
    assert.equal(isNotepadAiRequest({ ...polishRequest, allowPlatformTools: true }), false);
    assert.equal(isNotepadAiRequest({ ...polishRequest, maxProposalOperations: 2 }), false);
    assert.equal(isNotepadAiRequest({ ...polishRequest, intent: "changeTone" }), false);

    const secondText = "The owner replies by 18:00.";
    assert.equal(isNotepadAiRequest({
      ...polishRequest,
      selection: {
        ...polishRequest.selection,
        nodeIds: ["paragraph-1", "paragraph-2"],
        selectedText: `${selectedText}\n${secondText}`
      },
      targetNodes: [
        ...polishRequest.targetNodes!,
        { nodeId: "paragraph-2", text: secondText, truncated: false }
      ],
      selectionReplacements: [
        ...polishRequest.selectionReplacements!,
        { nodeId: "paragraph-2", fromOffset: 0, toOffset: secondText.length }
      ],
      maxProposalOperations: 2
    }), true);
  });

  it("accepts structured review-first operations instead of HTML or Yjs updates", () => {
    assert.equal(isNotepadAiProposal(proposal()), true);
  });

  it("accepts only bounded pre-application audit preparations", () => {
    const preparation = {
      kind: NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      applicationId: "application-1",
      proposalId: "proposal-1",
      projectId: "project-1",
      documentId: "document-1",
      acceptedOperationIds: ["operation-1"],
      baseRevision: revision,
      preparedAt: "2026-07-12T00:00:02.000Z"
    };
    assert.equal(isNotepadAiApplicationPreparationRequest(preparation), true);
    assert.equal(isNotepadAiApplicationPreparationRequest({ ...preparation, acceptedOperationIds: [] }), false);
    assert.equal(isNotepadAiApplicationPreparationRequest({ ...preparation, appliedRevision: revision }), false);
  });

  it("rejects ungoverned request fields and duplicate operation ids", () => {
    assert.equal(isNotepadAiRequest({ ...request(), providerApiKey: "secret" }), false);
    const duplicate = proposal();
    duplicate.operations[1]!.operationId = duplicate.operations[0]!.operationId;
    assert.equal(isNotepadAiProposal(duplicate), false);
  });

  it("rejects arbitrary HTML, invalid hashes and proposals that bypass review", () => {
    const html = proposal() as unknown as Record<string, unknown>;
    (html.operations as Array<Record<string, unknown>>)[0]!.html = "<script>alert(1)</script>";
    assert.equal(isNotepadAiProposal(html), false);

    const invalidHash = proposal();
    const replace = invalidHash.operations[0];
    if (replace?.type === "replaceText") replace.expectedTextSha256 = "not-a-hash";
    assert.equal(isNotepadAiProposal(invalidHash), false);

    const directApply = { ...proposal(), requiresReview: false };
    assert.equal(isNotepadAiProposal(directApply), false);
  });

  it("validates Notepad-owned durable jobs without Agent or materialization identities", () => {
    const queued: NotepadAiJobRecord = {
      kind: NOTEPAD_AI_JOB_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      jobId: "notepad-job-1",
      projectId: "project-1",
      documentId: "document-1",
      status: "queued",
      attempt: 0,
      request: { ...request(), runMode: "job" },
      requestedBy: "user-1",
      requestedAt: "2026-07-12T00:00:00.000Z",
      updatedAt: "2026-07-12T00:00:00.000Z"
    };
    assert.equal(isNotepadAiJobRecord(queued), true);
    assert.equal(isNotepadAiJobRecord({
      ...queued,
      status: "succeeded",
      startedAt: "2026-07-12T00:00:01.000Z",
      finishedAt: "2026-07-12T00:00:02.000Z",
      proposalId: "proposal-1"
    }), true);
    assert.equal(isNotepadAiJobRecord({ ...queued, request: request() }), false);
    assert.equal(isNotepadAiJobRecord({ ...queued, status: "succeeded" }), false);
    assert.equal(isNotepadAiJobRecord({ ...queued, agentId: "agent-lite-1" }), false);
  });

  it("validates Notepad-owned writing sessions and immutable messages", () => {
    const session = {
      kind: NOTEPAD_AI_SESSION_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "notepad-session-1",
      projectId: "project-1",
      documentId: "document-1",
      title: "退款政策写作",
      status: "active",
      createdBy: "user-1",
      createdAt: "2026-07-13T01:00:00.000Z",
      updatedAt: "2026-07-13T01:01:00.000Z",
      nextSequence: 3,
      summary: {
        text: "用户希望根据物流政策补充退款处理边界。",
        throughSequence: 2,
        messageCount: 2,
        proposalIds: ["proposal-1"],
        updatedAt: "2026-07-13T01:01:00.000Z"
      }
    };
    const message = {
      kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "notepad-session-1",
      projectId: "project-1",
      documentId: "document-1",
      sequence: 2,
      role: "assistant",
      actorId: "platform-notepad-ai",
      text: "已生成一项必须审阅的新增段落建议。",
      createdAt: "2026-07-13T01:01:00.000Z",
      proposalId: "proposal-1"
    };
    assert.equal(isNotepadAiSessionRecord(session), true);
    assert.equal(isNotepadAiSessionMessageRecord(message), true);
    assert.equal(isNotepadAiSessionRecord({ ...session, agentId: "agent-lite-1" }), false);
    assert.equal(isNotepadAiSessionMessageRecord({ ...message, runId: "agent-run-1" }), false);
    assert.equal(isNotepadAiSessionMessageRecord({ ...message, role: "user", proposalId: "proposal-1" }), false);
  });

  it("requires a Notepad session id only for session-mode requests", () => {
    assert.equal(isNotepadAiRequest({ ...request(), runMode: "session", sessionId: "notepad-session-1" }), true);
    assert.equal(isNotepadAiRequest({ ...request(), runMode: "session" }), false);
    assert.equal(isNotepadAiRequest({ ...request(), sessionId: "notepad-session-1" }), false);
  });
});
