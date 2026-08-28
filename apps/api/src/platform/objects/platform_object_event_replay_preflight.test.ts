import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { ontologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  PLATFORM_OBJECT_EVENT_REPLAY_SOURCE_READ_CONCURRENCY,
  createPlatformObjectEventReplayPreflightService
} from "./platform_object_event_replay_preflight.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformMaterializationWorkerService } from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import { platformDatasetKernelHistoricalWriteContract } from "#shared/platform-dataset-kernel";
import { objectEventReplayRuntimeMaterializationHandler } from "./platform_object_event_replay_materialization.js";
import { registerPipelineEventReplaySource } from "../../pipeline/scheduling/event_replay_source_contract.js";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "./platform_object_index_security_plan.js";

const PROJECT_ID = "project-event-replay";
const RESOURCE_ID = "pipeline-event-source";
const DATA_SOURCE_ID = ontologyProjectDatasetDataSourceId(PROJECT_ID, RESOURCE_ID);

describe("ObjectSet event replay preflight", () => {
  it("keeps a deployed current-state output blocked when replay capability is not declared", async () => {
    const result = await service(false).preflight("saved-set", readOptions(), access());

    assert.equal(result.readOnly, true);
    assert.equal(result.governance.executionExposed, false);
    assert.equal(result.qualification.candidates, 1);
    assert.equal(result.qualification.declared, 0);
    assert.equal(result.qualification.authoritativeEventSourceValidated, false);
    assert.deepEqual(result.sources[0]?.blockers, ["event_replay_capability_not_declared"]);
  });

  it("validates a generic deployed change log with identity, ordering, licence, and watermark coverage", async () => {
    const result = await service(true).preflight("saved-set", readOptions(), access());

    assert.equal(result.qualification.declared, 1);
    assert.equal(result.qualification.validated, 1);
    assert.equal(result.qualification.authoritativeEventSourceValidated, true);
    assert.equal(result.qualification.requestedAtCovered, true);
    assert.equal(result.qualification.executable, false);
    assert.equal(result.sources[0]?.status, "validated");
    assert.deepEqual(result.sources[0]?.blockers, []);
    assert.equal(result.sources[0]?.evidence.onboardingValidated, true);
    assert.equal(result.sources[0]?.evidence.licenceValidated, true);
    assert.equal(result.sources[0]?.evidence.retentionPolicyValidated, true);
    assert.equal(result.sources[0]?.evidence.retentionWindowValidated, true);
    assert.equal(result.sources[0]?.evidence.retentionStartAt, "2026-07-19T00:00:00.000Z");
    assert.match(result.sources[0]?.evidence.sourceContractDigest ?? "", /^[a-f0-9]{64}$/);
    assert.equal(result.sources[0]?.evidence.latestCompletenessWatermarkAt, "2026-07-21T00:00:00.000Z");
    assert.equal(result.replayPlan?.adapter.adapterId, "platform.full-object-state-replay");
    assert.equal(result.replayPlan?.target.kind, "isolated_event_replay_staging");
    assert.equal(result.replayPlan?.target.officialHistoryWriteAllowed, false);
    assert.equal(result.replayPlan?.executable, false);
    assert.match(result.replayPlan?.planDigest ?? "", /^[a-f0-9]{64}$/);
    assert.equal(result.staging?.planDigest, result.replayPlan?.planDigest);
    assert.equal(result.staging?.readOnly, true);
    assert.equal(result.staging?.publishExposed, false);
    assert.equal(result.staging?.officialHistoryWritten, false);
    assert.equal(result.staging?.inputEvents, 1);
    assert.equal(result.staging?.stagedObjects, 1);
    assert.deepEqual(result.staging?.blockers, []);
    assert.equal(result.publicationGate.state, "blocked");
    assert.deepEqual(result.publicationGate.blockers, ["complete_historical_base_snapshot_unavailable"]);
  });

  it("bounds project resource reads while preserving provider order", async () => {
    const providerIds = Array.from(
      { length: PLATFORM_OBJECT_EVENT_REPLAY_SOURCE_READ_CONCURRENCY * 3 },
      (_, index) => `provider-asset-${index}`
    );
    const objects = {
      ...objectService(false),
      providers: async () => ({
        ok: true as const,
        kind: "object_provider_registry" as const,
        generatedAt: "2026-07-21T00:00:00.000Z",
        summary: {
          providers: providerIds.length,
          objectTypes: 1,
          dataSources: 1,
          links: 0,
          modes: { dataset: providerIds.length }
        },
        providers: providerIds.map((id) => ({
          id,
          objectTypeId: "Asset",
          dataSourceId: DATA_SOURCE_ID,
          mode: "dataset" as const,
          primaryKey: "assetId",
          displayField: "name",
          links: []
        }))
      })
    } as PlatformObjectService;
    const baseProjects = projectService(false);
    const getResource = baseProjects.getResource!.bind(baseProjects);
    let active = 0;
    let peak = 0;
    let reads = 0;
    const projects = {
      ...baseProjects,
      getResource: async (
        projectId: string,
        resourceId: string,
        options?: Parameters<NonNullable<PlatformProjectService["getResource"]>>[2]
      ) => {
        active += 1;
        reads += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setImmediate(resolve));
        try {
          return await getResource(projectId, resourceId, options);
        } finally {
          active -= 1;
        }
      }
    } as PlatformProjectService;

    const result = await createPlatformObjectEventReplayPreflightService({ objects, projects })
      .preflight("saved-set", readOptions(), access());

    assert.equal(peak, PLATFORM_OBJECT_EVENT_REPLAY_SOURCE_READ_CONCURRENCY);
    assert.equal(reads, providerIds.length);
    assert.deepEqual(result.sources.map((source) => source.providerId), providerIds);
  });

  it("validates event identity against the Pipeline column mapped as the ontology primary key", async () => {
    const result = await service(true, false, "assetIdProperty").preflight("saved-set", readOptions(), access());

    assert.equal(result.sources[0]?.evidence.identityValidated, true);
    assert.equal(result.sources[0]?.status, "validated");
  });

  it("derives a rollback anchor only from a complete retained historical base", async () => {
    const result = await service(true, true).preflight("saved-set", readOptions(), access());

    assert.equal(result.publicationGate.state, "ready_for_publish_implementation");
    assert.equal(result.publicationGate.completeHistoricalBaseValidated, true);
    assert.equal(result.publicationGate.historicalBase?.snapshotId, "snapshot-historical-base");
    assert.match(result.publicationGate.historicalBase?.rollbackAnchorDigest ?? "", /^[a-f0-9]{64}$/);
    assert.equal(result.publicationGate.officialHistoryWriteAllowed, false);
  });

  it("revalidates the immutable Pipeline artifact and publishes through the composed worker without changing latest", async () => {
    const persistence = createMemoryPlatformPersistence();
    const indexedRecord = {
      objectTypeId: "Asset",
      objectId: "asset-1",
      displayName: "asset-1",
      properties: { assetId: "asset-1" },
      source: { dataSourceId: DATA_SOURCE_ID, providerId: "provider-asset" },
      updatedAt: "2026-07-20T11:00:00.000Z"
    };
    await persistence.writeBatch([{
      kind: "object-index.replace", namespace: "runtime-replay", indexedAt: "2026-07-20T11:00:00.000Z",
      providers: [], objects: [indexedRecord], links: [],
      snapshot: { snapshotId: "snapshot-historical-base", indexedAt: "2026-07-20T11:00:00.000Z", totalObjects: 1, totalLinks: 0, objectTypes: { Asset: 1 } }
    }]);
    await persistence.writeBatch([{
      kind: "object-index.replace", namespace: "runtime-replay", indexedAt: "2026-07-20T13:00:00.000Z",
      providers: [], objects: [indexedRecord], links: [],
      snapshot: { snapshotId: "snapshot-current", indexedAt: "2026-07-20T13:00:00.000Z", totalObjects: 1, totalLinks: 0, objectTypes: { Asset: 1 } }
    }]);
    const objects = objectService(true);
    const projects = projectService(true);
    const prepared = await createPlatformObjectEventReplayPreflightService({ objects, projects })
      .prepare("saved-set", readOptions(), access());
    const plan = prepared.preflight.replayPlan!;
    const base = prepared.preflight.publicationGate.historicalBase!;
    const historicalLedgerContract = platformDatasetKernelHistoricalWriteContract("object_index", {
      projectId: PROJECT_ID, resourceId: "saved-set", objectTypeId: "Asset"
    })!;
    const job: PlatformMaterializationJobRecord = {
      jobId: `runtime-replay-${plan.planDigest}`,
      materializationId: `runtime-replay:${PROJECT_ID}:saved-set`,
      kind: "object_index_historical_replay",
      status: "queued",
      target: {
        kind: "object_set", projectId: PROJECT_ID, objectSetId: "saved-set", objectTypeId: "Asset",
        approvalId: "approval-runtime", planDigest: plan.planDigest, membershipVersion: plan.membershipVersion,
        baseSnapshotId: base.snapshotId, expectedSnapshotId: "snapshot-current", rollbackAnchorDigest: base.rollbackAnchorDigest,
        replayAt: plan.requestedAt, historicalTransactionId: `runtime-transaction:${plan.planDigest}`,
        longitudePropertyId: plan.spatial.longitudePropertyId, latitudePropertyId: plan.spatial.latitudePropertyId,
        historicalLedgerContract
      },
      trigger: "api", requestedAt: "2026-07-21T00:00:00.000Z", queuedAt: "2026-07-21T00:00:00.000Z",
      updatedAt: "2026-07-21T00:00:00.000Z", createdBy: "tester"
    };
    await persistence.materializations?.upsertMaterializationJob("runtime-replay", job);
    const worker = createPlatformMaterializationWorkerService(persistence, {
      object_index_historical_replay: objectEventReplayRuntimeMaterializationHandler({
        objects,
        projects,
        persistence,
        resolveObjectSecurityPrincipal: async (principalId) => ({
          id: principalId,
          groups: ["event-replay-operators"],
          markingIds: ["historical-data"],
          source: "verified_session"
        })
      })
    });
    const result = await worker.runOnce({ namespace: "runtime-replay", workerId: "runtime-worker", now: "2026-07-21T00:00:00.000Z" });
    assert.equal(result.status, "completed", JSON.stringify(result));
    assert.equal(result.job?.status, "succeeded");
    assert.equal((await persistence.objectIndex?.getLatestSnapshot("runtime-replay"))?.snapshotId, "snapshot-current");
    const frame = await persistence.objectIndex?.readObjectFrame("runtime-replay", [{ objectTypeId: "Asset", objectId: "asset-1" }], "2026-07-20T12:30:00.000Z", { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY });
    assert.equal(frame?.snapshot?.snapshotId, job.jobId);

    const disabledRequesterHandler = objectEventReplayRuntimeMaterializationHandler({
      objects,
      projects,
      persistence,
      resolveObjectSecurityPrincipal: async () => null
    });
    await assert.rejects(
      () => disabledRequesterHandler(job, { namespace: "runtime-replay", workerId: "runtime-worker" }),
      /requester is no longer active/
    );
    const mismatchedRequesterHandler = objectEventReplayRuntimeMaterializationHandler({
      objects,
      projects,
      persistence,
      resolveObjectSecurityPrincipal: async () => ({ id: "another-user", source: "verified_session" })
    });
    await assert.rejects(
      () => mismatchedRequesterHandler(job, { namespace: "runtime-replay", workerId: "runtime-worker" }),
      /requester does not match the current principal/
    );
  });
});

