import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getHeapStatistics } from "node:v8";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncArtifact,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import { createPlatformDatasetKernelFixedCollectionDigestAccumulator } from "#shared/platform-dataset-kernel";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import type { DataConnectionMirrorGenerationPersistence } from "../storage/data_connection_mirror_generation_persistence.js";
import { buildDataConnectionSyncSnapshot } from "./lineage.js";
import { writeDataConnectionSyncMirrorProjections } from "./mirror_projection.js";

const requestedRows = Number(process.env.FOUNDRY_MIRROR_SCALE_ROWS ?? 0);
const RUN_SCALE = Number.isSafeInteger(requestedRows) && requestedRows > 0;

describe("Data Connection mirror generation bounded-memory scale", {
  skip: RUN_SCALE ? false : "Set FOUNDRY_MIRROR_SCALE_ROWS to run the bounded-memory scale gate."
}, () => {
  it(`streams ${requestedRows.toLocaleString()} rows without dataset-sized retention`, async () => {
    const rowCount = requestedRows;
    const heapLimitBytes = getHeapStatistics().heap_size_limit;
    assert.ok(
      heapLimitBytes <= 160 * 1024 * 1024,
      `bounded-memory scale gate requires a <=160 MiB V8 heap limit; received ${heapLimitBytes} bytes`
    );
    const artifact = referenceArtifact(rowCount);
    const run = syncRun(rowCount, artifact);
    const registry = testRegistry(rowCount);
    const snapshot = buildDataConnectionSyncSnapshot(registry, run);
    const memory = createMemoryPlatformPersistence();
    const originalWriteBatch = memory.writeBatch.bind(memory);
    let stagedRows = 0;
    let stageCalls = 0;
    let maxStageRows = 0;
    let maxStageBytes = 0;
    const baselineHeap = process.memoryUsage().heapUsed;
    let peakHeap = baselineHeap;
    const sampleHeap = () => { peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed); };
    const eventIds = createPlatformDatasetKernelFixedCollectionDigestAccumulator("dataset-kernel-row-event-record-ids");
    const generations: DataConnectionMirrorGenerationPersistence = {
      begin: async (input) => ({ generationId: input.generationId }),
      stageRows: async (input) => {
        stageCalls += 1;
        stagedRows += input.events.length;
        maxStageRows = Math.max(maxStageRows, input.events.length);
        const encodedBytes = 2 + Math.max(0, input.events.length - 1)
          + input.events.reduce((total, event) => total + Buffer.byteLength(JSON.stringify(event), "utf8"), 0);
        maxStageBytes = Math.max(maxStageBytes, encodedBytes);
        for (const event of input.events) eventIds.add(event.eventId);
        sampleHeap();
        return {
          acceptedRows: input.events.length,
          insertedRows: input.events.length,
          updatedRows: 0,
          unchangedRows: 0,
          publishEvents: []
        };
      },
      stageDeletes: async () => ({ deletedRows: 0, publishEvents: [] }),
      seal: async (input) => ({
        generationId: input.generationId,
        expectedRowCount: rowCount,
        stagedRowCount: stagedRows,
        publishEventCount: stagedRows,
        status: "sealed",
        activeViewContentDigest: input.activeViewContentDigest,
        rowEventRecordIdsDigest: eventIds.digest()
      }),
      abort: async () => undefined
    };
    const persistence = Object.assign(memory, {
      dataConnectionMirrorGenerations: generations,
      writeBatch: async (operations: Parameters<typeof originalWriteBatch>[0]) => {
        await originalWriteBatch(operations.filter((operation) => operation.kind !== "data-connection.mirror-generation.activate"));
      }
    });

    const result = await writeDataConnectionSyncMirrorProjections(registry, [run], [snapshot], {
      persistence,
      organizationId: "scale-org",
      spaceId: "scale-space",
      artifactStore: {
        writeRows: async () => artifact.rowDataReference!,
        readRows: async function* () {
          for (let index = 0; index < rowCount; index += 1) {
            if (index % 1_000 === 0) sampleHeap();
            yield {
              row: [`PART-${index}`, `Part ${index}`],
              rowKey: `PART-${index}`
            };
          }
        }
      }
    });
    sampleHeap();
    const heapGrowthBytes = peakHeap - baselineHeap;
    process.stdout.write(`${JSON.stringify({ rowCount, stageCalls, maxStageRows, maxStageBytes, heapLimitBytes, heapGrowthBytes })}\n`);

    assert.equal(stagedRows, rowCount);
    assert.equal(result.summary.rowsMirrored, rowCount);
    assert.equal(result.rowEvents.length, 0);
    assert.ok(stageCalls >= Math.ceil(rowCount / 1_000));
    assert.ok(maxStageRows <= 1_000);
    assert.ok(maxStageBytes <= 24 * 1024 * 1024);
    assert.ok(heapGrowthBytes < 96 * 1024 * 1024, `heap grew by ${heapGrowthBytes} bytes`);
  });
});

function referenceArtifact(rowCount: number): DataConnectionSyncArtifact {
  return {
    artifactId: "artifact:scale-parts",
    kind: "snapshot_table",
    name: "Parts",
    entityRef: "entityset:scale/Parts",
    fields: ["Number", "Name"].map((name) => ({ name, type: "CHAR", origin: "Scale", linked: 1 })),
    rowDataReference: {
      kind: "platform_blob_ndjson_rows",
      version: 1,
      blobRef: `blob:scale-parts:${rowCount}`,
      sha256: "a".repeat(64),
      sizeBytes: rowCount * 48,
      rowCount,
      mediaType: "application/x-ndjson",
      encoding: "utf-8"
    },
    rowCount,
    truncated: false,
    generatedAt: "2026-08-20T00:00:01.000Z"
  };
}

function syncRun(rowCount: number, artifact: DataConnectionSyncArtifact): DataConnectionSyncRunRecord {
  return {
    runId: "run-scale",
    syncId: "sync-scale-parts",
    syncName: "Scale parts",
    sourceId: "source-scale",
    sourceName: "Scale source",
    status: "completed",
    mode: "manual",
    transactionType: "snapshot",
    target: "Scale parts",
    dryRun: false,
    rows: rowCount,
    startedAt: "2026-08-20T00:00:00.000Z",
    finishedAt: "2026-08-20T00:00:01.000Z",
    detail: "Completed.",
    blockers: [],
    toolNames: ["scale.parts"],
    artifacts: [artifact]
  };
}

function testRegistry(rowCount: number): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-08-20T00:00:00.000Z",
    version: "scale-registry",
    summary: { sources: 1, syncs: 1, agents: 0, webhooks: 0, ready: 2, partial: 0, blocked: 0, planned: 0 },
    sources: [{
      id: "source-scale",
      name: "Scale source",
      kind: "rest-api",
      status: "ready",
      runtime: "external_http",
      system: "scale",
      description: "Scale source",
      owner: "engineering",
      authMode: "none",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-scale-parts"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-scale-parts",
      sourceId: "source-scale",
      name: "Scale parts",
      mode: "manual",
      status: "ready",
      target: "Scale parts",
      materializationTarget: { kind: "mirror_dataset", displayName: "Scale parts" },
      description: "Scale parts",
      schedule: "manual",
      rows: rowCount,
      tools: ["scale.parts"],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "scale",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] },
    gaps: [],
    nextActions: []
  };
}
