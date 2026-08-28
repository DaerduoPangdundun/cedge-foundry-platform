import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, WriteProposalRecord } from "#shared/actions";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { ActionMediaService } from "./action_media_service.js";

describe("Action media staging", () => {
  it("stages a bounded media stream without buffering it in the route", async () => {
    const service = new ActionMediaService(
      memoryBlobStore(),
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const staged = await service.stageStream((async function* () {
      yield Buffer.from("image-");
      yield Buffer.from("bytes");
    })(), "inspection.png", "image/png", "ri.mio.main.media-set.inspections", {
      actionTypeId: "update-inspection",
      parameterId: "image",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    });
    assert.equal(staged.media.sizeBytes, 11);
  });

  it("keeps media staged until the bound proposal executes successfully", async () => {
    const persistence = createMemoryPlatformPersistence();
    const blobs = memoryBlobStore();
    const service = new ActionMediaService(
      blobs,
      persistence,
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "update-inspection",
      parameterId: "image",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(
      Buffer.from("image"),
      "inspection.png",
      "image/png",
      "ri.mio.main.media-set.inspections",
      scope
    );
    const action = {
      id: scope.actionTypeId,
      parameters: [{
        id: "image",
        label: "Image",
        type: "media_reference",
        required: true,
        mediaSourceRid: "ri.mio.main.media-set.inspections"
      }]
    } as ActionTypeDefinition;
    const validated = await service.validateAndNormalizeParameters(
      action,
      { image: JSON.stringify(staged.media) },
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
    const reference = validated.parameters?.image as Record<string, unknown>;
    assert.equal(reference.kind, "media_reference");
    assert.equal(reference.mediaSourceRid, staged.media.mediaSourceRid);

    const before = await persistence.listRecords({
      namespace: "test-runtime",
      area: "media-sets",
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      recordType: "media_reference",
      limit: 10
    });
    assert.equal(before.length, 0);
    await service.bindToProposal(validated.mediaUploadIds, "proposal-1", {
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      principalId: scope.principalId
    });
    await service.commitExecutedProposal({
      proposalId: "proposal-1",
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      requestedBy: scope.principalId,
      parameters: validated.parameters,
      actions: []
    } as unknown as WriteProposalRecord);
    const committed = await persistence.listRecords({
      namespace: "test-runtime",
      area: "media-sets",
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      recordType: "media_reference",
      limit: 10
    });
    assert.equal(committed.length, 1);
    assert.equal((committed[0]!.payload as Record<string, unknown>).mediaSourceRid, staged.media.mediaSourceRid);
    const listed = await service.listCommitted(
      staged.media.mediaSourceRid,
      scope.projectId,
      scope
    );
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.mediaId, reference.mediaId);
    const readable = await service.streamCommitted(
      staged.media.mediaSourceRid,
      String(reference.mediaId),
      scope.projectId,
      scope
    );
    assert.ok(readable);
    const chunks: Buffer[] = [];
    for await (const chunk of readable.stream) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString("utf8"), "image");
    assert.equal(await service.streamCommitted(
      staged.media.mediaSourceRid,
      String(reference.mediaId),
      "other-project",
      scope
    ), null);
  });

  it("rejects a staged upload when the configured Media Set RID changes", async () => {
    const service = new ActionMediaService(
      memoryBlobStore(),
      createMemoryPlatformPersistence(),
      "test-runtime",
      () => new Date("2026-07-25T10:00:00.000Z")
    );
    const scope = {
      actionTypeId: "update-inspection",
      parameterId: "image",
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      principalId: "user-a"
    };
    const staged = await service.stage(
      Buffer.from("image"),
      "inspection.png",
      "image/png",
      "ri.mio.main.media-set.original",
      scope
    );
    const result = await service.validateAndNormalizeParameters({
      id: scope.actionTypeId,
      parameters: [{
        id: "image",
        label: "Image",
        type: "media_reference",
        required: true,
        mediaSourceRid: "ri.mio.main.media-set.changed"
      }]
    } as ActionTypeDefinition, { image: staged.media }, {
      actionTypeId: scope.actionTypeId,
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      principalId: scope.principalId
    });
    assert.equal(result.ok, false);
  });
});

function memoryBlobStore(): PlatformBlobStore {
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
      const value = blobs.get(blobRef);
      if (!value) throw new Error("blob not found");
      yield value;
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
  return store;
}
