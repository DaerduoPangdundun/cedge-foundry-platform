import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionRegistryResponse,
  DataConnectionSyncArtifact,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import { createPlatformDatasetKernelFixedCollectionDigestAccumulator } from "#shared/platform-dataset-kernel";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { DataConnectionMirrorGenerationPersistence } from "../storage/data_connection_mirror_generation_persistence.js";
import { buildDataConnectionSyncSnapshot } from "./lineage.js";
import {
  dataConnectionMirrorMetadataWriteOperations,
  writeDataConnectionSyncMirrorProjections
} from "./mirror_projection.js";

describe("Data Connection immutable mirror generation projection", () => {
  it("sanitizes frozen atomic operations without mutating connector-owned input", async () => {
    const registry = testRegistry();
    const persistence = createMemoryPlatformPersistence();
    const written: PlatformPersistenceWriteOperation[] = [];
    persistence.writeBatch = async (operations) => { written.push(...operations); };
    const operation = Object.freeze({
      kind: "value.set" as const,
      key: Object.freeze({ namespace: "default", area: "data-connection", key: "frozen" }),
      payload: Object.freeze({ label: "wind\u0000direction" })
    });

    await writeDataConnectionSyncMirrorProjections(registry, [], [], {
      persistence,
      atomicOperations: [operation]
    });

    assert.equal(operation.payload.label, "wind\u0000direction");
    assert.deepEqual(written, [{
      kind: "value.set",
      key: { namespace: "default", area: "data-connection", key: "frozen" },
      payload: { label: "winddirection" }
    }]);
  });

  it("rejects inline snapshot rows instead of retaining a legacy publication path", async () => {
    const registry = testRegistry();
    const run = syncRun({ artifacts: [inlineArtifact()] });
    const snapshot = buildDataConnectionSyncSnapshot(registry, run);
    const persistence = createMemoryPlatformPersistence();

    await assert.rejects(
      writeDataConnectionSyncMirrorProjections(registry, [run], [snapshot], { persistence }),
      /reference-backed streaming artifacts; inline full-row snapshots are no longer a production write path/u
    );
  });

  it("publishes 2501 referenced rows in bounded generation batches and atomically activates the head", async () => {
    const rowCount = 2_501;
    const artifact = referenceArtifact(rowCount);
    const registry = testRegistry();
    const run = syncRun({ rows: rowCount, artifacts: [artifact] });
    const snapshot = buildDataConnectionSyncSnapshot(registry, run);
    const memory = createMemoryPlatformPersistence();
    const originalWriteBatch = memory.writeBatch.bind(memory);
    const stagedEvents: DataConnectionMirroredDatasetRowEventRecord[] = [];
    const batchSizes: number[] = [];
    const finalKinds: string[] = [];
    const generationPersistence = generationPersistenceStub({
      expectedRows: rowCount,
      stagedEvents,
      batchSizes
    });
    const persistence = Object.assign(memory, {
      dataConnectionMirrorGenerations: generationPersistence,
      writeBatch: async (operations: Parameters<typeof originalWriteBatch>[0]) => {
        finalKinds.push(...operations.map((operation) => operation.kind));
        await originalWriteBatch(operations.filter((operation) => operation.kind !== "data-connection.mirror-generation.activate"));
      }
    });

    const result = await writeDataConnectionSyncMirrorProjections(registry, [run], [snapshot], {
      persistence,
      organizationId: "organization-one",
      spaceId: "space-one",
      artifactStore: {
        writeRows: async () => artifact.rowDataReference!,
        readRows: async function* () {
          for (let index = 0; index < rowCount; index += 1) {
            yield {
              row: [`OR:wt.part.WTPart:${index}`, `PART-${index}`, `Part ${index}`],
              rowKey: `OR:wt.part.WTPart:${index}`
            };
          }
        }
      }
    });

    assert.deepEqual(batchSizes, [250, 250, 250, 250, 250, 250, 250, 250, 250, 250, 1]);
    assert.equal(stagedEvents.length, rowCount);
    assert.equal(result.summary.rowsMirrored, rowCount);
    assert.equal(result.summary.rowEvents, rowCount);
    assert.deepEqual(result.rowEvents, []);
    assert.equal(finalKinds.filter((kind) => kind === "data-connection.mirror-generation.activate").length, 1);
    assert.equal(finalKinds.includes("data-connection.mirrored-dataset-rows.write"), false);
  });

  it("aborts an unpublished generation when bounded staging fails", async () => {
    const artifact = referenceArtifact(1);
    const registry = testRegistry();
    const run = syncRun({ artifacts: [artifact] });
    const snapshot = buildDataConnectionSyncSnapshot(registry, run);
    const memory = createMemoryPlatformPersistence();
    let aborts = 0;
    const generationPersistence: DataConnectionMirrorGenerationPersistence = {
      ...generationPersistenceStub({ expectedRows: 1, stagedEvents: [], batchSizes: [] }),
      stageRows: async () => { throw new Error("staging failed"); },
      abort: async () => { aborts += 1; }
    };
    const persistence = Object.assign(memory, { dataConnectionMirrorGenerations: generationPersistence });

    await assert.rejects(
      writeDataConnectionSyncMirrorProjections(registry, [run], [snapshot], {
        persistence,
        artifactStore: {
          writeRows: async () => artifact.rowDataReference!,
          readRows: async function* () { yield { row: ["1", "PART-1", "Part 1"], rowKey: "1" }; }
        }
      }),
      /staging failed/u
    );
    assert.equal(aborts, 1);
  });

  it("metadata operations contain no row write operation", () => {
    const operations = dataConnectionMirrorMetadataWriteOperations("default", {
      mirrorRuns: [],
      ontologyDefinitions: []
    });
    assert.deepEqual(operations, []);
  });
});

