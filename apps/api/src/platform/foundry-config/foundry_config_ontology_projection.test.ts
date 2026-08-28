import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceStatus
} from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectionBatchPersistence } from "../../core/persistence/platform_projection_runner.js";
import { createPlatformProjectionWorkerService } from "../../core/persistence/platform_projection_workers.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelPrimitiveTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformOntologyDefinitionReplaceOperation } from "../../ontology/storage/platform_ontology_definition_persistence.js";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  createFoundryConfigDraft,
  publishFoundryConfigDraft,
  rebuildFoundryConfigOntologyDefinitionProjections,
  reviewOntologyWorkingStateResource,
  requestFoundryConfigDraftReview
} from "./foundry_config.js";
import { foundryConfigPublishedDraftRecordOperation } from "./foundry_config_draft_store.js";
import {
  foundryConfigDraftsFromOntologyDefinitionProjections,
  foundryConfigOntologyDefinitionProjectionOperation,
  foundryConfigOntologyDefinitionProjectionRebuildOperations
} from "./foundry_config_ontology_projection.js";
import {
  FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID,
  createFoundryConfigOntologyDefinitionProjectionWorker,
  foundryConfigOntologyDefinitionProjectionOperationFromTransaction,
  runFoundryConfigOntologyDefinitionProjectionBatch
} from "./foundry_config_ontology_projection_runner.js";
import type { FoundryConfigDraftRecord } from "./foundry_config_types.js";

const TEST_TENANT = {
  organizationId: "org-ontology-projection",
  spaceId: "space-ontology-projection"
};

