import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { ActionAttachmentService } from "./action_attachment_service.js";

describe("Action attachment staging", () => {
  it("stages a bounded attachment stream without buffering it in the route", async () => {
    const blobs = memoryBlobs();
    const service = new ActionAttachmentService(
      blobs.store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const staged = await service.stageStream((async function* () {
      yield Buffer.from("streamed-");
      yield Buffer.from("evidence");
    })(), "evidence.txt", "text/plain", {
      actionTypeId: "update-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    });
    assert.equal(staged.attachment.sizeBytes, 17);
    assert.equal([...blobs.blobs.values()][0]?.toString("utf8"), "streamed-evidence");
  });

  it("stages and validates a tenant-scoped attachment before proposal binding", async () => {
    const persistence = createMemoryPlatformPersistence();
    const blobs = memoryBlobs();
    const service = new ActionAttachmentService(
      blobs.store,
      persistence,
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "update-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(
      Buffer.from("evidence"),
      "evidence.txt",
      "text/plain",
      scope
    );
    const action = {
      id: "update-order",
      parameters: [{
        id: "evidence",
        label: "Evidence",
        type: "attachment",
        required: true
      }]
    } as ActionTypeDefinition;
    const validated = await service.validateAndNormalizeParameters(
      action,
      { evidence: JSON.stringify(staged.attachment) },
      {
        actionTypeId: scope.actionTypeId,
        projectId: scope.projectId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        principalId: scope.principalId
      }
    );
    assert.equal(validated.ok, true);
    if (!validated.ok) return;
    assert.deepEqual(validated.attachmentIds, [staged.attachment.attachmentId]);
    assert.deepEqual(validated.parameters?.evidence, staged.attachment);
    await service.bindToProposal(validated.attachmentIds, "proposal-1", {
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      principalId: scope.principalId
    });
    await service.linkExecutedProposal({
      proposalId: "proposal-1",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: [{
        id: "update-order",
        label: "Update order",
        permission: "write",
        target: "Order/order-1",
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }]
    } as WriteProposalRecord);
    const linked = await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "order-1",
      scope
    );
    assert.equal(linked?.content.toString("utf8"), "evidence");
    assert.equal(await service.objectPropertyReferencesAttachment(
      staged.attachment.attachmentId,
      "Order",
      "order-1",
      { evidence: staged.attachment },
      scope
    ), true);
    assert.equal(await service.objectPropertyReferencesAttachment(
      staged.attachment.attachmentId,
      "Order",
      "order-1",
      { evidence: null },
      scope
    ), false);
    assert.equal(await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "order-2",
      scope
    ), null);
  });

  it("rejects cross-principal reuse and forged attachment metadata", async () => {
    const service = new ActionAttachmentService(
      memoryBlobs().store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const staged = await service.stage(Buffer.from("proof"), "proof.txt", "text/plain", {
      actionTypeId: "action-a",
      parameterId: "proof",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    });
    const action = {
      id: "action-a",
      parameters: [{
        id: "proof",
        label: "Proof",
        type: "attachment",
        required: true
      }]
    } as ActionTypeDefinition;
    const wrongPrincipal = await service.validateAndNormalizeParameters(
      action,
      { proof: staged.attachment },
      {
        actionTypeId: "action-a",
        projectId: "project-a",
        organizationId: "org-a",
        spaceId: "space-a",
        principalId: "user-b"
      }
    );
    assert.equal(wrongPrincipal.ok, false);
    const forged = await service.validateAndNormalizeParameters(
      action,
      { proof: { ...staged.attachment, sizeBytes: staged.attachment.sizeBytes + 1 } },
      {
        actionTypeId: "action-a",
        projectId: "project-a",
        organizationId: "org-a",
        spaceId: "space-a",
        principalId: "user-a"
      }
    );
    assert.equal(forged.ok, false);
  });

  it("enforces the ten-object lifetime link limit", async () => {
    const service = new ActionAttachmentService(
      memoryBlobs().store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "bulk-update",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(Buffer.from("proof"), "proof.txt", "text/plain", scope);
    await service.bindToProposal([staged.attachment.attachmentId], "proposal-limit", {
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      principalId: scope.principalId
    });
    await assert.rejects(() => service.linkExecutedProposal({
      proposalId: "proposal-limit",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: Array.from({ length: 11 }, (_, index) => ({
        id: `update-${index}`,
        label: "Update",
        permission: "write",
        target: `Order/order-${index}`,
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }))
    } as WriteProposalRecord), /10-object lifetime link limit/);
  });

  it("links Function-created object attachments only to the connector-authoritative object ID", async () => {
    const service = new ActionAttachmentService(
      memoryBlobs().store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-28T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "create-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(Buffer.from("proof"), "proof.txt", "text/plain", scope);
    await service.bindToProposal([staged.attachment.attachmentId], "proposal-create", scope);
    const proposal = {
      proposalId: "proposal-create",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: [{
        id: "function-create",
        label: "Create order",
        permission: "write",
        target: "Order/temporary-id",
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }]
    } as WriteProposalRecord;
    const outbox = {
      executorDryRun: {
        payloadPreview: {
          kind: "action_logic_function_ontology_edit_plan",
          editPlan: {
            version: "1",
            edits: [{
              id: "create-order-edit",
              kind: "create_object",
              objectTypeId: "Order",
              objectId: "temporary-id",
              properties: { evidence: staged.attachment }
            }]
          }
        }
      },
      executorExecution: {
        createdObjects: [{
          editId: "create-order-edit",
          objectTypeId: "Order",
          objectId: "authoritative-order-42"
        }]
      }
    } as WriteExecutionOutboxRecord;

    await service.linkExecutedProposal(proposal, outbox);

    assert.equal((await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "authoritative-order-42",
      scope
    ))?.content.toString("utf8"), "proof");
    assert.equal(await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "temporary-id",
      scope
    ), null);
  });

  it("links a Data Connection create rule attachment to its authoritative result", async () => {
    const service = new ActionAttachmentService(
      memoryBlobs().store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-28T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "create-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(Buffer.from("proof"), "proof.txt", "text/plain", scope);
    await service.bindToProposal([staged.attachment.attachmentId], "proposal-direct-create", scope);
    const proposal = {
      proposalId: "proposal-direct-create",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: [{
        id: "create-order-effect",
        label: "Create order",
        permission: "write",
        target: "Order/client-placeholder",
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }]
    } as WriteProposalRecord;
    const outbox = {
      executorDryRun: {
        payloadPreview: {
          kind: "action_data_connection_writeback",
          createdObject: {
            editId: "create-order-effect",
            objectTypeId: "Order"
          }
        }
      },
      executorExecution: {
        createdObjects: [{
          editId: "create-order-effect",
          objectTypeId: "Order",
          objectId: "canonical-order-99"
        }]
      }
    } as WriteExecutionOutboxRecord;

    await service.linkExecutedProposal(proposal, outbox);

    assert.equal((await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "canonical-order-99",
      scope
    ))?.content.toString("utf8"), "proof");
    assert.equal(await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "client-placeholder",
      scope
    ), null);
  });

  it("reconciles deleted objects and unlinked properties after the indexing grace period", async () => {
    const blobs = memoryBlobs();
    let now = new Date("2026-07-25T10:00:00.000Z");
    const service = new ActionAttachmentService(
      blobs.store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => now
    );
    const scope = {
      actionTypeId: "update-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const resolvedPrincipal = {
      id: scope.principalId,
      groups: ["operators"],
      permissions: ["ontology.object.read"],
      markingIds: ["operations"],
      source: "verified_session" as const
    };
    service.attachObjectAccessResolver(async (principalId, tenant) => ({
      ...tenant,
      mode: "read",
      scope: "project",
      principal: { ...resolvedPrincipal, id: principalId }
    }));
    const staged = await service.stage(Buffer.from("evidence"), "evidence.txt", "text/plain", scope);
    await service.bindToProposal([staged.attachment.attachmentId], "proposal-cleanup", scope);
    await service.linkExecutedProposal({
      proposalId: "proposal-cleanup",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: [{
        id: "update-order",
        label: "Update order",
        permission: "write",
        target: "Order/order-1",
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }]
    } as WriteProposalRecord);

    const beforeGrace = await service.reconcileLinkedOrphans({
      async get() {
        return { properties: { evidence: null } };
      }
    });
    assert.equal(beforeGrace.deleted, 0);
    assert.equal(blobs.blobs.size, 1);

    now = new Date("2026-07-25T12:00:00.000Z");
    let observedAccess: unknown;
    const reconciled = await service.reconcileLinkedOrphans({
      async get(_objectTypeId, _objectId, access, objectScope) {
        observedAccess = { access, objectScope };
        return { properties: { evidence: null } };
      }
    });
    assert.deepEqual(reconciled, { scanned: 1, updated: 1, deleted: 1, failed: 0 });
    assert.deepEqual(observedAccess, {
      access: {
        projectId: scope.projectId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        mode: "read",
        scope: "project",
        principal: resolvedPrincipal
      },
      objectScope: { scope: "project" }
    });
    assert.equal(blobs.blobs.size, 0);
    assert.equal(await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "order-1",
      scope
    ), null);
  });

  it("preserves linked attachments when current principal access cannot be refreshed", async () => {
    const blobs = memoryBlobs();
    let now = new Date("2026-07-25T10:00:00.000Z");
    const service = new ActionAttachmentService(
      blobs.store,
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => now
    );
    const scope = {
      actionTypeId: "update-order",
      parameterId: "evidence",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(Buffer.from("evidence"), "evidence.txt", "text/plain", scope);
    await service.bindToProposal([staged.attachment.attachmentId], "proposal-revoked", scope);
    await service.linkExecutedProposal({
      proposalId: "proposal-revoked",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      actions: [{
        id: "update-order",
        label: "Update order",
        permission: "write",
        target: "Order/order-1",
        payloadPreview: { evidence: staged.attachment },
        riskLevel: "medium"
      }]
    } as WriteProposalRecord);
    service.attachObjectAccessResolver(async () => null);
    now = new Date("2026-07-25T12:00:00.000Z");

    let objectReads = 0;
    const reconciled = await service.reconcileLinkedOrphans({
      async get() {
        objectReads += 1;
        return null;
      }
    });

    assert.deepEqual(reconciled, { scanned: 1, updated: 0, deleted: 0, failed: 1 });
    assert.equal(objectReads, 0);
    assert.equal(blobs.blobs.size, 1);
    assert.equal((await service.readLinked(
      staged.attachment.attachmentId,
      "Order",
      "order-1",
      scope
    ))?.content.toString("utf8"), "evidence");
  });
});

function memoryBlobs(): { store: PlatformBlobStore; blobs: Map<string, Buffer> } {
  const blobs = new Map<string, Buffer>();
  const store: PlatformBlobStore = {
    async delete(blobRef) {
      return blobs.delete(blobRef);
    },
    async list() {
      return [];
    },
    async read(blobRef) {
      const value = blobs.get(blobRef);
      if (!value) throw new Error("blob not found");
      return value;
    },
    async *stream(blobRef) {
      yield await store.read(blobRef);
    },
    async write(input) {
      const sha256 = createHash("sha256").update(input.content).digest("hex");
      const blobRef = `memory://${input.collection}/${sha256}`;
      blobs.set(blobRef, input.content);
      return {
        backend: "local-fs",
        blobRef,
        metadata: {},
        sha256,
        sizeBytes: input.content.length
      };
    },
    async writeStream(input) {
      const chunks: Buffer[] = [];
      for await (const chunk of input.content) chunks.push(Buffer.from(chunk));
      const content = Buffer.concat(chunks);
      const sha256 = createHash("sha256").update(content).digest("hex");
      await input.validateBeforePublish?.({ sha256, sizeBytes: content.length });
      return store.write({ ...input, content });
    }
  };
  return { store, blobs };
}