function service(declared: boolean, completeHistoricalBase = false, providerPrimaryKey = "assetId") {
  return createPlatformObjectEventReplayPreflightService({
    objects: objectService(completeHistoricalBase, providerPrimaryKey),
    projects: projectService(declared)
  });
}

function objectService(completeHistoricalBase: boolean, providerPrimaryKey = "assetId"): PlatformObjectService {
  return {
    indexRebuildPreflight: async () => ({
      ok: true,
      kind: "object_set_index_rebuild_preflight",
      generatedAt: "2026-07-21T00:00:00.000Z",
      objectSetId: "saved-set",
      objectTypeId: "Asset",
      readOnly: true,
      scope: { projectId: PROJECT_ID, projectionTarget: "project" },
      membership: { version: "membership-v1", total: 1, scanned: 1, scanLimit: 5000, truncated: false },
      trigger: {
        requestedAt: "2026-07-20T12:00:00.000Z",
        coverage: coverage(completeHistoricalBase ? "available" : "unavailable", completeHistoricalBase ? 1 : 0),
        ...(completeHistoricalBase ? { snapshot: { snapshotId: "snapshot-historical-base", indexedAt: "2026-07-20T11:00:00.000Z" } } : {})
      },
      current: { snapshot: { snapshotId: "snapshot-current", indexedAt: "2026-07-20T13:00:00.000Z" }, coverage: coverage("available", 1) },
      historicalRecovery: {
        requestedAtState: "unavailable",
        rebuildBoundary: "current_projection_only",
        currentIndexRebuildCanBackfillRequestedAt: false,
        requiredMechanism: "governed_event_replay",
        authoritativeEventSourceValidated: false,
        executable: false
      },
      authoritativeSource: { matchedObjects: 1, spatiallyEligibleObjects: 1, missingObjects: 0 },
      forecast: { coverageAfterRebuild: coverage("available", 1), recoveredObjects: 0 },
      recommendation: { state: "no_action", action: "none", reason: "current index is complete" },
      governance: { executionExposed: false, materializationKind: "object_index_rebuild", requiresDedicatedProjectProjection: false, requiredGates: [] },
      diagnostics: []
    }),
    getSavedObjectSet: async () => ({
      ok: true,
      kind: "saved_object_set",
      generatedAt: "2026-07-21T00:00:00.000Z",
      objectSet: {
        objectSetId: "saved-set",
        sourceObjectSetId: "source-set",
        name: "Asset set",
        owner: "tester",
        query: { objectTypeId: "Asset" },
        objectTypeId: "Asset",
        objectIds: ["asset-1"],
        total: 1,
        membershipVersion: "membership-v1",
        savedAt: "2026-07-21T00:00:00.000Z",
        createdAt: "2026-07-21T00:00:00.000Z",
        updatedAt: "2026-07-21T00:00:00.000Z",
        lineage: {
          providerIds: ["provider-asset"],
          dataSourceIds: [DATA_SOURCE_ID],
          dataConnectionSourceIds: [], sourceInstanceIds: [], syncIds: [], syncSnapshotIds: [], sourceSystems: [], providerVersions: [], recordCount: 1
        }
      },
      records: []
    }),
    providers: async () => ({
      ok: true,
      kind: "object_provider_registry",
      generatedAt: "2026-07-21T00:00:00.000Z",
      summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } },
      providers: [{
        id: "provider-asset",
        objectTypeId: "Asset",
        dataSourceId: DATA_SOURCE_ID,
        mode: "dataset",
        primaryKey: providerPrimaryKey,
        displayField: "name",
        links: []
      }]
    }),
    historyFrame: async () => ({
      ok: true,
      kind: "object_set_history_frame",
      generatedAt: "2026-07-21T00:00:00.000Z",
      objectSetId: "saved-set",
      objectTypeId: "Asset",
      source: "object_index_snapshots",
      coverage: "available",
      query: { at: "2026-07-20T12:00:00.000Z", objectTypeId: "Asset" },
      membership: { version: "membership-v1", savedAt: "2026-07-20T00:00:00.000Z", total: 1 },
      snapshot: { snapshotId: "snapshot-historical-base", indexedAt: "2026-07-20T11:00:00.000Z" },
      page: { limit: 100, total: 1, nextCursor: null },
      items: [{ objectTypeId: "Asset", objectId: "asset-1", ordinal: 0, state: "present" }],
      diagnostics: []
    })
  } as unknown as PlatformObjectService;
}