describe("foundry config ontology projections", () => {
  it("builds a clear operation before replaying published ontology projections", () => {
    const operations = foundryConfigOntologyDefinitionProjectionRebuildOperations([
      publishedObjectType("draft-one", "Machine", "Machine")
    ], { namespace: "projection-test" });

    assert.deepEqual(operations.map((operation) => operation.kind), [
      "ontology-definition.projections.clear",
      "ontology-definition.projections.replace"
    ]);
    const [clear, replace] = operations;
    assert.equal(clear.kind, "ontology-definition.projections.clear");
    assert.equal(clear.namespace, "projection-test");
    assert.equal(clear.status, "published");
    assert.equal(replace.kind, "ontology-definition.projections.replace");
    assert.equal(replace.namespace, "projection-test");
    assert.equal(replace.draftId, "draft-one");
    assert.deepEqual(replace.definitions.map((definition: { definitionId: string }) => definition.definitionId), ["Machine"]);
  });

  it("projects draft scope into definitions and scoped delete tombstones", () => {
    const replace = foundryConfigOntologyDefinitionProjectionOperation({
      ...publishedOntologyDraft("draft-delete-order"),
      projectId: "project-one",
      resourceId: "orders-resource",
      resourceType: "ontology-object",
      resourceName: "Orders",
      payload: {
        operation: "delete",
        deletedObjectTypes: ["Order"],
        objectTypes: [{
          id: "Order",
          operation: "delete",
          deleted: true
        }]
      }
    }, { namespace: "projection-scope" });

    assert.equal(replace?.kind, "ontology-definition.projections.replace");
    assert.deepEqual(replace.definitions, [{
      definitionType: "object_type",
      definitionId: "Order",
      projectId: "project-one",
      resourceId: "orders-resource",
      resourceType: "ontology-object",
      resourceName: "Orders",
      projectBinding: {
        projectId: "project-one",
        resourceId: "orders-resource",
        resourceType: "ontology-object",
        resourceName: "Orders"
      },
      payload: {
        id: "Order",
        operation: "delete",
        deleted: true,
        projectId: "project-one",
        resourceId: "orders-resource",
        resourceType: "ontology-object",
        resourceName: "Orders",
        projectBinding: {
          projectId: "project-one",
          resourceId: "orders-resource",
          resourceType: "ontology-object",
          resourceName: "Orders"
        }
      }
    }]);
  });

  it("projects shared properties, groups, interfaces, value types, and Ontology as Code repositories from published ontology drafts", () => {
    const replace = foundryConfigOntologyDefinitionProjectionOperation({
      ...publishedOntologyDraft("draft-auxiliary-resources"),
      payload: {
        sharedProperties: [{
          id: "shared-property:status",
          apiName: "status",
          label: "Status",
          description: "Shared lifecycle state",
          type: "enum",
          objectTypeIds: ["Asset"],
          propertyIds: ["Asset.status"],
          valueTypeId: "value-type:asset-status"
        }],
        groups: [{
          id: "operations",
          apiName: "operations",
          label: "Operations",
          description: "Operational asset model",
          objectTypeIds: ["Asset"],
          searchable: true,
          filterable: true
        }],
        interfaces: [{
          id: "trackable",
          apiName: "trackable",
          label: "Trackable",
          description: "Common trackable resource contract",
          propertyIds: ["Asset.status", "shared-property:status"],
          propertyRequirements: [{
            propertyId: "Asset.status",
            label: "Status",
            required: true,
            sharedPropertyId: "shared-property:status",
            valueTypeId: "value-type:asset-status"
          }],
          linkTypeConstraints: [{
            id: "trackable:parent",
            label: "Parent asset",
            targetKind: "objectType",
            targetId: "Asset",
            cardinality: "many_to_one",
            required: false,
            fulfilledByLinkTypeIds: ["asset-parent"]
          }],
          actionTypeIds: [],
          implementedBy: ["Asset"]
        }],
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Asset lifecycle status",
          baseType: "enum",
          constraints: ["enum:active|retired"],
          usedByProperties: ["Asset.status"]
        }],
        ontologyCodeRepositories: [{
          id: "ontology-as-code:operations",
          apiName: "operationsOntologyCode",
          label: "Operations ontology code",
          description: "Code repository importing operations ontology entities",
          repositoryId: "operations-ontology",
          branch: "main",
          source: "code_repository",
          filePaths: ["src/ontology/asset.ts"],
          ontologyImports: {
            objectTypeIds: ["Asset"],
            linkTypeIds: ["asset-parent"],
            interfaceIds: ["trackable"]
          }
        }]
      }
    }, { namespace: "projection-auxiliary" });

    assert.equal(replace?.kind, "ontology-definition.projections.replace");
    assert.deepEqual(replace.definitions.map((definition) => ({
      definitionType: definition.definitionType,
      definitionId: definition.definitionId
    })), [
      { definitionType: "group", definitionId: "operations" },
      { definitionType: "interface", definitionId: "trackable" },
      { definitionType: "ontology_code_repository", definitionId: "ontology-as-code:operations" },
      { definitionType: "shared_property", definitionId: "shared-property:status" },
      { definitionType: "value_type", definitionId: "value-type:asset-status" }
    ]);

    const drafts = foundryConfigDraftsFromOntologyDefinitionProjections(replace.definitions.map((definition) => ({
      namespace: replace.namespace,
      status: replace.status,
      definitionType: definition.definitionType,
      definitionId: definition.definitionId,
      draftId: replace.draftId,
      sourceKind: replace.sourceKind,
      title: replace.title,
      publishedVersion: replace.publishedVersion,
      publishedAt: replace.publishedAt,
      updatedAt: replace.updatedAt,
      payload: definition.payload
    })));

    assert.deepEqual(drafts[0]?.payload.sharedProperties, [{
      id: "shared-property:status",
      apiName: "status",
      label: "Status",
      description: "Shared lifecycle state",
      type: "enum",
      objectTypeIds: ["Asset"],
      propertyIds: ["Asset.status"],
      valueTypeId: "value-type:asset-status"
    }]);
    assert.deepEqual(drafts[0]?.payload.groups, [{
      id: "operations",
      apiName: "operations",
      label: "Operations",
      description: "Operational asset model",
      objectTypeIds: ["Asset"],
      searchable: true,
      filterable: true
    }]);
    assert.deepEqual(drafts[0]?.payload.interfaces, [{
      id: "trackable",
      apiName: "trackable",
      label: "Trackable",
      description: "Common trackable resource contract",
      propertyIds: ["Asset.status", "shared-property:status"],
      propertyRequirements: [{
        propertyId: "Asset.status",
        label: "Status",
        required: true,
        sharedPropertyId: "shared-property:status",
        valueTypeId: "value-type:asset-status"
      }],
      linkTypeConstraints: [{
        id: "trackable:parent",
        label: "Parent asset",
        targetKind: "objectType",
        targetId: "Asset",
        cardinality: "many_to_one",
        required: false,
        fulfilledByLinkTypeIds: ["asset-parent"]
      }],
      actionTypeIds: [],
      implementedBy: ["Asset"]
    }]);
    assert.deepEqual(drafts[0]?.payload.valueTypes, [{
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      description: "Asset lifecycle status",
      baseType: "enum",
      constraints: ["enum:active|retired"],
      usedByProperties: ["Asset.status"]
    }]);
    assert.deepEqual(drafts[0]?.payload.ontologyCodeRepositories, [{
      id: "ontology-as-code:operations",
      apiName: "operationsOntologyCode",
      label: "Operations ontology code",
      description: "Code repository importing operations ontology entities",
      repositoryId: "operations-ontology",
      branch: "main",
      source: "code_repository",
      filePaths: ["src/ontology/asset.ts"],
      ontologyImports: {
        objectTypeIds: ["Asset"],
        linkTypeIds: ["asset-parent"],
        interfaceIds: ["trackable"]
      }
    }]);
  });

  it("projects auxiliary ontology deletion tombstones from published ontology drafts", () => {
    const replace = foundryConfigOntologyDefinitionProjectionOperation({
      ...publishedOntologyDraft("draft-delete-auxiliary"),
      payload: {
        deletions: {
          links: ["asset-parent"],
          queryPatternIds: ["asset-query"],
          sharedPropertyIds: ["shared-property:status"],
          groupIds: ["operations"],
          interfaceIds: ["trackable"],
          valueTypeIds: ["value-type:asset-status"],
          ontologyCodeRepositoryIds: ["ontology-as-code:operations"]
        }
      }
    }, { namespace: "projection-delete-auxiliary" });

    assert.equal(replace?.kind, "ontology-definition.projections.replace");
    assert.deepEqual(replace.definitions.map((definition) => ({
      definitionType: definition.definitionType,
      definitionId: definition.definitionId,
      payload: definition.payload
    })), [
      { definitionType: "group", definitionId: "operations", payload: { id: "operations", operation: "delete", deleted: true } },
      { definitionType: "interface", definitionId: "trackable", payload: { id: "trackable", operation: "delete", deleted: true } },
      { definitionType: "link", definitionId: "asset-parent", payload: { id: "asset-parent", operation: "delete", deleted: true } },
      { definitionType: "ontology_code_repository", definitionId: "ontology-as-code:operations", payload: { id: "ontology-as-code:operations", operation: "delete", deleted: true } },
      { definitionType: "query_pattern", definitionId: "asset-query", payload: { id: "asset-query", operation: "delete", deleted: true } },
      { definitionType: "shared_property", definitionId: "shared-property:status", payload: { id: "shared-property:status", operation: "delete", deleted: true } },
      { definitionType: "value_type", definitionId: "value-type:asset-status", payload: { id: "value-type:asset-status", operation: "delete", deleted: true } }
    ]);

    const drafts = foundryConfigDraftsFromOntologyDefinitionProjections(replace.definitions.map((definition) => ({
      namespace: replace.namespace,
      status: replace.status,
      definitionType: definition.definitionType,
      definitionId: definition.definitionId,
      draftId: replace.draftId,
      sourceKind: replace.sourceKind,
      title: replace.title,
      publishedVersion: replace.publishedVersion,
      publishedAt: replace.publishedAt,
      updatedAt: replace.updatedAt,
      payload: definition.payload
    })));

    assert.deepEqual(drafts[0]?.payload.links, [{ id: "asset-parent", operation: "delete", deleted: true }]);
    assert.deepEqual(drafts[0]?.payload.sharedProperties, [{ id: "shared-property:status", operation: "delete", deleted: true }]);
    assert.deepEqual(drafts[0]?.payload.groups, [{ id: "operations", operation: "delete", deleted: true }]);
    assert.deepEqual(drafts[0]?.payload.interfaces, [{ id: "trackable", operation: "delete", deleted: true }]);
    assert.deepEqual(drafts[0]?.payload.valueTypes, [{ id: "value-type:asset-status", operation: "delete", deleted: true }]);
    assert.deepEqual(drafts[0]?.payload.ontologyCodeRepositories, [{ id: "ontology-as-code:operations", operation: "delete", deleted: true }]);
  });

  it("rebuilds published drafts from scoped projection rows", () => {
    const drafts = foundryConfigDraftsFromOntologyDefinitionProjections([{
      namespace: "projection-scope",
      status: "published",
      definitionType: "object_type",
      definitionId: "Order",
      draftId: "draft-order",
      sourceKind: "ontology_object_type",
      title: "Order",
      publishedVersion: "draft-order-v1",
      publishedAt: "2026-05-24T00:00:00.000Z",
      updatedAt: "2026-05-24T00:00:01.000Z",
      projectId: "project-one",
      resourceId: "orders-resource",
      resourceType: "ontology-object",
      resourceName: "Orders",
      projectBinding: {
        projectId: "project-one",
        resourceId: "orders-resource",
        resourceType: "ontology-object",
        resourceName: "Orders"
      },
      payload: {
        id: "Order",
        label: "Order"
      }
    }]);

    assert.deepEqual(drafts[0], {
      draftId: "draft-order",
      kind: "ontology_object_type",
      title: "Order",
      status: "published",
      createdAt: "2026-05-24T00:00:00.000Z",
      updatedAt: "2026-05-24T00:00:01.000Z",
      createdBy: "foundry-config-projection",
      projectId: "project-one",
      resourceId: "orders-resource",
      resourceType: "ontology-object",
      resourceName: "Orders",
      projectBinding: {
        projectId: "project-one",
        resourceId: "orders-resource",
        resourceType: "ontology-object",
        resourceName: "Orders"
      },
      payload: {
        id: "Order",
        label: "Order",
        projectId: "project-one",
        resourceId: "orders-resource",
        resourceType: "ontology-object",
        resourceName: "Orders",
        projectBinding: {
          projectId: "project-one",
          resourceId: "orders-resource",
          resourceType: "ontology-object",
          resourceName: "Orders"
        }
      },
      notes: [],
      publishedAt: "2026-05-24T00:00:00.000Z",
      publishedBy: "foundry-config-projection",
      publishedVersion: "draft-order-v1"
    });
  });

  it("rebuilds persisted projections from published Foundry Config records", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const tenant = {
      organizationId: "org-foundry-config",
      spaceId: "space-foundry-config"
    };
    await memoryPersistence.writeBatch([
      foundryConfigPublishedDraftRecordOperation(
        publishedObjectType("draft-one", "Machine", "Machine"),
        undefined,
        undefined,
        { namespace: "projection-rebuild" },
        tenant
      )
    ]);
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);

    const result = await rebuildFoundryConfigOntologyDefinitionProjections(
      "unused-with-persistence",
      { namespace: "projection-rebuild" },
      persistence,
      { tenant }
    );

    assert.equal(result.overlays, 1);
    assert.equal(result.projectedDefinitions, 1);
    assert.equal(result.writeProjection.projectionPlan.status, "ready");
    assert.match(result.writeProjection.transactions[0]?.transactionId ?? "", /^ontology-projection:/);
    assert.equal(result.writeProjection.transactions[0]?.operation, "snapshot");
    assert.equal(result.writeProjection.activeView.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.equal(result.writeProjection.activeView.rowCount, 1);
    assert.equal(result.writeProjection.schemaGovernance?.schemaVersion, "ontology-projection.v1");
    assert.equal(result.writeProjection.activeView.schemaDigest, result.writeProjection.schemaGovernance?.schemaDigest);
    assert.equal(result.writeProjection.rowEvents.length, 1);
    assert.equal(
      result.writeProjection.rowEvents[0]?.schemaGovernance?.schemaDigest,
      result.writeProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(result.writeProjection.rowEvents[0]?.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.equal(result.writeProjection.rowEvents[0]?.operation, "upsert");
    assert.deepEqual(result.writeProjection.lineage.downstream.map((ref) => ref.datasetId), ["ontology-projection"]);
    const publishReceipt = result.publishReceipt;
    assert.equal(publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.provider, "ontology_projection");
    assert.equal(publishReceipt.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.equal(
      publishReceipt.ledgerTransactionId,
      `dataset-kernel:ontology_projection:${result.writeProjection.transactions[0]?.transactionId}`
    );
    const replayOperations = (batches[0] ?? []).filter((operation) =>
      operation.kind.startsWith("foundry-config.") || operation.kind.startsWith("ontology-definition.")
    );
    assert.deepEqual(replayOperations.map((operation) => ({
      organizationId: "organizationId" in operation ? operation.organizationId : undefined,
      spaceId: "spaceId" in operation ? operation.spaceId : undefined
    })), replayOperations.map(() => tenant));
    assert.equal(publishReceipt.rowEventCount, result.writeProjection.rowEvents.length);
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].map((operation) => operation.kind), [
      "ontology-definition.projections.clear",
      "ontology-definition.projections.replace",
      "foundry-config.audit.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);
    const [clear, replace, audit] = batches[0];
    assert.equal(clear.kind, "ontology-definition.projections.clear");
    assert.equal(clear.namespace, "projection-rebuild");
    assert.equal(replace.kind, "ontology-definition.projections.replace");
    assert.equal(replace.draftId, "draft-one");
    assert.equal(audit.kind, "foundry-config.audit.append");
    assert.equal(audit.eventType, "ontology.projections.rebuilt");
    assert.equal(audit.payload.projectedDefinitions, 1);
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-rebuild",
      organizationId: "org-foundry-config",
      spaceId: "space-foundry-config",
      datasetId: "ontology-projection",
      limit: 1
    });
    const defaultActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-rebuild",
      datasetId: "ontology-projection",
      limit: 1
    });
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "projection-rebuild",
      organizationId: "org-foundry-config",
      spaceId: "space-foundry-config",
      limit: 1
    });
    assert.equal(activeViews[0]?.payload.viewId, "ontology-projection:active-view");
    assert.equal(activeViews[0]?.organizationId, "org-foundry-config");
    assert.equal(activeViews[0]?.spaceId, "space-foundry-config");
    assert.deepEqual(defaultActiveViews, []);
    assert.equal(activeViews[0]?.payload.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.equal(activeViews[0]?.payload.rowCount, 1);
    assert.deepEqual(result.activeView, activeViews[0]?.payload);
    const receiptActiveView = publishReceipt.activeView;
    assert.ok(receiptActiveView);
    assert.equal(receiptActiveView.transactionId, activeViews[0]?.payload.transactionId);
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${result.writeProjection.transactions[0]?.transactionId}`
    ]);
    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(memoryPersistence, "schema_governance", {
      namespace: "projection-rebuild",
      organizationId: "org-foundry-config",
      spaceId: "space-foundry-config",
      provider: "ontology_projection",
      limit: 10
    });
    assert.deepEqual(schemaGovernance.map((record) => {
      assert.equal("schemaVersion" in record.payload, true);
      return (record.payload as { schemaVersion: string }).schemaVersion;
    }), ["ontology-projection.v1"]);
  });

  it("publishes empty ontology projection rebuilds through DatasetKernel", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);

    const result = await rebuildFoundryConfigOntologyDefinitionProjections(
      "unused-with-persistence",
      { namespace: "projection-empty" },
      persistence,
      {
        tenant: {
          organizationId: "org-foundry-config",
          spaceId: "space-empty"
        }
      }
    );

    assert.equal(result.overlays, 0);
    assert.equal(result.projectedDefinitions, 0);
    assert.equal(result.writeProjection.projectionPlan.status, "ready");
    assert.equal(result.writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(result.writeProjection.activeView.rowCount, 0);
    assert.equal(result.writeProjection.rowEvents.length, 0);
    assert.equal(result.writeProjection.schemaGovernance?.fieldFingerprint, "ontology-projection:empty");
    assert.equal(result.publishReceipt.status, "published");
    assert.equal(result.publishReceipt.provider, "ontology_projection");
    assert.equal(result.publishReceipt.rowEventCount, 0);
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].map((operation) => operation.kind), [
      "ontology-definition.projections.clear",
      "foundry-config.audit.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);

    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-empty",
      organizationId: "org-foundry-config",
      spaceId: "space-empty",
      datasetId: "ontology-projection",
      limit: 1
    });
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "projection-empty",
      organizationId: "org-foundry-config",
      spaceId: "space-empty",
      limit: 1
    });
    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(memoryPersistence, "schema_governance", {
      namespace: "projection-empty",
      organizationId: "org-foundry-config",
      spaceId: "space-empty",
      provider: "ontology_projection",
      limit: 10
    });
    assert.equal(activeViews[0]?.payload.rowCount, 0);
    assert.equal(activeViews[0]?.payload.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${result.writeProjection.transactions[0]?.transactionId}`
    ]);
    assert.deepEqual(schemaGovernance.map((record) => {
      assert.equal("schemaVersion" in record.payload, true);
      return {
        fieldFingerprint: (record.payload as { fieldFingerprint: string }).fieldFingerprint,
        schemaVersion: (record.payload as { schemaVersion: string }).schemaVersion
      };
    }), [{
      fieldFingerprint: "ontology-projection:empty",
      schemaVersion: "ontology-projection.v1"
    }]);
  });

  it("publishes empty ontology drafts through DatasetKernel projection governance", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);
    const storage = { namespace: "projection-publish-empty" };
    const tenant = {
      organizationId: "org-foundry-config",
      spaceId: "space-publish-empty"
    };
    const context = {
      tenant,
      ontology: () => emptyOntologyRegistry("ontology-v1"),
      ontologyOverlays: {
        refresh: async () => ({
          ok: true,
          generatedAt: "2026-06-06T00:00:00.000Z",
          overlays: 0,
          errors: [],
          warnings: []
        })
      }
    };
    const created = await createFoundryConfigDraft(
      "unused-with-persistence",
      {
        kind: "ontology",
        title: "Empty ontology governance marker",
        createdBy: "projection-test",
        projectId: "project-projection-empty",
        payload: {}
      },
      storage,
      persistence,
      context
    );

    const review = await requestFoundryConfigDraftReview(
      "unused-with-persistence",
      created.draft.draftId,
      { actor: "projection-test" },
      storage,
      persistence,
      context
    );

    const resourceReview = await reviewOntologyWorkingStateResource(
      "unused-with-persistence",
      created.draft.draftId,
      {
        actor: "projection-reviewer",
        resource: review.draft.ontologyWorkingState!.affectedResources[0]!,
        decision: "approved",
        expectedRevision: review.draft.revision
      },
      storage,
      persistence,
      context
    );

    const result = await publishFoundryConfigDraft(
      "unused-with-persistence",
      created.draft.draftId,
      { actor: "projection-merger", expectedRevision: resourceReview.workingState.revision },
      storage,
      persistence,
      context
    );

    assert.equal(result.draft.status, "published");
    assert.equal(result.materializationStatus, "ready");
    assert.deepEqual(result.warnings, undefined);
    const writeProjection = result.writeProjection;
    const publishReceipt = result.publishReceipt;
    const activeView = result.activeView;
    assert.ok(writeProjection);
    assert.ok(publishReceipt);
    assert.ok(activeView);
    assert.equal(writeProjection.projectionPlan.provider, "ontology_projection");
    assert.equal(writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(writeProjection.activeView.rowCount, 0);
    assert.equal(writeProjection.rowEvents.length, 0);
    assert.equal(writeProjection.schemaGovernance?.fieldFingerprint, "ontology-projection:empty");
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.provider, "ontology_projection");
    assert.equal(publishReceipt.rowEventCount, 0);
    assert.equal(activeView.transactionId, writeProjection.activeView.transactionId);
    const publicationBatch = batches.slice().reverse().find((batch) =>
      batch.some((operation) => operation.kind === "foundry-config.published-draft.upsert")
    );
    const publicationKinds = publicationBatch?.map((operation) => operation.kind) ?? [];
    assert.deepEqual(publicationKinds.slice(0, 5), [
      "foundry-config.draft.upsert",
      "foundry-config.audit.append",
      "foundry-config.published-draft.upsert",
      "foundry-config.workspace.set",
      "ontology-definition.projections.replace"
    ]);
    assert.equal(publicationKinds.includes("ontology-version.activate"), true);
    assert.equal(publicationKinds.includes("materialization-job.upsert"), true);
    const lifecycleAudit = publicationBatch?.find((operation) =>
      operation.kind === "foundry-config.audit.append"
      && operation.eventType === "draft.published_ontology_overlay_refresh_requested"
    );
    assert.equal(lifecycleAudit?.kind, "foundry-config.audit.append");
    const objectIndexJob = publicationBatch?.find((operation) =>
      operation.kind === "materialization-job.upsert" && operation.job.kind === "object_index_rebuild"
    );
    assert.equal(objectIndexJob?.kind, "materialization-job.upsert");
    if (objectIndexJob?.kind === "materialization-job.upsert") {
      const ontologyVersion = publicationBatch?.find((operation) => operation.kind === "ontology-version.activate");
      assert.equal(objectIndexJob.job.inputSnapshotId, ontologyVersion?.kind === "ontology-version.activate"
        ? ontologyVersion.activation.versionId
        : undefined);
      assert.deepEqual(objectIndexJob.job.target, {
        kind: "projection",
        projectionId: "object-index",
        stream: "objects",
        projectId: "project-projection-empty",
        expectedSnapshotId: null,
        idempotencyKey: ontologyVersion?.kind === "ontology-version.activate"
          ? ontologyVersion.activation.versionId
          : undefined,
        approvalId: `foundry-config-publication:${created.draft.draftId}:${result.draft.publishedVersion}`
      });
      assert.equal(objectIndexJob.job.trigger, "projection_lag");
      assert.equal(objectIndexJob.job.status, "queued");
    }
    assert.equal(publicationKinds.filter((kind) => kind === "foundry-config.audit.append").length >= 2, true);

    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-publish-empty",
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      datasetId: "ontology-projection",
      limit: 1
    });
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "projection-publish-empty",
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      limit: 1
    });
    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(memoryPersistence, "schema_governance", {
      namespace: "projection-publish-empty",
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      provider: "ontology_projection",
      limit: 10
    });
    assert.equal(activeViews[0]?.payload.rowCount, 0);
    assert.equal(activeViews[0]?.payload.transactionId, writeProjection.activeView.transactionId);
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${writeProjection.transactions[0]?.transactionId}`
    ]);
    assert.deepEqual(schemaGovernance.map((record) => {
      assert.equal("schemaVersion" in record.payload, true);
      return {
        fieldFingerprint: (record.payload as { fieldFingerprint: string }).fieldFingerprint,
        schemaVersion: (record.payload as { schemaVersion: string }).schemaVersion
      };
    }), [{
      fieldFingerprint: "ontology-projection:empty",
      schemaVersion: "ontology-projection.v1"
    }]);
  });

  it("keeps ontology projection DatasetKernel active views isolated by tenant", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const tenantA = { organizationId: "org-ontology-a", spaceId: "space-ontology-a" };
    const tenantB = { organizationId: "org-ontology-b", spaceId: "space-ontology-b" };
    await memoryPersistence.writeBatch([tenantA, tenantB].map((tenant) => ({
      ...foundryConfigPublishedDraftRecordOperation(
        publishedObjectType("draft-tenant", "Machine", "Machine"),
        undefined,
        undefined,
        { namespace: "projection-tenant" },
        tenant
      )
    })));
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);

    const rebuiltA = await rebuildFoundryConfigOntologyDefinitionProjections(
      "unused-with-persistence",
      { namespace: "projection-tenant" },
      persistence,
      { tenant: tenantA }
    );
    const rebuiltB = await rebuildFoundryConfigOntologyDefinitionProjections(
      "unused-with-persistence",
      { namespace: "projection-tenant" },
      persistence,
      { tenant: tenantB }
    );
    const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "projection-tenant",
      ...tenantA
    });
    const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "projection-tenant",
      ...tenantB
    });
    const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-tenant",
      datasetId: "ontology-projection",
      limit: 10,
      ...tenantA
    });
    const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "projection-tenant",
      datasetId: "ontology-projection",
      limit: 10,
      ...tenantB
    });

    assert.equal(rebuiltA.writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(rebuiltB.writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(rebuiltA.publishReceipt.status, "published");
    assert.equal(rebuiltB.publishReceipt.status, "published");
    assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${rebuiltA.writeProjection.transactions[0]?.transactionId}`
    ]);
    assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${rebuiltB.writeProjection.transactions[0]?.transactionId}`
    ]);
    assert.equal(activeViewsA[0]?.organizationId, tenantA.organizationId);
    assert.equal(activeViewsB[0]?.organizationId, tenantB.organizationId);
    assert.deepEqual(activeViewsA.map((record) => record.payload.transactionId), [
      rebuiltA.writeProjection.transactions[0]?.transactionId
    ]);
    assert.deepEqual(activeViewsB.map((record) => record.payload.transactionId), [
      rebuiltB.writeProjection.transactions[0]?.transactionId
    ]);
    assert.deepEqual(rebuiltA.activeView, activeViewsA[0]?.payload);
    assert.deepEqual(rebuiltB.activeView, activeViewsB[0]?.payload);
  });

  it("replays published draft transactions through the projection runner", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "projection-incremental" };
    const published = publishedObjectType("draft-streamed", "Machine", "Machine");
    await persistence.writeBatch([
      foundryConfigPublishedDraftRecordOperation(
        published,
        undefined,
        undefined,
        storage,
        TEST_TENANT
      )
    ]);

    const writes: PlatformPersistenceWriteOperation[][] = [];
    const result = await runFoundryConfigOntologyDefinitionProjectionBatch({
      persistence: requireProjectionPersistence(recordProjectionWrites(persistence, writes)),
      storage,
      workerId: "projection-worker-a",
      leaseMs: 300000,
      leaseTokenFactory: () => "projection-token-a",
      clock: { now: () => new Date("2026-06-13T00:20:00.000Z") },
      ...TEST_TENANT
    });

    assert.equal(result.status, "completed");
    assert.equal(result.checkpoint?.projectionId, FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID);
    const snapshotId = `${FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID}:${result.transactions[0]?.transactionId}`;
    assert.deepEqual(result.checkpoint?.state, {
      projectedDrafts: 1,
      projectedDefinitions: 1,
      skippedTransactions: 0,
      lastTransactionId: result.transactions[0]?.transactionId
    });
    assert.equal(writes.length, 1);
    const [replace] = writes[0].filter((operation) =>
      operation.kind === "ontology-definition.projections.replace"
    ) as PlatformOntologyDefinitionReplaceOperation[];
    assert.ok(replace);
    assert.equal(replace.kind, "ontology-definition.projections.replace");
    assert.equal(replace.namespace, "projection-incremental");
    assert.equal(replace.draftId, "draft-streamed");
    assert.deepEqual(replace.definitions.map((definition) => definition.definitionId), ["Machine"]);
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "projection-incremental",
      ...TEST_TENANT
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "projection-incremental",
      datasetId: "ontology-projection",
      limit: 1,
      ...TEST_TENANT
    });
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${snapshotId}`
    ]);
    assert.equal(activeViews[0]?.payload.transactionId, snapshotId);
    assert.equal(activeViews[0]?.payload.rowCount, 1);

    const empty = await runFoundryConfigOntologyDefinitionProjectionBatch({
      persistence: requireProjectionPersistence(recordProjectionWrites(persistence, [])),
      storage,
      workerId: "projection-worker-b",
      leaseMs: 300000,
      leaseTokenFactory: () => "projection-token-b",
      clock: { now: () => new Date("2026-06-13T00:21:00.000Z") },
      ...TEST_TENANT
    });
    assert.equal(empty.status, "empty");
  });

  it("publishes skipped ontology projection runner batches through DatasetKernel", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "projection-skipped" };
    await persistence.writeBatch([{
      kind: "transaction.append",
      transaction: {
        ...TEST_TENANT,
        namespace: "projection-skipped",
        area: "foundry-config",
        stream: "foundry-config",
        transactionId: "foundry-config-audit-tx",
        transactionType: "APPEND",
        payload: {
          operationKind: "foundry-config.audit.append"
        },
        createdAt: "2026-06-13T00:30:00.000Z"
      }
    }]);

    const writes: PlatformPersistenceWriteOperation[][] = [];
    const result = await runFoundryConfigOntologyDefinitionProjectionBatch({
      persistence: requireProjectionPersistence(recordProjectionWrites(persistence, writes)),
      storage,
      workerId: "projection-worker-skipped",
      leaseMs: 300000,
      leaseTokenFactory: () => "projection-token-skipped",
      clock: { now: () => new Date("2026-06-13T00:31:00.000Z") },
      ...TEST_TENANT
    });

    assert.equal(result.status, "completed");
    assert.deepEqual(result.checkpoint?.state, {
      projectedDrafts: 0,
      projectedDefinitions: 0,
      skippedTransactions: 1,
      lastTransactionId: "foundry-config-audit-tx"
    });
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].map((operation) => operation.kind), [
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);

    const snapshotId = `${FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID}:foundry-config-audit-tx`;
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "projection-skipped",
      ...TEST_TENANT
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "projection-skipped",
      datasetId: "ontology-projection",
      limit: 1,
      ...TEST_TENANT
    });
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${snapshotId}`
    ]);
    assert.equal(activeViews[0]?.payload.transactionId, snapshotId);
    assert.equal(activeViews[0]?.payload.rowCount, 0);
  });

  it("registers Foundry Config ontology projection as a drainable worker", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "projection-worker-registry" };
    await persistence.writeBatch([
      foundryConfigPublishedDraftRecordOperation(
        publishedObjectType("draft-worker", "WorkOrder", "Work Order"),
        undefined,
        undefined,
        storage,
        TEST_TENANT
      )
    ]);
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const service = createPlatformProjectionWorkerService([
      createFoundryConfigOntologyDefinitionProjectionWorker({
        persistence: requireProjectionPersistence(recordProjectionWrites(persistence, writes)),
        storage,
        workerId: "foundry-config-worker",
        leaseMs: 300000,
        leaseTokenFactory: () => "projection-token-worker",
        clock: { now: () => new Date("2026-06-13T00:22:00.000Z") },
        ...TEST_TENANT
      })
    ]);

    assert.deepEqual(service.listWorkers().map((worker) => worker.projectionId), [
      FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID
    ]);
    const result = await service.drain({ maxBatchesPerWorker: 5 });
    assert.equal(result.summary.completed, 1);
    assert.equal(result.summary.empty, 1);
    assert.equal(result.summary.transactions, 1);
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0]?.kind, "ontology-definition.projections.replace");
  });

  it("keeps projection runner DatasetKernel publishes tenant scoped", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "projection-runner-tenant" };
    const tenant = { organizationId: "org-projection-runner", spaceId: "space-projection-runner" };
    await persistence.writeBatch([
      {
        ...foundryConfigPublishedDraftRecordOperation(
          publishedObjectType("draft-runner-tenant", "TenantMachine", "Tenant Machine"),
          undefined,
          undefined,
          storage
        ),
        ...tenant
      }
    ]);
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const result = await runFoundryConfigOntologyDefinitionProjectionBatch({
      persistence: requireProjectionPersistence(recordProjectionWrites(persistence, writes)),
      storage,
      workerId: "projection-worker-tenant",
      leaseMs: 300000,
      leaseTokenFactory: () => "projection-token-tenant",
      clock: { now: () => new Date("2026-06-13T00:24:00.000Z") },
      ...tenant
    });

    assert.equal(result.status, "completed");
    assert.equal(result.checkpoint?.organizationId, tenant.organizationId);
    assert.equal(result.checkpoint?.spaceId, tenant.spaceId);
    assert.equal(writes.length, 1);
    const snapshotId = `${FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID}:${result.transactions[0]?.transactionId}`;
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "projection-runner-tenant",
      ...tenant
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "projection-runner-tenant",
      datasetId: "ontology-projection",
      limit: 1,
      ...tenant
    });

    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:ontology_projection:${snapshotId}`
    ]);
    assert.equal(activeViews[0]?.organizationId, tenant.organizationId);
    assert.equal(activeViews[0]?.spaceId, tenant.spaceId);
    assert.equal(activeViews[0]?.payload.transactionId, snapshotId);
  });

  it("derives ontology projection operations only from published draft transactions", () => {
    const published = publishedObjectType("draft-tx", "Part", "Part");
    const operation = foundryConfigOntologyDefinitionProjectionOperationFromTransaction({
      namespace: "projection-tx",
      area: "foundry-config",
      stream: "foundry-config",
      transactionId: "tx-1",
      transactionType: "SNAPSHOT",
      payload: {
        operationKind: "foundry-config.published-draft.upsert",
        draft: published
      },
      createdAt: published.publishedAt ?? published.updatedAt
    }, { namespace: "projection-tx" });

    assert.equal(operation?.kind, "ontology-definition.projections.replace");
    assert.equal(operation?.draftId, "draft-tx");
    assert.equal(foundryConfigOntologyDefinitionProjectionOperationFromTransaction({
      namespace: "projection-tx",
      area: "foundry-config",
      stream: "foundry-config",
      transactionId: "tx-2",
      transactionType: "APPEND",
      payload: {
        operationKind: "foundry-config.audit.append"
      },
      createdAt: "2026-06-13T00:00:00.000Z"
    }), undefined);
  });

  it("requires PostgreSQL persistence for projection rebuilds", async () => {
    await assert.rejects(
      () => rebuildFoundryConfigOntologyDefinitionProjections(
        "unused-without-persistence",
        { namespace: "projection-local" }
      ),
      /PostgreSQL persistence is required for Foundry Config ontology projections/
    );
  });
});

