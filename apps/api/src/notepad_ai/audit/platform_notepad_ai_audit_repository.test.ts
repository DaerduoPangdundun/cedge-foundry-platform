import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTEPAD_AI_APPLICATION_AUDIT_KIND,
  NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
  type NotepadAiApplicationAuditRequest,
  type NotepadAiApplicationPreparationRequest,
  type NotepadAiProposal,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import { createPlatformNotepadAiAuditRepository } from "./platform_notepad_ai_audit_repository.js";

test("Notepad AI audit repository stores immutable proposals and accepted operation ids", async () => {
  const persistence = createMemoryPlatformPersistence();
  const repository = createPlatformNotepadAiAuditRepository(
    persistence,
    { namespace: "foundry-platform" },
    { organizationId: "org-a", spaceId: "space-a" }
  );
  const storedProposal = await repository.storeProposal({
    proposal: proposal(),
    request: request(),
    actorId: "user-a",
    provider: {
      modelId: "deepseek-v4-pro",
      provider: "deepseek",
      toolNames: ["notepad.search_project_references"],
      inputTokens: 200,
      outputTokens: 80
    }
  });
  const storedPreparation = await repository.storeApplicationPreparation({
    request: applicationPreparation(),
    actorId: "reviewer-a"
  });
  const storedApplication = await repository.storeApplication({
    request: application(),
    actorId: "reviewer-a"
  });
  const audit = await repository.listDocumentAudit("project-a", "document-a");

  assert.equal(storedProposal.actorId, "user-a");
  assert.equal(storedProposal.provider.modelId, "deepseek-v4-pro");
  assert.deepEqual(storedProposal.referencedResources.map((resource) => resource.resourceId), ["policy-a"]);
  assert.equal(storedPreparation.actorId, "reviewer-a");
  assert.equal(storedApplication.actorId, "reviewer-a");
  assert.deepEqual(storedApplication.acceptedOperationIds, ["insert-1"]);
  assert.equal(audit.proposals.length, 1);
  assert.equal(audit.applicationPreparations.length, 1);
  assert.equal(audit.applications.length, 1);
  const auditWithInvalidLimit = await repository.listDocumentAudit("project-a", "document-a", Number.NaN);
  assert.equal(auditWithInvalidLimit.proposals.length, 1);

  const repeatedPreparation = await repository.storeApplicationPreparation({
    request: applicationPreparation(),
    actorId: "reviewer-a"
  });
  const repeatedApplication = await repository.storeApplication({
    request: application(),
    actorId: "reviewer-a"
  });
  assert.equal(repeatedPreparation.recordedAt, storedPreparation.recordedAt);
  assert.equal(repeatedApplication.recordedAt, storedApplication.recordedAt);

  await assert.rejects(
    () => repository.storeProposal({ proposal: proposal(), request: request(), actorId: "user-b" }),
    /already exists/u
  );
  await assert.rejects(
    () => repository.storeApplication({
      request: { ...application(), applicationId: "application-b", acceptedOperationIds: ["not-in-proposal"] },
      actorId: "reviewer-a"
    }),
    /outside the proposal/u
  );
  await assert.rejects(
    () => repository.storeApplication({
      request: { ...application(), applicationId: "application-without-preparation" },
      actorId: "reviewer-a"
    }),
    /preparation was not found/u
  );
  await assert.rejects(
    () => repository.storeApplicationPreparation({
      request: { ...applicationPreparation(), preparedAt: "2026-07-13T00:00:01.750Z" },
      actorId: "reviewer-a"
    }),
    /different content/u
  );
  await assert.rejects(
    () => repository.storeApplication({
      request: { ...application(), appliedAt: "2026-07-13T00:00:02.500Z" },
      actorId: "reviewer-a"
    }),
    /different content/u
  );
});

function request(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request", protocolVersion: 1, requestId: "request-a",
    projectId: "project-a", documentId: "document-a", runMode: "quick", intent: "draft",
    instruction: "Draft a grounded bilingual logistics paragraph.", locale: "zh-CN",
    revision: revision("state-a"),
    selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
    referencedResources: [{ projectId: "project-a", resourceId: "policy-a", resourceType: "runtime-notepad", title: "Policy A" }],
    allowedOperations: ["insertBlocks"], allowPlatformTools: true, maxProposalOperations: 4
  };
}

function proposal(): NotepadAiProposal {
  return {
    kind: "foundry.notepad.ai.proposal", protocolVersion: 1, proposalId: "proposal-a",
    requestId: "request-a", projectId: "project-a", documentId: "document-a",
    createdAt: "2026-07-13T00:00:01.000Z", summary: "Grounded proposal", baseRevision: revision("state-a"),
    operations: [{
      operationId: "insert-1", type: "insertBlocks", yjsField: "default", anchorNodeId: "paragraph-a", placement: "after",
      blocks: [{ type: "paragraph", attrs: { nodeId: "ai-paragraph-a" }, content: [{ type: "text", text: "Bilingual policy text" }] }]
    }],
    evidence: [{ evidenceId: "evidence-a", sourceType: "platformResource", title: "Policy A", sourceRef: "project://project-a/resources/policy-a#chunk-1" }],
    warnings: [], requiresReview: true
  };
}

function application(): NotepadAiApplicationAuditRequest {
  return {
    kind: NOTEPAD_AI_APPLICATION_AUDIT_KIND, protocolVersion: 1,
    applicationId: "application-a", proposalId: "proposal-a", projectId: "project-a", documentId: "document-a",
    acceptedOperationIds: ["insert-1"], baseRevision: revision("state-a"), appliedRevision: revision("state-b"),
    appliedAt: "2026-07-13T00:00:02.000Z"
  };
}

function applicationPreparation(): NotepadAiApplicationPreparationRequest {
  return {
    kind: NOTEPAD_AI_APPLICATION_PREPARATION_KIND, protocolVersion: 1,
    applicationId: "application-a", proposalId: "proposal-a", projectId: "project-a", documentId: "document-a",
    acceptedOperationIds: ["insert-1"], baseRevision: revision("state-a"),
    preparedAt: "2026-07-13T00:00:01.500Z"
  };
}

function revision(yjsStateVector: string) {
  return {
    editorSchemaVersion: 1,
    collaborationProtocolVersion: 1,
    yjsStateVector,
    capturedAt: "2026-07-13T00:00:00.000Z"
  };
}
