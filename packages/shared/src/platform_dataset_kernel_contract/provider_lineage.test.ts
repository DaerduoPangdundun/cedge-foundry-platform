import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL,
  PLATFORM_DATASET_KERNEL_CONTRACT,
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY,
  PLATFORM_MIRROR_KERNEL,
  PLATFORM_MIRROR_KERNEL_CONTRACT,
  PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY,
  PLATFORM_MIRROR_KERNEL_VERSION,
  PLATFORM_STORAGE_KERNEL,
  PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX,
  PLATFORM_STORAGE_KERNEL_CATALOG_ID,
  PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
  PLATFORM_STORAGE_KERNEL_CONTRACT,
  PLATFORM_STORAGE_KERNEL_MEMBERS,
  PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_INDEX,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_INDEX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_VERSION,
  agentRunRecord,
  assertCapabilityIndexMatchesAdapters,
  logicEvalRunRecord,
  logicRunRecord,
  mirroredRowEvent,
  mirroredRowRecordFromEvent,
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewFromDataConnectionRows,
  platformDatasetKernelActiveViewFromProjectResourceFiles,
  platformDatasetKernelActiveViewMetadataFromProvider,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelCapabilityIndex,
  platformDatasetKernelCatalog,
  platformDatasetKernelGovernedDatasetView,
  platformDatasetKernelGovernedDatasetViewFromDataConnection,
  platformDatasetKernelLineageFromDataConnectionRows,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageFromMetadata,
  platformDatasetKernelLineageFromObjectProvider,
  platformDatasetKernelLineageFromOntologyProjection,
  platformDatasetKernelLineageFromProjectResourceFiles,
  platformDatasetKernelLineageFromRowEvents,
  platformDatasetKernelLineageMetadataFromProvider,
  platformDatasetKernelLineageReadModelFromKernelMetadata,
  platformDatasetKernelLineageReadModelFromProvider,
  platformDatasetKernelMetadata,
  platformDatasetKernelMetadataFromDataConnectionRow,
  platformDatasetKernelMetadataFromObjectProvider,
  platformDatasetKernelMetadataFromOntologyProjection,
  platformDatasetKernelMirrorReadModelFromProvider,
  platformDatasetKernelPrimitiveRecordId,
  platformDatasetKernelPrimitiveTableId,
  platformDatasetKernelProviderAdapter,
  platformDatasetKernelProviderAdaptersForCapability,
  platformDatasetKernelProviderCapabilities,
  platformDatasetKernelProviderRegistryCoverage,
  platformDatasetKernelProvidersForCapability,
  platformDatasetKernelReadModel,
  platformDatasetKernelReadModelFromActionWriteProposals,
  platformDatasetKernelReadModelFromAgentRuns,
  platformDatasetKernelReadModelFromAssetGraphNodes,
  platformDatasetKernelReadModelFromDataConnectionGovernedDataset,
  platformDatasetKernelReadModelFromDataConnectionMirrorGovernance,
  platformDatasetKernelReadModelFromDataConnectionRowEvents,
  platformDatasetKernelReadModelFromDataConnectionRows,
  platformDatasetKernelReadModelFromCodeRepositories,
  platformDatasetKernelReadModelFromGlobalSearchResults,
  platformDatasetKernelReadModelFromLogicEvalRuns,
  platformDatasetKernelReadModelFromLogicRunAndEvalHistory,
  platformDatasetKernelReadModelFromLogicRuns,
  platformDatasetKernelReadModelFromObjectIndexRecords,
  platformDatasetKernelReadModelFromObjectProviders,
  platformDatasetKernelReadModelFromOntologyProjectionResources,
  platformDatasetKernelReadModelFromProjectResourceFileBranches,
  platformDatasetKernelReadModelFromProjectResourceFileTransactions,
  platformDatasetKernelReadModelFromProjectResourceFiles,
  platformDatasetKernelReadModelFromProvider,
  platformDatasetKernelReadModelFromWorkflowLineageGraph,
  platformDatasetKernelReadModelFromWorkflowLineageRelationships,
  platformDatasetKernelRowEventFromDataConnectionMirror,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernanceFromDataConnectionMirror,
  platformDatasetKernelTransactionFromProjectResourceFile,
  platformDatasetKernelTransactionFromProjectResourceFileCompaction,
  platformDatasetKernelTransactionFromProvider,
  platformDatasetKernelWriteProjectionFromActionWriteProposal,
  platformKernelCatalogCapabilitySummaries,
  platformMirrorKernelCapabilityIndex,
  platformMirrorKernelCatalog,
  platformMirrorKernelGovernanceFromDataConnection,
  platformMirrorKernelGovernanceSnapshotFromProvider,
  platformMirrorKernelPrimitiveRecordId,
  platformMirrorKernelPrimitiveTableId,
  platformMirrorKernelProviderAdapter,
  platformMirrorKernelProviderAdaptersForCapability,
  platformMirrorKernelProviderCapabilities,
  platformMirrorKernelProviderRegistryCoverage,
  platformMirrorKernelProvidersForCapability,
  platformStorageKernelCapabilityIndex,
  platformStorageKernelCatalog,
  platformStorageKernelCatalogReadModel,
  platformStorageKernelDatabaseConstraint,
  platformStorageKernelDatabaseConstraintIntegrityAudit,
  platformStorageKernelDatabaseConstraintIntegrityAuditFromTables,
  platformStorageKernelDatabaseConstraints,
  platformStorageKernelDatabaseDownstreamDependencyTableIds,
  platformStorageKernelDatabaseGovernanceAudit,
  platformStorageKernelDatabaseGovernanceBaseline,
  platformStorageKernelDatabaseGovernanceBaselineDriftAudit,
  platformStorageKernelDatabaseGovernancePromotionGate,
  platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate,
  platformStorageKernelDatabaseGovernancePromotionLedgerEntry,
  platformStorageKernelDatabaseGovernancePromotionManifest,
  platformStorageKernelDatabaseIncomingRelationEdges,
  platformStorageKernelDatabaseIndex,
  platformStorageKernelDatabaseIndexes,
  platformStorageKernelDatabaseOutgoingRelationEdges,
  platformStorageKernelDatabasePrimaryKey,
  platformStorageKernelDatabaseReadModel,
  platformStorageKernelDatabaseReferencedByConstraints,
  platformStorageKernelDatabaseRelationEdge,
  platformStorageKernelDatabaseRelationEdges,
  platformStorageKernelDatabaseRelationGraphBaseline,
  platformStorageKernelDatabaseRelationGraphCycleTableIds,
  platformStorageKernelDatabaseRelationGraphDependencyLineageIndex,
  platformStorageKernelDatabaseRelationGraphDependencyOrder,
  platformStorageKernelDatabaseRelationGraphDriftAudit,
  platformStorageKernelDatabaseSchema,
  platformStorageKernelDatabaseSchemaBaseline,
  platformStorageKernelDatabaseSchemaDriftAudit,
  platformStorageKernelDatabaseSchemas,
  platformStorageKernelDatabaseTable,
  platformStorageKernelDatabaseTableColumn,
  platformStorageKernelDatabaseTableColumns,
  platformStorageKernelDatabaseTableConstraints,
  platformStorageKernelDatabaseTableDependencyCycleTableIds,
  platformStorageKernelDatabaseTableDependencyOrder,
  platformStorageKernelDatabaseTableIndexes,
  platformStorageKernelDatabaseTableSchema,
  platformStorageKernelDatabaseTableSchemaEntry,
  platformStorageKernelDatabaseTables,
  platformStorageKernelDatabaseUpstreamDependencyTableIds,
  platformStorageKernelMemberForProvider,
  platformStorageKernelMemberIndex,
  platformStorageKernelMemberOwnership,
  platformStorageKernelMembersForCapability,
  platformStorageKernelPrimitiveIndex,
  platformStorageKernelPrimitiveOwnership,
  platformStorageKernelPrimitiveProjectionAudit,
  platformStorageKernelPrimitiveProjectionRecord,
  platformStorageKernelProviderIndex,
  platformStorageKernelProviderOwnership,
  platformStorageKernelProviderPrimitiveRelationId,
  platformStorageKernelProviderPrimitiveRelationIndex,
  platformStorageKernelProviderPrimitiveRelationIntegrity,
  platformStorageKernelProviderPrimitiveRelations,
  platformStorageKernelProvidersForCapability,
  platformStorageKernelTransactionDigest,
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionFromRollbackManifest,
  platformStorageKernelTransactionFromRowEvent,
  platformStorageKernelTransactionHeadViewFromEntries,
  platformStorageKernelTransactionLedgerChainAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointFromEntries,
  platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords,
  platformStorageKernelTransactionRefDriftAudit,
  platformStorageKernelTransactionRefFromView,
  platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests,
  platformStorageKernelTransactionRefUpdateManifest,
  platformStorageKernelTransactionRollbackManifestFromView,
  platformStorageKernelTransactionViewFromEntries,
  platformStorageKernelTransactionsFromDatasetKernelReadModel,
  sourceMirrorGovernance,
  storageKernelDatabaseColumnIndex,
  storageKernelDatabaseConstraintIds,
  storageKernelDatabaseConstraintIndex,
  storageKernelDatabaseIndexCatalog,
  storageKernelDatabaseIndexIds,
  storageKernelDatabaseReferencedByConstraintIndex,
  storageKernelDatabaseRelationEdgeTableIndex,
  storageKernelDatabaseRelationEdges,
  storageKernelDatabaseRelationGraphDigest,
  storageKernelDatabaseTableDependencyCycleTableIds,
  storageKernelDatabaseTableDependencyIndexDigest,
  storageKernelDatabaseTableDependencyLineageIndex,
  storageKernelDatabaseTableDependencyOrder,
  storageKernelDatabaseTableSchemaEntry
} from "./_contract_helpers.js";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorGovernanceResponse,
  LogicEvalRunRecord,
  LogicFunctionRunRecord,
  PlatformAgentRunRecord,
  PlatformDatasetKernel,
  PlatformDatasetKernelMetadata,
  PlatformObjectProviderMetadata,
  PlatformStorageKernelDatabaseRelationEdge
} from "./_contract_helpers.js";
describe("platform dataset kernel provider lineage adapters", () => {
  it("adapts object provider lineage into dataset kernel lineage", () => {
    const provider: PlatformObjectProviderMetadata = {
      id: "provider-support-request",
      objectTypeId: "SupportRequest",
      dataSourceId: "dataset:support-requests",
      mode: "dataset",
      primaryKey: "sourcePrimaryKey",
      displayField: "displayName",
      links: [],
      lineage: {
        dataConnectionSourceId: "source-postgres-demo",
        sourceInstanceId: "source-postgres-demo:instance",
        syncIds: ["sync-support-requests"],
        latestSyncSnapshotId: "event-upsert",
        providerVersion: "data-connection-mirror-v1",
        pluginId: "data-connection-mirror"
      }
    };
    const lineage = platformDatasetKernelLineageFromObjectProvider(provider);
    const metadata = platformDatasetKernelMetadataFromObjectProvider(provider);

    assert.ok(lineage);
    assert.deepEqual(lineage.downstream.map((ref) => ref.datasetId), ["dataset:support-requests"]);
    assert.deepEqual(lineage.downstream.map((ref) => ref.objectTypeId), ["SupportRequest"]);
    assert.deepEqual(lineage.upstream.map((ref) => ref.sourceId), [
      "source-postgres-demo",
      "sync-support-requests"
    ]);
    assert.deepEqual(lineage.evidence, [
      "object-provider:provider-support-request",
      "data-connection-source:source-postgres-demo",
      "data-connection-source-instance:source-postgres-demo:instance",
      "data-connection-sync:sync-support-requests",
      "data-connection-sync-snapshot:event-upsert",
      "object-provider-version:data-connection-mirror-v1",
      "plugin:data-connection-mirror"
    ]);
    assert.equal(metadata?.adapters?.[0]?.provider, "object_index");
    assert.equal(metadata?.lineage.downstream[0]?.objectTypeId, "SupportRequest");

    const readModel = platformDatasetKernelReadModelFromObjectProviders([provider], {
      generatedAt: "2026-06-22T02:00:00.000Z"
    });
    assert.equal(readModel?.adapters?.[0]?.provider, "object_index");
    assert.ok(readModel?.adapters?.[0]?.capabilities.includes("read_model"));
    assert.deepEqual(readModel?.lineage.downstream.map((ref) => ref.objectTypeId), ["SupportRequest"]);
  });

  it("adapts ontology projection resources into dataset kernel lineage", () => {
    const lineage = platformDatasetKernelLineageFromOntologyProjection({
      datasetId: "data-connection:mirror",
      objectTypeId: "DataConnectionMirroredRow",
      sourceId: "DataConnectionMirroredRow",
      sourceSystem: "data_connection_mirror",
      evidence: ["ontology-object-type:DataConnectionMirroredRow"]
    });
    const metadata = platformDatasetKernelMetadataFromOntologyProjection({
      datasetId: "data-connection:mirror",
      objectTypeId: "DataConnectionMirroredRow",
      sourceId: "DataConnectionMirroredRow",
      sourceSystem: "data_connection_mirror",
      evidence: ["ontology-object-type:DataConnectionMirroredRow"]
    });

    assert.deepEqual(lineage.upstream.map((ref) => ref.provider), ["ontology_projection"]);
    assert.deepEqual(lineage.upstream.map((ref) => ref.sourceId), ["DataConnectionMirroredRow"]);
    assert.deepEqual(lineage.downstream.map((ref) => ref.datasetId), ["data-connection:mirror"]);
    assert.deepEqual(lineage.downstream.map((ref) => ref.objectTypeId), ["DataConnectionMirroredRow"]);
    assert.deepEqual(lineage.evidence, ["ontology-object-type:DataConnectionMirroredRow"]);
    assert.equal(metadata.adapters?.[0]?.provider, "ontology_projection");
    assert.equal(metadata.lineage.downstream[0]?.objectTypeId, "DataConnectionMirroredRow");

    const readModel = platformDatasetKernelReadModelFromOntologyProjectionResources([{ kernel: metadata }], {
      generatedAt: "2026-06-22T02:00:00.000Z"
    });
    assert.equal(readModel?.adapters?.[0]?.provider, "ontology_projection");
    assert.ok(readModel?.adapters?.[0]?.capabilities.includes("read_model"));
    assert.deepEqual(readModel?.lineage.downstream.map((ref) => ref.objectTypeId), ["DataConnectionMirroredRow"]);
  });

  it("adapts workflow lineage graphs into dataset kernel read models", () => {
    const kernel = platformDatasetKernelReadModelFromWorkflowLineageGraph({
      generatedAt: "2026-06-22T02:00:00.000Z",
      runtimeId: "runtime-1",
      projectId: "project-a",
      nodes: [{
        id: "source-one",
        kind: "source",
        label: "Source one",
        subtitle: "source",
        status: "ready",
        x: 0,
        y: 0,
        icon: "database",
        branchState: "live",
        provenance: {
          sourceContract: "data_connection.source",
          confidence: "declared",
          diagnostics: []
        }
      }],
      edges: [{
        id: "edge-one",
        from: "source-one",
        to: "object-one",
        relationType: "sync_materializes_object_type",
        provenance: {
          sourceContract: "ontology.object_type.dataSources",
          confidence: "derived"
        }
      }],
      relationships: {
        relationships: [{
          id: "relationship-one",
          from: "source-one",
          to: "object-one",
          relationType: "feeds",
          updatedAt: "2026-06-22T01:00:00.000Z",
          updatedBy: "editor"
        }],
        removedEdgeIds: ["generated-edge"],
        updatedAt: "2026-06-22T01:00:00.000Z",
        updatedBy: "editor"
      }
    });

    assert.equal(kernel.contractVersion, "2026-06-22");
    assert.equal(kernel.adapters?.[0]?.provider, "workflow_lineage");
    assert.ok(kernel.adapters?.[0]?.capabilities.includes("read_model"));
    assert.equal(kernel.dataset?.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(kernel.activeView?.rowCount, 4);
    assert.deepEqual(kernel.lineage?.downstream.map((ref) => ref.datasetId), ["workflow-lineage:project-a:runtime-1"]);
    assert.deepEqual(kernel.lineage?.upstream.map((ref) => ref.sourceId), [
      "data_connection.source",
      "ontology.object_type.dataSources",
      "workflow_lineage.relationships"
    ]);
    assert.equal(kernel.lineage?.evidence.length, 1);
    assert.match(kernel.lineage?.evidence[0] ?? "", /^workflow-lineage:fnv1a128:[0-9a-f]{32}$/);
  });

  it("adapts workflow lineage relationship overlays into dataset kernel read models", () => {
    const kernel = platformDatasetKernelReadModelFromWorkflowLineageRelationships({
      generatedAt: "2026-06-22T02:00:00.000Z",
      runtimeId: "runtime-1",
      relationships: {
        relationships: [{
          id: "relationship-one",
          from: "source-one",
          to: "object-one",
          relationType: "feeds",
          updatedAt: "2026-06-22T01:00:00.000Z"
        }],
        removedEdgeIds: ["generated-edge"],
        updatedAt: "2026-06-22T01:00:00.000Z"
      },
      relationshipRecords: [{
        id: "relationship-one",
        state: "active",
        from: "source-one",
        to: "object-one",
        relationType: "feeds",
        updatedAt: "2026-06-22T01:00:00.000Z"
      }]
    });

    assert.equal(kernel.dataset?.datasetId, "workflow-lineage:runtime-1");
    assert.equal(kernel.adapters?.[0]?.provider, "workflow_lineage");
    assert.equal(kernel.activeView?.rowCount, 2);
    assert.deepEqual(kernel.lineage?.upstream.map((ref) => ref.provider), ["workflow_lineage"]);
    assert.equal(kernel.lineage?.evidence.length, 1);
    assert.match(kernel.lineage?.evidence[0] ?? "", /^workflow-lineage:fnv1a128:[0-9a-f]{32}$/);
  });

  it("adapts logic run history into dataset kernel read models", () => {
    const confirmedActiveView = platformDatasetKernelActiveView({
      dataset: {
        datasetId: "logic-run-history:project-a:resource-a",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "logic-run-history"
      },
      viewId: "logic-run-history:active-view:logic-run-history:project-a:resource-a",
      transactionId: "logic-run:confirmed",
      rowCount: 9,
      contentDigest: "confirmed-logic-run-history",
      generatedAt: "2026-06-22T02:59:00.000Z"
    });
    const kernel = platformDatasetKernelReadModelFromLogicRuns({
      generatedAt: "2026-06-22T03:00:00.000Z",
      projectId: "project-a",
      runs: [logicRunRecord()],
      activeView: confirmedActiveView
    });

    assert.equal(kernel.dataset?.datasetId, "logic-run-history:project-a:resource-a");
    assert.equal(kernel.adapters?.[0]?.provider, "logic_run_history");
    assert.ok(kernel.adapters?.[0]?.capabilities.includes("active_view"));
    assert.equal(kernel.activeView?.transactionId, "logic-run:confirmed");
    assert.equal(kernel.activeView?.rowCount, 9);
    assert.equal(kernel.lineage?.upstream[0]?.provider, "logic_run_history");
    assert.equal(kernel.lineage?.upstream[0]?.sourceId, "logic.support");
    assert.equal(kernel.lineage?.evidence.length, 1);
    assert.match(kernel.lineage?.evidence[0] ?? "", /^lr:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);
  });

  it("adapts logic eval history into dataset kernel read models", () => {
    const evalRun = logicEvalRunRecord();
    const kernel = platformDatasetKernelReadModelFromLogicRunAndEvalHistory({
      generatedAt: "2026-06-22T03:00:00.000Z",
      runs: [logicRunRecord()],
      evalRuns: [evalRun]
    });
    const evalOnlyKernel = platformDatasetKernelReadModelFromLogicEvalRuns({
      generatedAt: "2026-06-22T03:00:00.000Z",
      evalRuns: [evalRun]
    });

    assert.equal(kernel.dataset?.datasetId, "logic-run-history:project-a:resource-a");
    assert.equal(kernel.adapters?.[0]?.provider, "logic_run_history");
    assert.equal(kernel.activeView?.rowCount, 2);
    assert.deepEqual(kernel.lineage?.upstream.map((ref) => ref.sourceSystem), [
      "logic.function.run",
      "logic.eval.run"
    ]);
    assert.equal(kernel.lineage?.evidence.length, 2);
    assert.match(kernel.lineage?.evidence[0] ?? "", /^lr:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);
    assert.match(kernel.lineage?.evidence[1] ?? "", /^le:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);
    assert.equal(evalOnlyKernel.dataset?.datasetId, "logic-run-history:project-a:resource-a");
    assert.equal(evalOnlyKernel.activeView?.rowCount, 1);
  });

  it("adapts agent run history into a thin dataset kernel read model", () => {
    const confirmedActiveView = platformDatasetKernelActiveView({
      dataset: {
        datasetId: "agent-run-history:agent-one:project-a:agent-resource",
        projectId: "project-a",
        resourceId: "agent-resource",
        resourceType: "agent-run-history"
      },
      viewId: "agent-run-history:active-view:agent-run-history:agent-one:project-a:agent-resource",
      transactionId: "agent-run:agent-run-confirmed",
      rowCount: 12,
      contentDigest: "confirmed-agent-run-history",
      generatedAt: "2026-06-22T03:09:00.000Z"
    });
    const kernel = platformDatasetKernelReadModelFromAgentRuns({
      generatedAt: "2026-06-22T03:10:00.000Z",
      agentId: "agent-one",
      projectId: "project-a",
      resourceId: "agent-resource",
      runs: [agentRunRecord()],
      activeView: confirmedActiveView
    });

    assert.equal(kernel.dataset?.datasetId, "agent-run-history:agent-one:project-a:agent-resource");
    assert.equal(kernel.adapters?.[0]?.provider, "agent_run_history");
    assert.equal(kernel.adapters?.[0]?.module, "platform_dataset_kernel_execution_history");
    assert.equal(kernel.activeView?.transactionId, "agent-run:agent-run-confirmed");
    assert.equal(kernel.activeView?.rowCount, 12);
    assert.equal(kernel.lineage?.upstream[0]?.provider, "agent_run_history");
    assert.equal(kernel.lineage?.upstream[0]?.sourceId, "agent-one");
    assert.equal(kernel.lineage?.evidence.length, 1);
    assert.match(kernel.lineage?.evidence[0] ?? "", /^agent-runs:fnv1a128:[0-9a-f]{32}$/);
  });

  it("adapts code repositories into DatasetKernel active-view read models", () => {
    const codeKernel = platformDatasetKernelReadModelFromCodeRepositories([{
      repoId: "pipeline-orders",
      name: "Orders pipeline",
      branch: "master",
      root: "postgres://demo/code/pipeline-orders",
      managed: true,
      provider: "postgres",
      kind: "pipeline",
      templateId: "pipeline-python-sql",
      status: "active",
      languages: ["python", "sql"],
      updatedAt: "2026-06-23T03:00:00.000Z",
      capabilities: ["persistent file tree"],
      projectId: "project-a",
      resourceId: "code-repository-orders",
      resourceType: "code-repository",
      projectBinding: {
        projectId: "project-a",
        resourceId: "code-repository-orders",
        resourceType: "code-repository"
      }
    }], {
      generatedAt: "2026-06-23T03:05:00.000Z"
    });

    assert.equal(codeKernel.adapters?.[0]?.provider, "code_repository");
    assert.equal(codeKernel.activeView?.dataset.datasetId, "code-repositories");
    assert.equal(codeKernel.activeView?.rowCount, 1);
    assert.equal(codeKernel.activeView?.dataset.projectId, "project-a");
    assert.deepEqual(codeKernel.lineage.upstream.map((ref) => ref.sourceId), ["pipeline-orders"]);
    assert.equal(codeKernel.lineage.evidence.length, 1);
    assert.match(codeKernel.lineage.evidence[0] ?? "", /^code-repositories:fnv1a128:[0-9a-f]{32}$/);
  });

  it("adapts governed action write proposals into DatasetKernel transactions", () => {
    const proposal = {
      proposalId: "proposal-one",
      projectId: "project-a",
      resourceId: "asset-a",
      resourceType: "part",
      organizationId: "org-a",
      spaceId: "space-a",
      requestedBy: "user:planner",
      createdAt: "2026-06-23T05:00:00.000Z",
      status: "approved" as const,
      mode: "write_proposed" as const,
      riskLevel: "medium" as const,
      title: "Create part",
      question: "Create a governed part?",
      operation: "create_part" as const,
      actionTypeId: "windchill.create_part",
      target: "WCAI-100",
      rationale: "Planner requested a controlled write.",
      parameters: { partNumber: "WCAI-100" },
      evidencePreview: [],
      actions: [],
      approvalRequired: true as const,
      blockedReason: "",
      approvalRoles: ["maritime_approver"],
      approvalGroups: ["sg-maritime-approvers"],
      separationOfDuties: true as const,
      approvedAt: "2026-06-23T05:01:00.000Z",
      approvedBy: "user:reviewer"
    };

    const readModel = platformDatasetKernelReadModelFromActionWriteProposals({
      generatedAt: "2026-06-23T05:02:00.000Z",
      proposals: [proposal]
    });
    assert.equal(readModel.dataset?.datasetId, "action-write-proposals:project-a:asset-a");
    assert.equal(readModel.adapters?.[0]?.provider, "action_write_proposal");
    assert.equal(readModel.adapters?.[0]?.module, "platform_dataset_kernel_governed_actions");
    assert.equal(readModel.lineage?.upstream[0]?.sourceId, "windchill.create_part");

    const projection = platformDatasetKernelWriteProjectionFromActionWriteProposal(proposal, {
      generatedAt: "2026-06-23T05:02:00.000Z"
    });
    assert.equal(projection.adapters?.[0]?.provider, "action_write_proposal");
    assert.equal(projection.transactions[0]?.operation, "update");
    assert.equal(projection.rowEvents[0]?.payload.recordType, "action-write-proposal");
    assert.equal(projection.rowEvents[0]?.payload.approvedBy, "user:reviewer");
    assert.deepEqual(projection.rowEvents[0]?.payload.approvalRoles, ["maritime_approver"]);
    assert.deepEqual(projection.rowEvents[0]?.payload.approvalGroups, ["sg-maritime-approvers"]);
    assert.equal(projection.rowEvents[0]?.payload.separationOfDuties, true);
    assert.equal(projection.schemaGovernance?.reviewState, "governed_action_schema_tracked");
    assert.equal(projection.lineage.upstream[0]?.runId, "proposal-one");
  });
});