function emptyOntologyRegistry(version: string): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version,
    summary: {
      nodeTypes: 0,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function publishedObjectType(
  draftId: string,
  id: string,
  label: string
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology_object_type",
    title: label,
    status: "published",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    createdBy: "projection-test",
    payload: {
      id,
      label,
      primaryKey: "id",
      keyProperties: ["id"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true }
      ]
    },
    notes: [],
    publishedAt: "2026-05-24T00:00:00.000Z",
    publishedBy: "projection-test",
    publishedVersion: `${draftId}-v1`
  };
}

function publishedOntologyDraft(draftId: string): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology",
    title: "Ontology change",
    status: "published",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    createdBy: "projection-test",
    payload: {},
    notes: [],
    publishedAt: "2026-05-24T00:00:00.000Z",
    publishedBy: "projection-test",
    publishedVersion: `${draftId}-v1`
  };
}

function publishedRecord(
  namespace: string,
  payload: FoundryConfigDraftRecord
): PlatformPersistenceRecord<FoundryConfigDraftRecord> {
  return {
    namespace,
    area: "foundry-config",
    recordType: "published",
    recordId: `${payload.draftId}-${payload.publishedVersion ?? "imported"}`,
    payload,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt
  };
}

function persistenceRecorder(
  records: PlatformPersistenceRecord<FoundryConfigDraftRecord>[],
  batches: PlatformPersistenceWriteOperation[][]
): PlatformPersistenceService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    status(): PlatformPersistenceStatus {
      return { enabled: true, backend: "postgres", state: "ready" };
    },
    ready: async () => undefined,
    ping: unused,
    summary: unused,
    getRecord: unused,
    listRecords: async <T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> => {
      const offset = query.offset ?? 0;
      const limit = query.limit ?? records.length;
      return records
        .filter((record) => record.namespace === query.namespace)
        .filter((record) => record.area === query.area)
        .filter((record) => record.recordType === query.recordType)
        .slice(offset, offset + limit) as unknown as PlatformPersistenceRecord<T>[];
    },
    upsertRecord: unused,
    getValue: unused,
    setValue: unused,
    appendEvent: unused,
    foundryConfig: {
      getDraft: unused,
      listDrafts: unused,
      getPublishedDraft: unused,
      listPublishedDrafts: async (namespace, options) => records
        .filter((record) => record.namespace === namespace)
        .map((record) => record.payload)
        .filter((record) => record.status === "published" && (!options?.kind || record.kind === options.kind)),
      listPublishedOntologyDrafts: async (namespace) => records
        .filter((record) => record.namespace === namespace)
        .map((record) => record.payload)
        .filter((record) => record.status === "published" && (record.kind === "ontology_object_type" || record.kind === "ontology")),
      getWorkspaceLatestPublished: unused,
      listOverlayApprovals: unused,
      listOverlayApprovalsPage: unused,
      getOverlayApproval: unused
    },
    writeBatch: async (operations) => {
      batches.push(operations);
    }
  };
}

function recordProjectionWrites(
  persistence: PlatformPersistenceService,
  writes: PlatformPersistenceWriteOperation[][]
): PlatformPersistenceService {
  return {
    ...persistence,
    writeBatch: async (operations) => {
      writes.push(operations);
      await persistence.writeBatch(operations);
    }
  };
}

function requireProjectionPersistence(
  persistence: PlatformPersistenceService
): PlatformPersistenceService & PlatformProjectionBatchPersistence {
  assert.equal(typeof persistence.claimProjectionBatch, "function");
  assert.equal(typeof persistence.completeProjectionBatch, "function");
  assert.equal(typeof persistence.releaseProjectionLease, "function");
  return persistence as PlatformPersistenceService & PlatformProjectionBatchPersistence;
}