function generationPersistenceStub(options: {
  expectedRows: number;
  stagedEvents: DataConnectionMirroredDatasetRowEventRecord[];
  batchSizes: number[];
}): DataConnectionMirrorGenerationPersistence {
  return {
    begin: async (input) => ({ generationId: input.generationId }),
    stageRows: async (input) => {
      options.batchSizes.push(input.events.length);
      options.stagedEvents.push(...input.events);
      return {
        acceptedRows: input.events.length,
        insertedRows: input.events.length,
        updatedRows: 0,
        unchangedRows: 0,
        publishEvents: input.events
      };
    },
    stageDeletes: async () => ({ deletedRows: 0, publishEvents: [] }),
    seal: async (input) => {
      const ids = createPlatformDatasetKernelFixedCollectionDigestAccumulator("dataset-kernel-row-event-record-ids");
      for (const event of options.stagedEvents) ids.add(event.eventId);
      return {
        generationId: input.generationId,
        expectedRowCount: options.expectedRows,
        stagedRowCount: options.expectedRows,
        publishEventCount: options.stagedEvents.length,
        status: "sealed",
        activeViewContentDigest: input.activeViewContentDigest,
        rowEventRecordIdsDigest: ids.digest()
      };
    },
    abort: async () => undefined
  };
}

function inlineArtifact(): DataConnectionSyncArtifact {
  return {
    artifactId: "artifact:parts",
    kind: "snapshot_table",
    name: "Parts",
    entityRef: "entityset:ProdMgmt/Parts",
    fields: ["Object ID", "Number", "Name"].map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill",
      linked: 1
    })),
    rows: [["OR:wt.part.WTPart:1", "PART-1", "Part 1"]],
    rowKeys: ["OR:wt.part.WTPart:1"],
    rowCount: 1,
    truncated: false,
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}

function referenceArtifact(rowCount: number): DataConnectionSyncArtifact {
  const artifact = inlineArtifact();
  delete artifact.rows;
  delete artifact.rowKeys;
  artifact.rowCount = rowCount;
  artifact.rowDataReference = {
    kind: "platform_blob_ndjson_rows",
    version: 1,
    blobRef: `blob:parts:${rowCount}`,
    sha256: "a".repeat(64),
    sizeBytes: rowCount * 80,
    rowCount,
    mediaType: "application/x-ndjson",
    encoding: "utf-8"
  };
  return artifact;
}

function syncRun(overrides: Partial<DataConnectionSyncRunRecord> = {}): DataConnectionSyncRunRecord {
  return {
    runId: "run-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "data-connection-source",
    sourceInstanceId: "source-instance:source-windchill",
    syncId: "sync-parts",
    syncName: "Parts",
    sourceId: "source-windchill",
    sourceName: "Windchill",
    status: "completed",
    mode: "manual",
    transactionType: "snapshot",
    target: "Windchill parts",
    dryRun: false,
    rows: 1,
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    detail: "Completed.",
    blockers: [],
    toolNames: ["windchill.parts"],
    artifacts: [inlineArtifact()],
    ...overrides
  };
}

function testRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test-registry",
    summary: { sources: 1, syncs: 1, agents: 0, webhooks: 0, ready: 2, partial: 0, blocked: 0, planned: 0 },
    sources: [{
      id: "source-windchill",
      name: "Windchill",
      kind: "windchill-wrs",
      status: "ready",
      runtime: "external_http",
      system: "windchill",
      description: "Windchill",
      owner: "engineering",
      authMode: "basic",
      ontologyDataSources: ["ontology/windchill"],
      capabilities: [],
      syncIds: ["sync-parts"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-parts",
      sourceId: "source-windchill",
      name: "Parts",
      mode: "manual",
      status: "ready",
      target: "Windchill parts",
      materializationTarget: { kind: "mirror_dataset", displayName: "Windchill parts" },
      description: "Parts",
      schedule: "manual",
      rows: 1,
      tools: ["windchill.parts"],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] },
    gaps: [],
    nextActions: []
  };
}
