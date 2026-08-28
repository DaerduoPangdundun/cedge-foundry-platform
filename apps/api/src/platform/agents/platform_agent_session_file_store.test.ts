import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentSessionRecord
} from "#shared/agents";
import type {
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryIngestRequest
} from "#shared/memory";
import type { PlatformMemoryService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformAgentSessionFileStore } from "./platform_agent_session_file_store.js";

describe("platform agent session file store", () => {
  it("accepts internal Buffer uploads without routing through the public Base64 contract", async () => {
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "session-file-buffer-test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const session = sessionRecord();
    const content = Buffer.from([0, 1, 2, 3, 4]);

    const uploaded = await store.uploadSessionFiles(session, {
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      actor: "agent-user",
      files: [{ fileName: "direct.bin", mimeType: "application/octet-stream", content }]
    });
    const read = await store.readSessionFile(session, {
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      actor: "agent-user",
      fileId: uploaded.files[0]?.fileId
    });

    assert.deepEqual(read.content, content);
  });

  it("commits file metadata and audit in one tenant-scoped batch", async () => {
    const memory = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = {
      ...memory,
      async writeBatch(operations: PlatformPersistenceWriteOperation[]) {
        batches.push(operations);
        await memory.writeBatch(operations);
      }
    } as PlatformPersistenceService;
    const content = Buffer.from([1, 2, 3]);
    const blobStore: PlatformBlobStore = {
      async write(input) {
        return {
          backend: "local-fs",
          blobRef: `local://test/${"a".repeat(64)}`,
          metadata: input.metadata ?? {},
          sha256: "a".repeat(64),
          sizeBytes: input.content.byteLength
        };
      },
      async read() { return content; },
      async delete() { return true; },
      async list() { return []; },
      async *stream() { yield content; }
    };
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "session-file-atomic-test",
      persistence,
      blobStore
    });
    const session = sessionRecord();

    await store.uploadSessionFiles(session, {
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      actor: "agent-user",
      files: [{
        fileName: "atomic.bin",
        mimeType: "application/octet-stream",
        contentBase64: content.toString("base64")
      }]
    });

    assert.deepEqual(batches[0]?.map((operation) => operation.kind), [
      "agent-runtime-session-files.upsert",
      "event.append"
    ]);
    assert.equal((await store.listSessionFiles(session, {
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      actor: "agent-user"
    })).total, 1);
  });

  it("queues text uploads into the session long-turn dataset and records skipped binaries", async () => {
    let observedIngest: PlatformLongTurnMemoryIngestRequest | undefined;
    let observedDrain: { scope: PlatformLongTurnMemoryAccessScope; limit?: number } | undefined;
    const memory = {
      startLongTurnIngestJob: async (request: PlatformLongTurnMemoryIngestRequest) => {
        observedIngest = request;
        return {
          ok: true,
          job: {
            jobId: "job-one",
            datasetId: request.datasetId ?? "missing",
            status: "queued",
            createdAt: "2026-07-06T12:00:00.000Z",
            updatedAt: "2026-07-06T12:00:00.000Z",
            organizationId: request.organizationId ?? "org-one",
            spaceId: request.spaceId ?? "space-one",
            projectId: request.projectId ?? "project-one",
            resourceId: request.resourceId,
            resourceType: request.resourceType,
            indexId: request.indexId,
            requestedDocuments: request.documents.length,
            completedDocuments: 0,
            chunks: 0,
            embedded: 0,
            failedEmbeddings: 0
          }
        };
      },
      runLongTurnIngestJobs: async (scope: PlatformLongTurnMemoryAccessScope, limit?: number) => {
        observedDrain = { scope, limit };
        return {
          ok: true,
          generatedAt: "2026-07-06T12:00:01.000Z",
          processed: 1,
          completed: 1,
          failed: 0,
          jobs: [{
            jobId: "job-one",
            datasetId: observedIngest?.datasetId ?? "missing",
            status: "completed",
            createdAt: "2026-07-06T12:00:00.000Z",
            updatedAt: "2026-07-06T12:00:01.000Z",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            requestedDocuments: observedIngest?.documents.length ?? 0,
            completedDocuments: observedIngest?.documents.length ?? 0,
            chunks: 1,
            embedded: 1,
            failedEmbeddings: 0
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });

    const uploaded = await store.uploadSessionFiles(sessionRecord(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      files: [{
        fileName: "invoice.txt",
        mimeType: "text/plain",
        contentBase64: Buffer.from("Invoice total: 100 USD").toString("base64")
      }, {
        fileName: "scan.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("%PDF-pretend-binary").toString("base64")
      }]
    }, memory);

    assert.equal(uploaded.total, 2);
    assert.equal(uploaded.queued, 1);
    assert.equal(uploaded.skipped, 1);
    assert.equal(uploaded.job?.jobId, "job-one");
    assert.equal(uploaded.job?.status, "completed");
    assert.equal(uploaded.job?.completedDocuments, 1);
    assert.equal(uploaded.job?.chunks, 1);
    assert.equal(uploaded.job?.embedded, 1);
    assert.equal(observedIngest?.datasetId, "agent-session:session-one");
    assert.equal(observedIngest?.collectionName, "agent_ephemeral_kb");
    assert.equal(observedIngest?.vectorNamespace, "agent_ephemeral_kb");
    assert.equal(observedIngest?.resourceId, "agent-session:agent-one:session-one");
    assert.equal(observedIngest?.resourceType, "runtime-agent-session");
    assert.equal(observedIngest?.indexId, "platform_long_turn_memory");
    assert.equal(observedIngest?.documents.length, 1);
    assert.match(observedIngest?.documents[0]?.text ?? "", /Invoice total/);
    assert.equal(observedDrain?.limit, 1);
    assert.deepEqual(observedDrain?.scope, {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      resourceId: "agent-session:agent-one:session-one",
      resourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory"
    });

    const listed = await store.listSessionFiles(sessionRecord(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    assert.equal(listed.total, 2);
    assert.deepEqual(new Set(listed.files.map((file) => file.status)), new Set(["queued", "skipped"]));
    assert.equal(listed.files.find((file) => file.fileName === "scan.pdf")?.skippedReason, "binary_extraction_not_available");
    assert.equal((listed.files.find((file) => file.fileName === "invoice.txt") as { contentBase64?: string } | undefined)?.contentBase64, undefined);

    const readInvoice = await store.readSessionFile(sessionRecord(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      fileName: "invoice.txt"
    });
    assert.equal(readInvoice.content.toString("utf8"), "Invoice total: 100 USD");
    assert.match(readInvoice.textPreview ?? "", /Invoice total/);

    const deleted = await store.deleteSessionFiles(sessionRecord(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    assert.equal(deleted.total, 2);
    assert.equal(deleted.queued, 0);
    assert.equal(deleted.skipped, 0);
    assert.deepEqual(new Set(deleted.files.map((file) => file.status)), new Set(["deleted"]));
    await assert.rejects(
      () => store.readSessionFile(sessionRecord(), {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        projectBinding: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        actor: "agent-user",
        fileName: "invoice.txt"
      }),
      /agent session file not found/
    );
  });

  it("rejects uploads before side effects when a session reaches its file capacity", async () => {
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "capacity-test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const scope = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent" as const,
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent" as const
      },
      actor: "agent-user"
    };

    for (let batch = 0; batch < 10; batch += 1) {
      await store.uploadSessionFiles(sessionRecord(), {
        ...scope,
        files: Array.from({ length: 10 }, (_, index) => ({
          fileName: `evidence-${batch}-${index}.bin`,
          mimeType: "application/octet-stream",
          contentBase64: Buffer.from([batch, index]).toString("base64")
        }))
      });
    }

    const beforeRejectedUpload = await store.listSessionFiles(sessionRecord(), scope);
    assert.equal(beforeRejectedUpload.total, 100);
    await assert.rejects(
      store.uploadSessionFiles(sessionRecord(), {
        ...scope,
        files: [{
          fileName: "one-too-many.bin",
          mimeType: "application/octet-stream",
          contentBase64: Buffer.from([101]).toString("base64")
        }]
      }),
      (error: unknown) => error instanceof Error
        && error.message === "agent session accepts at most 100 files"
        && (error as Error & { status?: number }).status === 413
    );
    const afterRejectedUpload = await store.listSessionFiles(sessionRecord(), scope);
    assert.equal(afterRejectedUpload.total, 100);
  });

  it("uses structured extraction for session PDF and spreadsheet uploads", async () => {
    let observedIngest: PlatformLongTurnMemoryIngestRequest | undefined;
    const memory = {
      startLongTurnIngestJob: async (request: PlatformLongTurnMemoryIngestRequest) => {
        observedIngest = request;
        return {
          ok: true,
          job: {
            jobId: "job-structured",
            datasetId: request.datasetId ?? "missing",
            status: "queued",
            createdAt: "2026-07-06T12:00:00.000Z",
            updatedAt: "2026-07-06T12:00:00.000Z",
            organizationId: request.organizationId ?? "org-one",
            spaceId: request.spaceId ?? "space-one",
            projectId: request.projectId ?? "project-one",
            resourceId: request.resourceId,
            resourceType: request.resourceType,
            indexId: request.indexId,
            requestedDocuments: request.documents.length,
            completedDocuments: 0,
            chunks: 0,
            embedded: 0,
            failedEmbeddings: 0
          }
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "test",
      textExtractor: (input) => input.fileName.endsWith(".pdf")
        ? {
            format: "pdf",
            textPreview: "Invoice PDF field table: declaration number ABC-123 total 100 USD.",
            previewBytes: 64,
            truncated: false,
            quality: "readable",
            parser: "test-pdf",
            pages: 1,
            derivedTableCount: 1,
            derivedColumnCount: 3
          }
        : input.fileName.endsWith(".xlsx")
          ? {
              format: "xlsx",
              textPreview: "Sheet Customs rows: HS Code 8471 Quantity 2 Value 100 USD.",
              previewBytes: 58,
              truncated: false,
              quality: "readable",
              parser: "test-xlsx",
              tableCount: 1,
              tableRowCount: 2
            }
          : undefined,
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });

    const uploaded = await store.uploadSessionFiles(sessionRecord(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      files: [{
        fileName: "declaration.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("%PDF-pretend-binary").toString("base64")
      }, {
        fileName: "invoice.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        contentBase64: Buffer.from("pretend-xlsx").toString("base64")
      }]
    }, memory);

    assert.equal(uploaded.total, 2);
    assert.equal(uploaded.queued, 2);
    assert.equal(uploaded.skipped, 0);
    assert.equal(uploaded.job?.requestedDocuments, 2);
    assert.equal(observedIngest?.documents.length, 2);
    assert.match(observedIngest?.documents[0]?.text ?? "", /Extraction: format=pdf/);
    assert.match(observedIngest?.documents[0]?.text ?? "", /PDF structured preview/);
    assert.match(observedIngest?.documents[0]?.text ?? "", /declaration number ABC-123/);
    assert.match(observedIngest?.documents[1]?.text ?? "", /Extraction: format=xlsx/);
    assert.match(observedIngest?.documents[1]?.text ?? "", /HS Code 8471/);
    assert.deepEqual(observedIngest?.documents.map((document) => document.metadata?.extraction && "extraction"), [
      "extraction",
      "extraction"
    ]);
  });

  it("persists uploaded file metadata and blob content across store instances", async () => {
    const persistence = createMemoryPlatformPersistence();
    const blobContent = new Map<string, Buffer>();
    let blobSequence = 0;
    const blobStore: PlatformBlobStore = {
      write: async (input) => {
        const blobRef = `local://platform-blobs/test/agent-session-files/blob-${++blobSequence}`;
        blobContent.set(blobRef, input.content);
        return {
          backend: "local-fs",
          blobRef,
          metadata: input.metadata ?? {},
          sha256: "a".repeat(64),
          sizeBytes: input.content.byteLength
        };
      },
      read: async (blobRef) => {
        const content = blobContent.get(blobRef);
        if (!content) throw new Error("blob not found");
        return content;
      },
      delete: async (blobRef) => blobContent.delete(blobRef),
      list: async () => [],
      stream: async function* (blobRef) {
        const content = blobContent.get(blobRef);
        if (!content) throw new Error("blob not found");
        yield content;
      }
    };
    const options = {
      area: "agents",
      namespace: "durable-session-files",
      persistence,
      blobStore,
      now: () => new Date("2026-07-06T12:00:00.000Z")
    };
    const firstStore = createPlatformAgentSessionFileStore(options);
    const requestScope = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent" as const,
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent" as const
      },
      organizationId: "org-one",
      spaceId: "space-one",
      actor: "agent-user"
    };

    const uploaded = await firstStore.uploadSessionFiles(sessionRecord(), {
      ...requestScope,
      files: [{
        fileName: "evidence.bin",
        mimeType: "application/octet-stream",
        contentBase64: Buffer.from([1, 2, 3, 4]).toString("base64")
      }]
    });
    const restartedStore = createPlatformAgentSessionFileStore(options);
    const listed = await restartedStore.listSessionFiles(sessionRecord(), requestScope);
    const read = await restartedStore.readSessionFile(sessionRecord(), {
      ...requestScope,
      fileId: uploaded.files[0]?.fileId
    });

    assert.equal(listed.total, 1);
    assert.deepEqual(read.content, Buffer.from([1, 2, 3, 4]));
    assert.equal(blobContent.size, 1);

    const storedBlobRef = blobContent.keys().next().value;
    assert.ok(storedBlobRef);
    blobContent.set(storedBlobRef, Buffer.from([1, 2, 3, 4, 5]));
    await assert.rejects(
      restartedStore.readSessionFile(sessionRecord(), {
        ...requestScope,
        fileId: uploaded.files[0]?.fileId
      }),
      /content size does not match its persisted metadata/
    );

    await restartedStore.deleteSessionFiles(sessionRecord(), requestScope);
    assert.equal(blobContent.size, 1);
    await assert.rejects(
      restartedStore.readSessionFile(sessionRecord(), {
        ...requestScope,
        fileId: uploaded.files[0]?.fileId
      }),
      /agent session file not found/
    );
  });

  it("does not corrupt another session that references the same content-addressed blob", async () => {
    const persistence = createMemoryPlatformPersistence();
    const sharedBlobRef = `local://platform-blobs/test/agent-session-files/${"b".repeat(64)}`;
    const content = Buffer.from("shared evidence");
    let deleted = false;
    const blobStore: PlatformBlobStore = {
      write: async (input) => ({
        backend: "local-fs",
        blobRef: sharedBlobRef,
        metadata: input.metadata ?? {},
        sha256: "b".repeat(64),
        sizeBytes: input.content.byteLength
      }),
      read: async () => {
        if (deleted) throw new Error("blob not found");
        return content;
      },
      delete: async () => {
        deleted = true;
        return true;
      },
      list: async () => [],
      stream: async function* () { yield content; }
    };
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "shared-session-files",
      persistence,
      blobStore,
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const scope = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent" as const,
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent" as const
      },
      organizationId: "org-one",
      spaceId: "space-one",
      actor: "agent-user"
    };
    const firstSession = sessionRecord("session-one");
    const secondSession = sessionRecord("session-two");
    await store.uploadSessionFiles(firstSession, {
      ...scope,
      files: [{ fileName: "first.bin", contentBase64: content.toString("base64") }]
    });
    const secondUpload = await store.uploadSessionFiles(secondSession, {
      ...scope,
      files: [{ fileName: "second.bin", contentBase64: content.toString("base64") }]
    });

    await store.deleteSessionFiles(firstSession, scope);
    const surviving = await store.readSessionFile(secondSession, {
      ...scope,
      fileId: secondUpload.files[0]!.fileId
    });

    assert.equal(deleted, false);
    assert.deepEqual(surviving.content, content);
  });

  it("does not delete content-addressed blobs when the audit event append fails", async () => {
    const persistence = createMemoryPlatformPersistence();
    persistence.appendEvent = async () => {
      throw new Error("audit unavailable");
    };
    const sharedBlobRef = `local://platform-blobs/test/agent-session-files/${"a".repeat(64)}`;
    const blobContent = new Map([[sharedBlobRef, Buffer.from([1, 2, 3, 4])]]);
    const deletedBlobRefs: string[] = [];
    const blobStore: PlatformBlobStore = {
      write: async (input) => ({
        backend: "local-fs",
        blobRef: sharedBlobRef,
        metadata: input.metadata ?? {},
        sha256: "a".repeat(64),
        sizeBytes: input.content.byteLength
      }),
      read: async (blobRef) => {
        const content = blobContent.get(blobRef);
        if (!content) throw new Error("blob not found");
        return content;
      },
      delete: async (blobRef) => {
        deletedBlobRefs.push(blobRef);
        return blobContent.delete(blobRef);
      },
      list: async () => [],
      stream: async function* (blobRef) {
        const content = blobContent.get(blobRef);
        if (!content) throw new Error("blob not found");
        yield content;
      }
    };
    const store = createPlatformAgentSessionFileStore({
      area: "agents",
      namespace: "failed-session-file-audit",
      persistence,
      blobStore,
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });

    await assert.rejects(
      store.uploadSessionFiles(sessionRecord(), {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        projectBinding: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        actor: "agent-user",
        files: [{
          fileName: "shared.bin",
          mimeType: "application/octet-stream",
          contentBase64: Buffer.from([1, 2, 3, 4]).toString("base64")
        }]
      }),
      /audit unavailable/
    );

    assert.deepEqual(deletedBlobRefs, []);
    assert.deepEqual(blobContent.get(sharedBlobRef), Buffer.from([1, 2, 3, 4]));
  });
});

function sessionRecord(sessionId = "session-one"): PlatformAgentSessionRecord {
  return {
    sessionId,
    agentId: "agent-one",
    status: "active",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-07-06T12:00:00.000Z",
    updatedAt: "2026-07-06T12:00:00.000Z",
    createdBy: "agent-user",
    updatedBy: "agent-user",
    lastHeartbeatAt: "2026-07-06T12:00:00.000Z",
    expiresAt: "2026-07-06T14:00:00.000Z",
    ttlSeconds: 7200,
    organizationId: "org-one",
    spaceId: "space-one",
    datasetId: `agent-session:${sessionId}`,
    knowledgeResourceId: `agent-session:agent-one:${sessionId}`,
    knowledgeResourceType: "runtime-agent-session",
    indexId: "platform_long_turn_memory",
    vectorIsolation: "dataset",
    vectorCollectionName: "agent_ephemeral_kb"
  };
}
