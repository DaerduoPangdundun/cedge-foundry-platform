import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromAssetGraphSnapshot,
  platformDatasetKernelWriteProjectionFromAgentRun,
  platformDatasetKernelWriteProjectionFromCodeRepositories,
  platformDatasetKernelWriteProjectionFromDataConnectionMirror,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot,
  platformDatasetKernelWriteProjectionFromLogicEvalRun,
  platformDatasetKernelWriteProjectionFromLogicRun,
  platformDatasetKernelWriteProjectionFromMarketplaceInstallations,
  platformDatasetKernelWriteProjectionFromObjectIndexRebuild,
  platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild,
  platformDatasetKernelWriteProjectionFromWorkflowLineageMutation,
  platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild
} from "../platform_dataset_kernel.js";
import type { MarketplaceInstallation } from "../marketplace.js";
import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "../platform_dataset_kernel.js";
import {
  agentRunRecord,
  logicEvalRunRecord,
  logicRunRecord,
  mirroredRowEvent,
  mirroredRowRecordFromEvent
} from "./_contract_helpers.js";

describe("platform dataset kernel transaction projection providers", () => {
  it("keeps every write projection on a closed lineage downstream loop", () => {
    const mirrorEvent = mirroredRowEvent();
    const projections = [
      platformDatasetKernelWriteProjectionFromDataConnectionMirror(
        [mirrorEvent],
        [mirroredRowRecordFromEvent(mirrorEvent)],
        { generatedAt: "2026-06-22T02:50:00.000Z" }
      ),
      platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
        snapshotId: "object-index-snapshot-1",
        indexedAt: "2026-06-22T02:51:00.000Z",
        totalObjects: 1,
        totalLinks: 0,
        objectTypes: { Part: 1 }
      }, [{
        objectTypeId: "Part",
        objectId: "P-100",
        displayName: "Part P-100",
        properties: { number: "P-100" },
        source: {
          sourceSystem: "Windchill",
          dataSourceId: "windchill",
          recordId: "WTPart:123"
        },
        updatedAt: "2026-06-22T02:51:00.000Z"
      }], {
        generatedAt: "2026-06-22T02:51:01.000Z"
      }),
      platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
        snapshotId: "global-search-snapshot-1",
        generatedAt: "2026-06-22T02:52:00.000Z",
        documentCount: 1
      }, [{
        documentId: "doc-1",
        id: "doc-1",
        kind: "project-resource-file",
        title: "parts.csv",
        context: "Project demo",
        text: "P-100 bracket",
        projectId: "demo",
        resourceId: "parts",
        resourceType: "project-resource-file"
      }], {
        generatedAt: "2026-06-22T02:52:01.000Z"
      }),
      platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
        snapshotId: "asset-graph-snapshot-lineage",
        persistedAt: "2026-06-22T02:53:00.000Z",
        runtimeId: "runtime-one"
      }, {
        nodes: [{
          id: "runtime_capability:core.asset-graph",
          kind: "runtime_capability",
          sourceId: "core.asset-graph",
          label: "Asset Graph",
          source: "runtime.capabilities"
        }],
        edges: []
      }, {
        generatedAt: "2026-06-22T02:53:01.000Z"
      }),
      platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
        generatedAt: "2026-06-22T02:54:00.000Z",
        runtimeId: "runtime-one",
        projectId: "project-a",
        snapshotId: "workflow-lineage-snapshot-lineage",
        relationships: {
          relationships: [{
            id: "relationship-one",
            from: "source-one",
            to: "target-one",
            relationType: "feeds",
            updatedAt: "2026-06-22T02:54:00.000Z",
            updatedBy: "worker"
          }],
          removedEdgeIds: [],
          updatedAt: "2026-06-22T02:54:00.000Z",
          updatedBy: "worker"
        }
      }),
      platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
        generatedAt: "2026-06-22T02:55:00.000Z",
        snapshotId: "ontology-projection-snapshot-lineage",
        operations: [{
          draftId: "ontology-draft-one",
          sourceKind: "foundry_config",
          title: "Support ontology",
          publishedVersion: "ontology-v1",
          publishedAt: "2026-06-22T02:55:00.000Z",
          updatedAt: "2026-06-22T02:55:00.000Z",
          definitions: [{
            definitionType: "object_type",
            definitionId: "SupportRequest",
            resourceType: "ontology-object",
            payload: { id: "SupportRequest" }
          }]
        }]
      }),
      platformDatasetKernelWriteProjectionFromLogicRun(logicRunRecord(), {
        generatedAt: "2026-06-22T02:56:00.000Z"
      }),
      platformDatasetKernelWriteProjectionFromLogicEvalRun(logicEvalRunRecord(), {
        generatedAt: "2026-06-22T02:57:00.000Z"
      }),
      platformDatasetKernelWriteProjectionFromAgentRun(agentRunRecord(), {
        generatedAt: "2026-06-22T03:00:01.000Z"
      }),
      platformDatasetKernelWriteProjectionFromCodeRepositories({
        generatedAt: "2026-06-22T03:01:00.000Z",
        operation: "append",
        repositories: [codeRepository()],
        actor: "operator"
      })
    ];

    for (const projection of projections) {
      assert.ok(projection);
      assert.equal(projection.projectionPlan.status, "ready");
      assert.deepEqual(projection.projectionPlan.blockers, []);
      assertLineageClosesActiveView(projection);
    }
  });

  it("projects Data Connection mirror upserts as append transactions", () => {
    const upsert = mirroredRowEvent();
    const deleted = {
      ...mirroredRowEvent(),
      eventId: "event-delete",
      runId: "run-delete",
      operation: "delete" as const,
      deletedAt: "2026-06-22T01:05:00.000Z",
      committedAt: "2026-06-22T01:05:00.000Z",
      ingestedAt: "2026-06-22T01:05:01.000Z"
    };
    const generatedAt = "2026-06-22T02:50:00.000Z";

    const appendProjection = platformDatasetKernelWriteProjectionFromDataConnectionMirror(
      [upsert],
      [mirroredRowRecordFromEvent(upsert)],
      { generatedAt }
    );
    const deleteProjection = platformDatasetKernelWriteProjectionFromDataConnectionMirror(
      [deleted],
      [],
      { generatedAt }
    );
    const mixedProjection = platformDatasetKernelWriteProjectionFromDataConnectionMirror(
      [upsert, deleted],
      [mirroredRowRecordFromEvent(upsert)],
      { generatedAt }
    );

    assert.equal(appendProjection?.transactions[0]?.operation, "append");
    assert.equal(deleteProjection?.transactions[0]?.operation, "delete");
    assert.equal(mixedProjection?.transactions[0]?.operation, "update");
  });

  it("projects empty Object Index rebuilds as zero-row active views", () => {
    const projection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "object-index-empty-snapshot",
      indexedAt: "2026-06-22T02:51:00.000Z",
      totalObjects: 0,
      totalLinks: 0,
      objectTypes: {}
    }, [], {
      generatedAt: "2026-06-22T02:51:01.000Z"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.equal(projection.transactions[0]?.transactionId, "object-index-empty-snapshot");
    assert.equal(projection.activeView.dataset.datasetId, "object-index");
    assert.equal(projection.activeView.rowCount, 0);
    assert.deepEqual(projection.rowEvents, []);
    assert.equal(projection.schemaGovernance?.fieldFingerprint, "object-index:empty");
  });

  it("keeps Object Index snapshot lineage bounded with one summary event per object type", () => {
    const projection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "object-index-bounded-lineage",
      indexedAt: "2026-06-22T02:51:00.000Z",
      totalObjects: 2,
      totalLinks: 0,
      objectTypes: { Vessel: 2 }
    }, ["IMO-1", "IMO-2"].map((objectId) => ({
      objectTypeId: "Vessel",
      objectId,
      properties: { objectId }
    })), {
      generatedAt: "2026-06-22T02:51:01.000Z"
    });

    assert.deepEqual(projection.lineage.evidence, [
      "object-index-snapshot:object-index-bounded-lineage",
      "object-index-row-count:2",
      "object-index-rows-anchored-by-snapshot:object-index-bounded-lineage"
    ]);
    assert.deepEqual(projection.rowEvents.map((event) => event.lineage?.evidence), [
      ["object-index-object-type:Vessel"]
    ]);
    assert.equal(projection.rowEvents[0]?.payload.objectCount, 2);
  });

  it("keeps Object Index database identities and digests bounded for many types and large rows", () => {
    const objectTypes = Object.fromEntries(Array.from({ length: 89 }, (_, index) => [
      `HongKongOfficialDatasetObjectType${String(index).padStart(3, "0")}`,
      index + 1
    ]));
    const projection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "object-index-large-identities",
      indexedAt: "2026-06-22T02:51:00.000Z",
      totalObjects: 1,
      totalLinks: 0,
      objectTypes
    }, [{
      objectTypeId: "HongKongOfficialDatasetObjectType000",
      objectId: "large-row",
      properties: { raw: "x".repeat(256 * 1024) }
    }], {
      generatedAt: "2026-06-22T02:51:01.000Z"
    });

    const governance = projection.schemaGovernance;
    const rowEvent = projection.rowEvents[0];
    assert.ok(governance?.fieldFingerprint);
    assert.ok(governance.recordId);
    assert.ok(governance.schemaDigest);
    assert.ok(rowEvent);
    assert.match(governance.fieldFingerprint, /^object-index-schema-fields:fnv1a128:[0-9a-f]{32}$/);
    assert.ok(governance.fieldFingerprint.length < 100);
    assert.match(governance.schemaDigest, /^object-index-schema:fnv1a128:[0-9a-f]{32}$/);
    assert.ok(governance.recordId.length < 160);
    assert.match(projection.activeView.contentDigest ?? "", /^object-index-active-view:fnv1a128:[0-9a-f]{32}$/);
    assert.match(rowEvent.contentDigest ?? "", /^object-index-object-type-row:fnv1a128:[0-9a-f]{32}$/);
    assert.equal(rowEvent.schemaGovernance, undefined);
    assert.deepEqual(rowEvent.schemaGovernanceReference, {
      kind: "platform_dataset_kernel_schema_governance_reference",
      tableId: "platform_storage_kernel.primitive.schema_governance",
      recordId: governance.recordId,
      schemaDigest: governance.schemaDigest
    });
    assert.deepEqual(rowEvent.payload, {
      objectTypeId: "HongKongOfficialDatasetObjectType000",
      objectCount: 1,
      snapshotId: "object-index-large-identities"
    });
    assert.ok(JSON.stringify(rowEvent.payload).length < 256);
  });

  it("summarizes Object Index types independently of overlapping upstream record ids", () => {
    const projection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild({
      snapshotId: "object-index-overlapping-upstream-ids",
      indexedAt: "2026-06-22T02:51:00.000Z",
      totalObjects: 2,
      totalLinks: 0,
      objectTypes: { Country: 1, Port: 1 }
    }, [
      {
        objectTypeId: "Country",
        objectId: "PT",
        properties: { countryId: "PT" },
        source: {
          sourceSystem: "foundry-project-files",
          dataSourceId: "country-codes",
          recordId: "PT"
        }
      },
      {
        objectTypeId: "Port",
        objectId: "PT",
        properties: { portId: "PT" },
        source: {
          sourceSystem: "foundry-project-files",
          dataSourceId: "port-codes",
          recordId: "PT"
        }
      }
    ], {
      generatedAt: "2026-06-22T02:51:01.000Z"
    });

    assert.deepEqual(
      projection.rowEvents.map((event) => event.sourcePrimaryKey),
      ["object-type:Country", "object-type:Port"]
    );
    assert.deepEqual(
      projection.rowEvents.map((event) => event.lineage?.upstream.map((source) => source.sourceId)),
      [["object-index"], ["object-index"]]
    );
  });

  it("projects empty Global Search snapshots as zero-row active views", () => {
    const projection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-empty-snapshot",
      generatedAt: "2026-06-22T02:52:00.000Z",
      documentCount: 0
    }, [], {
      generatedAt: "2026-06-22T02:52:01.000Z"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.equal(projection.transactions[0]?.transactionId, "global-search-empty-snapshot");
    assert.equal(projection.activeView.dataset.datasetId, "global-search");
    assert.equal(projection.activeView.rowCount, 0);
    assert.deepEqual(projection.rowEvents, []);
    assert.equal(projection.schemaGovernance?.fieldFingerprint, "global-search:empty");
  });

  it("keeps Global Search snapshots bounded with one summary event per document kind", () => {
    const documents = Array.from({ length: 10_000 }, (_, index) => ({
      documentId: `document-${index}`,
      id: `document-${index}`,
      kind: "project_resource",
      title: `Document ${index}`,
      context: "Storage kernel",
      text: `Document ${index} Storage kernel`,
      resourceType: "dataset"
    }));
    const projection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-large-snapshot",
      generatedAt: "2026-08-09T01:00:00.000Z",
      documentCount: documents.length
    }, documents, {
      generatedAt: "2026-08-09T01:00:01.000Z"
    });

    assert.equal(projection.activeView.rowCount, 10_000);
    assert.equal(projection.rowEvents.length, 1);
    assert.equal(projection.transactions[0]?.metrics?.rowCount, 1);
    assert.deepEqual(projection.rowEvents[0]?.payload, {
      documentKind: "project_resource",
      resourceType: "dataset",
      documentCount: 10_000,
      snapshotId: "global-search-large-snapshot"
    });
    assert.match(projection.rowEvents[0]?.contentDigest ?? "", /^global-search-document-kind-row:fnv1a128:[0-9a-f]{32}$/);
  });

  it("projects Asset Graph snapshots as bounded node-kind and edge-kind summaries", () => {
    const projection = platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
      snapshotId: "asset-graph-snapshot-1",
      persistedAt: "2026-06-22T03:00:00.000Z",
      runtimeId: "runtime-one"
    }, {
      nodes: [{
        id: "runtime_capability:core.asset-graph",
        kind: "runtime_capability",
        sourceId: "core.asset-graph",
        label: "Asset Graph",
        source: "runtime.capabilities"
      }],
      edges: [{
        id: "runtime_capability:core.asset-graph->ontology_object_type:SupportRequest",
        from: "runtime_capability:core.asset-graph",
        to: "ontology_object_type:SupportRequest",
        kind: "surfaces",
        source: "platform.asset-graph"
      }]
    }, {
      generatedAt: "2026-06-22T03:00:01.000Z"
    });

    assert.equal(projection?.projectionPlan.status, "ready");
    assert.equal(projection?.transactions[0]?.transactionId, "asset-graph-snapshot-1");
    assert.equal(projection?.transactions[0]?.operation, "snapshot");
    assert.equal(projection?.activeView.transactionId, "asset-graph-snapshot-1");
    assert.equal(projection?.activeView.rowCount, 2);
    assert.equal(projection?.schemaGovernance?.reviewState, "asset_graph_schema_tracked");
    assert.equal(
      projection?.schemaGovernance?.fieldFingerprint,
      "edge:surfaces:platform.asset-graph|node:runtime_capability:runtime.capabilities"
    );
    assert.equal(
      projection?.transactions[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(
      projection?.rowEvents[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(projection?.activeView.schemaDigest, projection?.schemaGovernance?.schemaDigest);
    assert.deepEqual(projection?.rowEvents.map((event) => event.rowId), [
      "edge-kind:surfaces",
      "node-kind:runtime_capability"
    ]);
    assert.deepEqual(projection?.lineage.downstream.map((ref) => ref.datasetId), [
      "asset-graph:runtime-one"
    ]);
  });

  it("keeps large Asset Graph snapshots out of generic row-event storage", () => {
    const nodes = Array.from({ length: 10_000 }, (_, index) => ({
      id: `node-${index}`,
      kind: "runtime_capability",
      sourceId: `source-${index}`,
      label: `Node ${index}`,
      source: "runtime.capabilities"
    }));
    const projection = platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
      snapshotId: "asset-graph-large-snapshot",
      persistedAt: "2026-08-09T02:00:00.000Z",
      runtimeId: "runtime-one"
    }, { nodes, edges: [] }, {
      generatedAt: "2026-08-09T02:00:01.000Z"
    });

    assert.equal(projection.activeView.rowCount, 10_000);
    assert.equal(projection.rowEvents.length, 1);
    assert.equal(projection.transactions[0]?.metrics?.rowCount, 1);
    assert.deepEqual(projection.rowEvents[0]?.payload, {
      recordType: "node",
      kind: "runtime_capability",
      recordCount: 10_000,
      snapshotId: "asset-graph-large-snapshot"
    });
    assert.match(projection.rowEvents[0]?.contentDigest ?? "", /^asset-graph-kind-row:fnv1a128:[0-9a-f]{32}$/);
  });

  it("projects empty Asset Graph snapshots as zero-row active views", () => {
    const projection = platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
      snapshotId: "asset-graph-empty-snapshot",
      persistedAt: "2026-06-22T03:05:00.000Z",
      runtimeId: "runtime-one"
    }, {
      nodes: [],
      edges: []
    }, {
      generatedAt: "2026-06-22T03:05:01.000Z"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.equal(projection.transactions[0]?.transactionId, "asset-graph-empty-snapshot");
    assert.equal(projection.activeView.dataset.datasetId, "asset-graph:runtime-one");
    assert.equal(projection.activeView.rowCount, 0);
    assert.deepEqual(projection.rowEvents, []);
    assert.equal(projection.schemaGovernance?.fieldFingerprint, "empty");
  });

  it("projects Workflow Lineage rebuilds as governed relationship row events", () => {
    const projection = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt: "2026-06-22T03:10:00.000Z",
      runtimeId: "runtime-one",
      storageRuntimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-one",
      projectId: "project-a",
      snapshotId: "workflow-lineage-snapshot-1",
      relationships: {
        relationships: [{
          id: "relationship-one",
          from: "source-one",
          to: "target-one",
          relationType: "feeds",
          updatedAt: "2026-06-22T03:09:00.000Z",
          updatedBy: "worker"
        }],
        removedEdgeIds: ["generated-edge-one"],
        updatedAt: "2026-06-22T03:09:00.000Z",
        updatedBy: "worker"
      }
    });

    assert.equal(projection?.projectionPlan.status, "ready");
    assert.equal(projection?.transactions[0]?.transactionId, "workflow-lineage-snapshot-1");
    assert.equal(projection?.activeView.dataset.datasetId, "workflow-lineage:project-a:runtime-one");
    assert.equal(projection?.activeView.rowCount, 2);
    assert.equal(projection?.schemaGovernance?.schemaVersion, "workflow-lineage.relationships.v1");
    assert.equal(projection?.schemaGovernance?.reviewState, "workflow_lineage_schema_tracked");
    assert.equal(
      projection?.schemaGovernance?.fieldFingerprint,
      "relationship:branchState,from,id,label,relationType,to,updatedAt,updatedBy|removed-edge:edgeId"
    );
    assert.equal(
      projection?.transactions[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(
      projection?.rowEvents[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(projection?.activeView.schemaDigest, projection?.schemaGovernance?.schemaDigest);
    assert.deepEqual(projection?.rowEvents.map((event) => [event.operation, event.rowId]), [
      ["upsert", "relationship-one"],
      ["delete", "generated-edge-one"]
    ]);
    assert.deepEqual(projection?.rowEvents.map((event) => event.source.runId), [
      "org:platform::space:platform-default::project:project-a::runtime:runtime-one",
      "org:platform::space:platform-default::project:project-a::runtime:runtime-one"
    ]);
    assert.deepEqual(projection?.lineage.upstream.map((source) => source.runId), [
      "org:platform::space:platform-default::project:project-a::runtime:runtime-one"
    ]);
  });

  it("projects empty Workflow Lineage rebuilds as zero-row active views", () => {
    const projection = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt: "2026-06-22T03:20:00.000Z",
      runtimeId: "runtime-one",
      projectId: "project-a",
      snapshotId: "workflow-lineage-empty-snapshot",
      relationships: {
        relationships: [],
        removedEdgeIds: [],
        updatedAt: "2026-06-22T03:19:00.000Z"
      }
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.equal(projection.transactions[0]?.transactionId, "workflow-lineage-empty-snapshot");
    assert.equal(projection.activeView.dataset.datasetId, "workflow-lineage:project-a:runtime-one");
    assert.equal(projection.activeView.rowCount, 0);
    assert.deepEqual(projection.rowEvents, []);
    assert.equal(projection.schemaGovernance?.fieldFingerprint, "relationships:empty");
  });

  it("projects one Workflow Lineage mutation without copying the whole graph into row events or evidence", () => {
    const relationships = Array.from({ length: 10_000 }, (_, index) => ({
      id: `relationship-${index}`,
      from: `source-${index}`,
      to: `target-${index}`,
      relationType: "feeds",
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "tester"
    }));
    const aggregate = {
      relationships,
      removedEdgeIds: Array.from({ length: 10_000 }, (_, index) => `removed-${index}`),
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "tester"
    };
    const projection = platformDatasetKernelWriteProjectionFromWorkflowLineageMutation({
      generatedAt: "2026-08-09T00:00:00.000Z",
      runtimeId: "runtime-one",
      transactionId: "workflow-lineage-mutation-1",
      relationships: aggregate,
      changes: [{ kind: "upsert", relationship: relationships[5000]! }]
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.rowEvents.length, 1);
    assert.equal(projection.projectionPlan.commitContract.requiredPrimitives.filter((primitive) => (
      primitive.primitive === "row_event"
    )).length, 1);
    assert.equal(projection.activeView.rowCount, 20_000);
    assert.match(projection.activeView.contentDigest ?? "", /^workflow-lineage:fnv1a128:[0-9a-f]{32}$/);
    assert.equal(projection.lineage.evidence.length, 2);
  });

  it("keeps Workflow Lineage fixed digests independent of input order", () => {
    const first = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt: "2026-08-09T00:00:00.000Z",
      runtimeId: "runtime-one",
      snapshotId: "snapshot-one",
      relationships: {
        relationships: [
          { id: "a", from: "one", to: "two", relationType: "feeds", updatedAt: "2026-08-09T00:00:00.000Z" },
          { id: "b", from: "two", to: "three", relationType: "feeds", updatedAt: "2026-08-09T00:00:00.000Z" }
        ],
        removedEdgeIds: ["c", "d"],
        updatedAt: "2026-08-09T00:00:00.000Z"
      }
    });
    const reversed = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt: "2026-08-09T00:00:00.000Z",
      runtimeId: "runtime-one",
      snapshotId: "snapshot-two",
      relationships: {
        relationships: [
          { id: "b", from: "two", to: "three", relationType: "feeds", updatedAt: "2026-08-09T00:00:00.000Z" },
          { id: "a", from: "one", to: "two", relationType: "feeds", updatedAt: "2026-08-09T00:00:00.000Z" }
        ],
        removedEdgeIds: ["d", "c"],
        updatedAt: "2026-08-09T00:00:00.000Z"
      }
    });

    assert.equal(first.activeView.contentDigest, reversed.activeView.contentDigest);
  });

  it("projects Ontology rebuilds as governed definition row events", () => {
    const projection = platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
      generatedAt: "2026-06-22T03:20:00.000Z",
      snapshotId: "ontology-projection-snapshot-1",
      operations: [{
        draftId: "ontology-draft-one",
        sourceKind: "foundry_config",
        title: "Support ontology",
        publishedVersion: "ontology-v1",
        publishedAt: "2026-06-22T03:19:00.000Z",
        updatedAt: "2026-06-22T03:19:00.000Z",
        definitions: [{
          definitionType: "object_type",
          definitionId: "SupportRequest",
          resourceType: "ontology-object",
          payload: { id: "SupportRequest" }
        }, {
          definitionType: "link_type",
          definitionId: "SupportRequest.assignedTo",
          resourceType: "ontology-link",
          payload: { id: "SupportRequest.assignedTo", operation: "delete" }
        }]
      }]
    });

    assert.equal(projection?.projectionPlan.status, "ready");
    assert.equal(projection?.transactions[0]?.transactionId, "ontology-projection-snapshot-1");
    assert.equal(projection?.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(projection?.activeView.rowCount, 1);
    assert.equal(projection?.schemaGovernance?.schemaVersion, "ontology-projection.v1");
    assert.equal(projection?.schemaGovernance?.reviewState, "ontology_projection_schema_tracked");
    assert.equal(
      projection?.schemaGovernance?.fieldFingerprint,
      "link_type:ontology-link|object_type:ontology-object"
    );
    assert.equal(
      projection?.transactions[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(
      projection?.rowEvents[0]?.schemaGovernance?.schemaDigest,
      projection?.schemaGovernance?.schemaDigest
    );
    assert.equal(projection?.activeView.schemaDigest, projection?.schemaGovernance?.schemaDigest);
    assert.deepEqual(projection?.rowEvents.map((event) => [event.operation, event.rowId]), [
      ["upsert", "global:resource:any:object_type:SupportRequest"],
      ["delete", "global:resource:any:link_type:SupportRequest.assignedTo"]
    ]);
    assert.equal(projection?.projectionPlan.commitContract.requiredPrimitives.filter((primitive) => (
      primitive.primitive === "row_event"
    )).length, 1);
    assert.match(
      projection?.projectionPlan.commitContract.rowEventRecordIdsDigest ?? "",
      /^dataset-kernel-row-event-record-ids:fnv1a128:[0-9a-f]{32}$/
    );
  });

  it("projects empty Ontology rebuilds as zero-row active views", () => {
    const projection = platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
      generatedAt: "2026-06-22T03:20:00.000Z",
      snapshotId: "ontology-projection-empty-snapshot",
      operations: []
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.decision, "commit");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 0);
    assert.deepEqual(projection.projectionPlan.commitContract.requiredPrimitives.map((primitive) => primitive.primitive), [
      "dataset_transaction",
      "active_view",
      "schema_governance",
      "lineage_contract"
    ]);
    assert.equal(projection.transactions[0]?.transactionId, "ontology-projection-empty-snapshot");
    assert.equal(projection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(projection.activeView.rowCount, 0);
    assert.equal(projection.activeView.contentDigest, "ontology-projection:empty");
    assert.deepEqual(projection.rowEvents, []);
    assert.equal(projection.schemaGovernance?.fieldFingerprint, "ontology-projection:empty");
  });

  it("projects Marketplace installation row events against the current active view", () => {
    const currentInstallation = marketplaceInstallation("marketplace-installation-current", "quality-pack");
    const previousInstallation = marketplaceInstallation("marketplace-installation-previous", "connector-pack");
    const projection = platformDatasetKernelWriteProjectionFromMarketplaceInstallations({
      generatedAt: "2026-06-22T03:30:00.000Z",
      snapshotId: "marketplace-installations-snapshot",
      installations: [currentInstallation],
      activeViewInstallations: [currentInstallation, previousInstallation],
      actor: "operator"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 1);
    assert.equal(projection.transactions[0]?.transactionId, "marketplace-installations-snapshot");
    assert.equal(projection.transactions[0]?.operation, "append");
    assert.equal(projection.transactions[0]?.metrics?.rowCount, 1);
    assert.equal(projection.activeView.dataset.datasetId, "marketplace-installations");
    assert.equal(projection.activeView.dataset.projectId, "project-a");
    assert.match(projection.activeView.recordId ?? "", /project:project-a/);
    assert.equal(projection.activeView.rowCount, 2);
    assert.deepEqual(projection.rowEvents.map((event) => event.rowId), [
      "marketplace-installation-current"
    ]);
    assert.equal(projection.schemaGovernance?.reviewState, "marketplace_installation_schema_tracked");
    assert.equal(projection.activeView.schemaDigest, projection.schemaGovernance?.schemaDigest);
  });

  it("projects Code repository lifecycle writes as governed active views", () => {
    const activeRepository = codeRepository();
    const archivedRepository = {
      ...activeRepository,
      status: "archived" as const,
      archivedAt: "2026-06-22T03:45:00.000Z",
      updatedAt: "2026-06-22T03:45:00.000Z"
    };
    const projection = platformDatasetKernelWriteProjectionFromCodeRepositories({
      generatedAt: "2026-06-22T03:45:01.000Z",
      transactionId: "code-repository-delete:orders-pipeline",
      operation: "delete",
      repositories: [archivedRepository],
      activeViewRepositories: [archivedRepository],
      actor: "operator"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, 1);
    assert.equal(projection.transactions[0]?.transactionId, "code-repository-delete:orders-pipeline");
    assert.equal(projection.transactions[0]?.operation, "delete");
    assert.equal(projection.activeView.dataset.datasetId, "code-repositories");
    assert.equal(projection.activeView.dataset.projectId, "project-a");
    assert.equal(projection.activeView.rowCount, 0);
    assert.equal(projection.rowEvents[0]?.operation, "delete");
    assert.equal(projection.rowEvents[0]?.rowId, "orders-pipeline");
    assert.equal(projection.rowEvents[0]?.schemaGovernance?.schemaDigest, projection.schemaGovernance?.schemaDigest);
    assert.equal(projection.activeView.schemaDigest, projection.schemaGovernance?.schemaDigest);
    assert.equal(projection.schemaGovernance?.reviewState, "code_repository_schema_tracked");
    assert.equal(projection.lineage.evidence.length, 1);
    assert.match(projection.lineage.evidence[0] ?? "", /^code-repositories:fnv1a128:[0-9a-f]{32}$/);
  });

  it("projects Logic execution history as append transactions and row events", () => {
    const runProjection = platformDatasetKernelWriteProjectionFromLogicRun(logicRunRecord(), {
      generatedAt: "2026-06-22T04:00:02.000Z"
    });
    const evalProjection = platformDatasetKernelWriteProjectionFromLogicEvalRun(logicEvalRunRecord(), {
      generatedAt: "2026-06-22T04:10:02.000Z"
    });

    assert.equal(runProjection.projectionPlan.status, "ready");
    assert.equal(runProjection.transactions[0]?.transactionId, "logic-run:run-1");
    assert.equal(runProjection.transactions[0]?.operation, "append");
    assert.equal(runProjection.activeView.dataset.datasetId, "logic-run-history:project-a:resource-a");
    assert.equal(runProjection.activeView.transactionId, "logic-run:run-1");
    assert.equal(runProjection.rowEvents[0]?.rowId, "function-run:run-1");
    assert.equal(runProjection.rowEvents[0]?.payload.recordType, "function-run");
    assert.equal(runProjection.schemaGovernance?.reviewState, "execution_history_schema_tracked");
    assert.equal(
      runProjection.schemaGovernance?.fieldFingerprint,
      "recordType,runId,functionId,status,mode,startedAt,completedAt,blockCount,traceCount,problemCount,proposalRequired"
    );
    assert.equal(
      runProjection.transactions[0]?.schemaGovernance?.schemaDigest,
      runProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(
      runProjection.rowEvents[0]?.schemaGovernance?.schemaDigest,
      runProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(runProjection.activeView.schemaDigest, runProjection.schemaGovernance?.schemaDigest);
    assert.equal(runProjection.lineage.evidence.length, 1);
    assert.match(runProjection.lineage.evidence[0] ?? "", /^lr:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);

    assert.equal(evalProjection.projectionPlan.status, "ready");
    assert.equal(evalProjection.transactions[0]?.transactionId, "logic-eval-run:eval-run-1");
    assert.equal(evalProjection.activeView.transactionId, "logic-eval-run:eval-run-1");
    assert.equal(evalProjection.rowEvents[0]?.rowId, "eval-run:eval-run-1");
    assert.equal(evalProjection.rowEvents[0]?.payload.recordType, "eval-run");
    assert.equal(evalProjection.schemaGovernance?.schemaVersion, "logic-run-history.eval-run.v1");
    assert.equal(
      evalProjection.transactions[0]?.schemaGovernance?.schemaDigest,
      evalProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(
      evalProjection.rowEvents[0]?.schemaGovernance?.schemaDigest,
      evalProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(evalProjection.activeView.schemaDigest, evalProjection.schemaGovernance?.schemaDigest);
    assert.equal(evalProjection.lineage.upstream[0]?.sourceSystem, "logic.eval.run");
  });

  it("projects Agent run history as append transactions and row events", () => {
    const projection = platformDatasetKernelWriteProjectionFromAgentRun(agentRunRecord(), {
      generatedAt: "2026-06-22T04:20:02.000Z"
    });

    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.transactions[0]?.transactionId, "agent-run:agent-run-1");
    assert.equal(projection.transactions[0]?.operation, "append");
    assert.equal(projection.activeView.dataset.datasetId, "agent-run-history:agent-one:project-a:agent-resource");
    assert.equal(projection.activeView.transactionId, "agent-run:agent-run-1");
    assert.equal(projection.rowEvents[0]?.rowId, "agent-run:agent-run-1");
    assert.equal(projection.rowEvents[0]?.payload.recordType, "agent-run");
    assert.equal(projection.rowEvents[0]?.payload.toolCallCount, 1);
    assert.equal(projection.schemaGovernance?.schemaVersion, "agent-run-history.agent-run.v1");
    assert.equal(projection.schemaGovernance?.reviewState, "execution_history_schema_tracked");
    assert.equal(
      projection.transactions[0]?.schemaGovernance?.schemaDigest,
      projection.schemaGovernance?.schemaDigest
    );
    assert.equal(
      projection.rowEvents[0]?.schemaGovernance?.schemaDigest,
      projection.schemaGovernance?.schemaDigest
    );
    assert.equal(projection.activeView.schemaDigest, projection.schemaGovernance?.schemaDigest);
    assert.equal(projection.lineage.evidence.length, 1);
    assert.match(projection.lineage.evidence[0] ?? "", /^agent-runs:fnv1a128:[0-9a-f]{32}$/);
  });
});

function assertLineageClosesActiveView(projection: PlatformDatasetKernelTransactionProjectionReadModel): void {
  assert.equal(
    projection.lineage.downstream.some((downstream) => sameDatasetRef(downstream, projection.activeView.dataset)),
    true,
    `${projection.projectionPlan.provider} lineage must include its active-view dataset downstream`
  );
}

function sameDatasetRef(
  left: PlatformDatasetKernelDatasetRef,
  right: PlatformDatasetKernelDatasetRef
): boolean {
  return left.datasetId === right.datasetId
    && left.projectId === right.projectId
    && left.resourceId === right.resourceId
    && left.resourceType === right.resourceType
    && left.objectTypeId === right.objectTypeId;
}

function marketplaceInstallation(installationId: string, productId: string): MarketplaceInstallation {
  return {
    installationId,
    productId,
    productName: productId,
    version: "1.0.0",
    projectId: "project-a",
    projectName: "Project A",
    status: "installed",
    installedAt: "2026-06-22T03:30:00.000Z",
    installedBy: "operator",
    inputValues: {},
    generatedDraftIds: [`draft-${installationId}`],
    activation: {
      mode: "immediate",
      status: "active",
      activeDraftIds: [`draft-${installationId}`],
      pendingDraftIds: [],
      failedDraftIds: [],
      drafts: [],
      runtime: {
        status: "not_required",
        capabilityIds: [],
        reason: "fixture"
      }
    }
  };
}

function codeRepository() {
  return {
    repoId: "orders-pipeline",
    name: "Orders Pipeline",
    branch: "master",
    root: "postgres://demo/code/repos/orders-pipeline",
    managed: true,
    provider: "postgres" as const,
    kind: "pipeline" as const,
    templateId: "pipeline-python-sql",
    status: "active" as const,
    languages: ["python", "sql"],
    updatedAt: "2026-06-22T03:40:00.000Z",
    capabilities: ["persistent file tree"],
    projectId: "project-a",
    resourceId: "code-resource-orders",
    resourceType: "code-repository",
    projectBinding: {
      projectId: "project-a",
      resourceId: "code-resource-orders",
      resourceType: "code-repository"
    }
  };
}