function projectService(declared: boolean): PlatformProjectService {
  const replay = declared ? {
    mode: "change_log" as const,
    payloadMode: "full_object_state" as const,
    eventTimeColumnKey: "eventAt",
    completenessWatermarkColumnKey: "watermarkAt",
    objectIdentityColumnKeys: ["assetId"],
    sequenceColumnKey: "sequence",
    operationColumnKey: "operation",
    allowedUse: "operational_replay" as const,
    sourceContract: {
      version: 1 as const,
      licence: {
        policyId: "test-operational-replay",
        grantId: "grant-test",
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2099-01-01T00:00:00.000Z"
      },
      retention: {
        policyId: "test-replay-retention",
        mode: "append_only" as const,
        retentionStartColumnKey: "retentionStartAt",
        minimumRetentionDays: 1
      }
    }
  } : undefined;
  const columns = [
    { key: "assetId", label: "Asset", type: "String" },
    { key: "eventAt", label: "Event", type: "Timestamp" },
    { key: "watermarkAt", label: "Watermark", type: "Timestamp" },
    { key: "retentionStartAt", label: "Retention start", type: "Timestamp" },
    { key: "sequence", label: "Sequence", type: "Long" },
    { key: "operation", label: "Operation", type: "String" }
  ];
  const rows = [["asset-1", "2026-07-20T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "2026-07-19T00:00:00.000Z", "1", "upsert"]];
  const output: PipelineLocalOutputRecord = {
    id: "asset-events", sourceNodeId: "transform", targetName: "asset_events", createdAt: "2026-07-21T00:00:00.000Z",
    ontologyOutput: { objectTypeName: "Asset", objectTypeId: "Asset", primaryKeyColumnKey: "assetId" },
    preview: { kind: "tabular" as const, fileName: "events.csv", sizeBytes: 100, columns, rows, rowCount: 1, datasetName: "asset_events" },
    governance: { dataClass: "governed" as const, ...(replay ? { eventReplay: replay } : {}) }
  };
  if (replay) {
    output.governance!.eventReplayRegistration = registerPipelineEventReplaySource({
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      outputId: output.id,
      outputCreatedAt: output.createdAt
    }, replay, "tester", "2026-07-21T00:00:00.000Z");
  }
  return {
    getResource: async () => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-07-21T00:00:00.000Z",
      resource: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        name: "Generic event pipeline",
        kind: "workspace",
        resourceType: "data-pipeline",
        status: "active",
        icon: "flow-linear",
        tags: [],
        createdAt: "2026-07-21T00:00:00.000Z",
        createdBy: "tester",
        updatedAt: "2026-07-21T00:00:00.000Z",
        updatedBy: "tester",
        metadata: { pipelineWorkspace: {
          version: 1,
          projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: "data-pipeline" },
          layout: {}, localUploads: [], localTransforms: [], localJoins: [],
          localOutputs: [output],
          deployment: {
            status: "succeeded", deployedAt: "2026-07-21T00:00:00.000Z",
            artifacts: [{
              targetId: "asset-events", nodeKind: "localOutput", datasetName: "asset_events", materializedAt: "2026-07-21T00:00:00.000Z",
              rowCount: 1, columns, rows,
              provenance: { provider: "pipeline", sourceIds: ["source"], syncIds: [], security: { markings: [] }, diagnostics: [] }
            }]
          }
        } }
      }
    })
  } as unknown as PlatformProjectService;
}

function access() {
  return { mode: "read" as const, projectId: PROJECT_ID, scope: "project" as const, principal: { id: "tester", groups: ["analysts"] } };
}

function readOptions() {
  return { at: "2026-07-20T12:00:00.000Z", objectTypeId: "Asset", longitudePropertyId: "longitude", latitudePropertyId: "latitude" };
}

function coverage(state: "available" | "unavailable", count: number) {
  return {
    membershipMembers: 1,
    snapshotObjects: count,
    spatiallyEligibleObjects: count,
    absentObjects: 1 - count,
    objectCoverageRatio: count,
    spatialCoverageRatio: count,
    snapshotCoverageRatio: count,
    state
  };
}
