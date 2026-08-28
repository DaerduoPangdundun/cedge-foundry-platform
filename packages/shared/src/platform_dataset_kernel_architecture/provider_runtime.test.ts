import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES,
  DATASET_KERNEL_MODULE_LINE_BUDGETS,
  DATASET_KERNEL_PROVIDER_MODULES,
  KERNEL_INTERNAL_MODULE_PREFIXES,
  PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS,
  PLATFORM_KERNEL_TEST_LINE_BUDGETS,
  PRODUCT_KERNEL_CATALOG_MEMBER_ACCESS_PATTERN,
  PRODUCT_KERNEL_CATALOG_PRIMITIVES,
  PRODUCT_KERNEL_INTERNAL_IMPORT_PATTERN,
  PRODUCT_KERNEL_INTERNAL_REFERENCES,
  PRODUCT_KERNEL_PRIMITIVES,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_IMPORT_PATTERN,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_SYMBOL_PATTERN,
  PRODUCT_SURFACE_ROOTS,
  PROVIDER_INTERNAL_UTILS,
  PROVIDER_RUNTIME_PRIMITIVES,
  READ_MODEL_EXPORTS_BY_PROVIDER,
  SHARED_KERNEL_INTERNAL_IMPORT_PATTERN,
  WRITE_PROJECTION_SCHEMA_GOVERNANCE_BY_PROVIDER_MODULE,
  existsSync,
  join,
  readFileSync,
  readdirSync,
  relative,
  sourceFiles,
  sourceLineCount,
  storageKernelCatalogArchitectureSources
} from "./_architecture_helpers.js";

describe("platform dataset kernel provider runtime architecture", () => {
  it("keeps provider modules on the unified DatasetKernel runtime envelope", () => {
    const violations: string[] = [];
    for (const fileName of DATASET_KERNEL_PROVIDER_MODULES) {
      const source = readFileSync(join(process.cwd(), "packages", "shared", "src", fileName), "utf8");
      for (const primitive of PROVIDER_RUNTIME_PRIMITIVES) {
        const pattern = new RegExp(`\\b${primitive}\\s*\\(`);
        if (pattern.test(source)) {
          violations.push(`${fileName} calls ${primitive}; use platform_dataset_kernel_runtime instead`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps provider modules off internal DatasetKernel utility helpers", () => {
    const violations: string[] = [];
    for (const fileName of DATASET_KERNEL_PROVIDER_MODULES) {
      const source = readFileSync(join(process.cwd(), "packages", "shared", "src", fileName), "utf8");
      for (const utility of PROVIDER_INTERNAL_UTILS) {
        if (source.includes(utility)) {
          violations.push(`${fileName} references ${utility}; use DatasetKernel runtime composition helpers instead`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps kernel catalog derivation on the shared catalog primitive", () => {
    const datasetRegistry = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_registry.ts"),
      "utf8"
    );
    const mirrorRegistry = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_registry.ts"),
      "utf8"
    );

    assert.match(datasetRegistry, /platformKernelCatalogCoverage\(/);
    assert.match(mirrorRegistry, /platformKernelCatalogCoverage\(/);
    assert.match(datasetRegistry, /platformKernelCatalogCapabilitySummaries\(/);
    assert.match(mirrorRegistry, /platformKernelCatalogCapabilitySummaries\(/);
    assert.doesNotMatch(datasetRegistry, /function platformDatasetKernelCatalogCoverage/);
    assert.doesNotMatch(mirrorRegistry, /function platformMirrorKernelCatalogCoverage/);
    assert.doesNotMatch(datasetRegistry, /capabilities:\s*PLATFORM_DATASET_KERNEL_PROVIDER_CAPABILITIES\.map/);
    assert.doesNotMatch(mirrorRegistry, /capabilities:\s*PLATFORM_MIRROR_KERNEL_PROVIDER_CAPABILITIES\.map/);
  });

  it("keeps StorageKernel catalog member summaries projected from the kernel facade", () => {
    const storageCatalog = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_catalog.ts"),
      "utf8"
    );
    const storageCatalogProjection = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel_catalog_projection.ts"),
      "utf8"
    );

    assert.match(storageCatalog, /catalogCount:\s*kernel\.members\.length/);
    assert.match(storageCatalog, /providerCount\s*=\s*Object\.keys\(kernel\.providerIndex\)\.length/);
    assert.match(storageCatalog, /platformStorageKernelCatalogCapabilityCount\(kernel\)/);
    assert.match(storageCatalogProjection, /kernel\.members\.map/);
    assert.match(storageCatalogProjection, /kernel\.memberIndex\[member\]/);
    assert.match(storageCatalogProjection, /platformStorageKernelCatalogSummary/);
    assert.doesNotMatch(storageCatalog, /catalogCount:\s*2/);
    assert.doesNotMatch(storageCatalog, /providerCount\s*=\s*dataset\.providerCount\s*\+\s*mirror\.providerCount/);
    assert.doesNotMatch(storageCatalog, /capabilityCount\s*=\s*dataset\.capabilityCount\s*\+\s*mirror\.capabilityCount/);
    assert.doesNotMatch(storageCatalog, /return\s+\[\{\s*id:\s*"platform_storage_kernel_catalog\.dataset"/);
  });

  it("keeps provider transaction and row-event primitives on runtime builders", () => {
    const projectResources = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_project_resources.ts"),
      "utf8"
    );
    const dataConnection = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_data_connection.ts"),
      "utf8"
    );
    const runtimeSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_runtime.ts"),
      "utf8"
    );

    assert.match(runtimeSource, /PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS/);
    assert.match(runtimeSource, /tableId:\s*PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS\.dataset_transaction/);
    assert.match(runtimeSource, /tableId:\s*PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS\.row_event/);
    assert.match(runtimeSource, /recordId:\s*platformDatasetKernelPrimitiveRecordId\("dataset_transaction"/);
    assert.match(runtimeSource, /recordId:\s*platformDatasetKernelPrimitiveRecordId\("row_event"/);
    assert.doesNotMatch(projectResources, /PLATFORM_DATASET_KERNEL_VERSION/);
    assert.doesNotMatch(projectResources, /PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS/);
    assert.doesNotMatch(dataConnection, /PLATFORM_DATASET_KERNEL_VERSION/);
    assert.doesNotMatch(dataConnection, /PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS/);
    assert.doesNotMatch(dataConnection, /kernelVersion:\s*PLATFORM_DATASET_KERNEL_VERSION/);
  });

  it("keeps provider active-view primitives on the runtime builder", () => {
    const activeViewProviders = [
      "platform_dataset_kernel_asset_graph.ts",
      "platform_dataset_kernel_data_connection.ts",
      "platform_dataset_kernel_execution_history.ts",
      "platform_dataset_kernel_metadata.ts",
      "platform_dataset_kernel_ontology_projection.ts",
      "platform_dataset_kernel_project_resources.ts",
      "platform_dataset_kernel_workflow_lineage.ts"
    ];
    const runtimeSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_runtime.ts"),
      "utf8"
    );
    assert.match(runtimeSource, /export function platformDatasetKernelActiveView/);

    const violations: string[] = [];
    for (const fileName of activeViewProviders) {
      const source = readFileSync(join(process.cwd(), "packages", "shared", "src", fileName), "utf8");
      if (!/platformDatasetKernelActiveView\(/.test(source)) {
        violations.push(`${fileName} builds active views without the DatasetKernel runtime builder`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps provider schema-governance primitives on the runtime builder", () => {
    const dataConnectionSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_data_connection.ts"),
      "utf8"
    );
    const projectResourcesSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_project_resources.ts"),
      "utf8"
    );
    const assetGraphSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_asset_graph.ts"),
      "utf8"
    );
    const executionHistorySource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_execution_history.ts"),
      "utf8"
    );
    const workflowLineageSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_workflow_lineage.ts"),
      "utf8"
    );
    const ontologyProjectionSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_ontology_projection.ts"),
      "utf8"
    );
    const metadataSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const runtimeSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_runtime.ts"),
      "utf8"
    );

    assert.match(runtimeSource, /export function platformDatasetKernelSchemaGovernance/);
    assert.match(dataConnectionSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(projectResourcesSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(projectResourcesSource, /platformDatasetKernelSchemaGovernanceFromProjectResourceFiles/);
    assert.match(assetGraphSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(assetGraphSource, /platformDatasetKernelSchemaGovernanceFromAssetGraphSnapshot/);
    assert.match(executionHistorySource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(executionHistorySource, /platformDatasetKernelSchemaGovernanceFromLogicRun/);
    assert.match(executionHistorySource, /platformDatasetKernelSchemaGovernanceFromLogicEvalRun/);
    assert.match(executionHistorySource, /platformDatasetKernelSchemaGovernanceFromAgentRun/);
    assert.match(workflowLineageSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(workflowLineageSource, /platformDatasetKernelSchemaGovernanceFromWorkflowLineageRelationships/);
    assert.match(ontologyProjectionSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(ontologyProjectionSource, /platformDatasetKernelSchemaGovernanceFromOntologyProjectionRebuild/);
    assert.match(metadataSource, /platformDatasetKernelSchemaGovernance\(/);
    assert.match(metadataSource, /platformDatasetKernelSchemaGovernanceFromObjectIndexSnapshot/);
    assert.match(metadataSource, /platformDatasetKernelSchemaGovernanceFromGlobalSearchSnapshot/);
  });

  it("keeps write projections on schema-governance contracts", () => {
    for (const [fileName, expectedFunctions] of Object.entries(WRITE_PROJECTION_SCHEMA_GOVERNANCE_BY_PROVIDER_MODULE)) {
      const source = readFileSync(join(process.cwd(), "packages", "shared", "src", fileName), "utf8");
      const writeProjectionFunctions = Array.from(source.matchAll(
        /export function (platformDatasetKernelWriteProjection\w+)/g
      )).map((match) => match[1]).sort();

      assert.deepEqual(writeProjectionFunctions, [...expectedFunctions].sort(), `${fileName} write-projection matrix`);
      for (const functionName of expectedFunctions) {
        const body = exportedFunctionSource(source, functionName);
        assert.match(body, /\bschemaGovernance\b/, `${functionName} must derive or forward schema governance`);
        assert.match(
          body,
          /platformDatasetKernelTransactionProjectionPlan\([\s\S]*schemaGovernance/,
          `${functionName} must attach schema governance to the projection plan`
        );
        assert.match(
          body,
          /platformDatasetKernelTransactionFromProvider\([\s\S]*schemaGovernance/,
          `${functionName} must attach schema governance to the dataset transaction`
        );
      }
    }
  });

  it("keeps write projections on lineage contracts", () => {
    for (const [fileName, expectedFunctions] of Object.entries(WRITE_PROJECTION_SCHEMA_GOVERNANCE_BY_PROVIDER_MODULE)) {
      const source = readFileSync(join(process.cwd(), "packages", "shared", "src", fileName), "utf8");
      for (const functionName of expectedFunctions) {
        const body = exportedFunctionSource(source, functionName);
        assert.match(body, /platformDatasetKernelTransactionProjectionPlan\(/);
        if (functionName === "platformDatasetKernelWriteProjectionFromDataConnectionMirror") {
          assert.match(body, /\browEvents\b/);
          assert.doesNotMatch(body, /lineage:\s*\{/);
          continue;
        }
        assert.match(
          body,
          /platformDatasetKernelTransactionProjectionPlan\([\s\S]*lineage:/,
          `${functionName} must attach lineage to the projection plan`
        );
      }
    }
  });

  it("keeps metadata read-model aggregation on runtime composition helpers", () => {
    const metadataSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const projectResourcesSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_project_resources.ts"),
      "utf8"
    );

    assert.match(metadataSource, /platformDatasetKernelLineageReadModelFromKernelMetadata/);
    assert.doesNotMatch(metadataSource, /platformDatasetKernelLineageReadModelFromProvider/);
    assert.match(projectResourcesSource, /platformDatasetKernelLineageReadModelFromKernelMetadata/);
    assert.doesNotMatch(projectResourcesSource, /platformDatasetKernelLineageFromProjectResourceFileBranchMetadata/);
    assert.doesNotMatch(projectResourcesSource, /platformDatasetKernelLineageReadModelFromProvider/);
  });

  it("keeps row-event lineage aggregation on runtime composition helpers", () => {
    const dataConnectionSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_data_connection.ts"),
      "utf8"
    );
    const runtimeSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_runtime.ts"),
      "utf8"
    );

    assert.match(runtimeSource, /export function platformDatasetKernelLineageFromRowEvents/);
    assert.match(dataConnectionSource, /platformDatasetKernelLineageFromRowEvents/);
    assert.doesNotMatch(dataConnectionSource, /export function platformDatasetKernelLineageFromRowEvents/);
    assert.doesNotMatch(dataConnectionSource, /uniqueDatasetRefs/);
    assert.doesNotMatch(dataConnectionSource, /uniqueStrings/);
  });

  it("keeps dataset-scoped active-view lineage on runtime composition helpers", () => {
    const dataConnectionSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_data_connection.ts"),
      "utf8"
    );
    const assetGraphSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_asset_graph.ts"),
      "utf8"
    );
    const projectResourcesSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_project_resources.ts"),
      "utf8"
    );
    const executionHistorySource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_execution_history.ts"),
      "utf8"
    );
    const metadataSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const workflowLineageSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_workflow_lineage.ts"),
      "utf8"
    );
    const runtimeSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_runtime.ts"),
      "utf8"
    );

    assert.match(runtimeSource, /export function platformDatasetKernelLineageFromDataset/);
    assert.match(assetGraphSource, /platformDatasetKernelLineageFromDataset/);
    assert.match(dataConnectionSource, /platformDatasetKernelLineageFromDataset/);
    assert.match(projectResourcesSource, /platformDatasetKernelLineageFromDataset/);
    assert.match(executionHistorySource, /platformDatasetKernelLineageFromDataset/);
    assert.match(metadataSource, /platformDatasetKernelLineageFromDataset/);
    assert.match(workflowLineageSource, /platformDatasetKernelLineageFromDataset/);
    assert.doesNotMatch(assetGraphSource, /downstream:\s*\[dataset\]/);
    assert.doesNotMatch(assetGraphSource, /uniqueSourceRefs/);
    assert.doesNotMatch(assetGraphSource, /uniqueStrings/);
    assert.doesNotMatch(dataConnectionSource, /downstream:\s*\[activeView\.dataset\]/);
    assert.doesNotMatch(dataConnectionSource, /lineage:\s*\{/);
    assert.doesNotMatch(projectResourcesSource, /downstream:\s*\[activeView\.dataset\]/);
    assert.doesNotMatch(projectResourcesSource, /downstream:\s*\[dataset\]/);
    assert.doesNotMatch(executionHistorySource, /downstream:\s*\[dataset\]/);
    assert.doesNotMatch(executionHistorySource, /uniqueSourceRefs/);
    assert.doesNotMatch(executionHistorySource, /uniqueStrings/);
    assert.doesNotMatch(metadataSource, /uniqueSourceRefs/);
    assert.doesNotMatch(workflowLineageSource, /downstream:\s*\[(activeView|options)\.dataset\]/);
    assert.doesNotMatch(workflowLineageSource, /uniqueSourceRefs/);
    assert.doesNotMatch(workflowLineageSource, /uniqueStrings/);
  });

  it("keeps product atomic writes on the DatasetKernel batch helper", () => {
    const materializationWorker = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_materialization_worker.ts"),
      "utf8"
    );
    assert.match(materializationWorker, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*terminalJobOperation[\s\S]*writeProjection[\s\S]*actor/);
    assert.match(materializationWorker, /alreadyPublishedActiveView: existingProjectionRead\.activeView/);
    assert.match(materializationWorker, /assertMaterializationWorkerDatasetKernelProjection\(claimed,\s*result\)/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const mirrorDatasetStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "storage", "mirror_dataset_store.ts"),
      "utf8"
    );
    assert.match(mirrorDatasetStore, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(mirrorDatasetStore, /uniqueEvents\.length[\s\S]*require at least one row event[\s\S]*status = 400/);
    assert.doesNotMatch(mirrorDatasetStore, /if \(!uniqueEvents\.length\) return dataConnectionMirroredDatasetRowsWriteResponse\(\[\]\)/);
    assert.doesNotMatch(mirrorDatasetStore, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(mirrorDatasetStore, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(mirrorDatasetStore, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const writebackProposalStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "writeback", "writeback_proposal_store.ts"),
      "utf8"
    );
    assert.match(writebackProposalStore, /writeProposalLifecycleBatch/);
    assert.match(writebackProposalStore, /await persistence\.writeBatch\(operations\)/);
    assert.doesNotMatch(writebackProposalStore, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.doesNotMatch(writebackProposalStore, /writeBackProposalActiveViewProposals/);
    assert.doesNotMatch(writebackProposalStore, /activeViewProposals/);
    assert.match(writebackProposalStore, /filters\.organizationId[\s\S]*proposal\.organizationId[\s\S]*filters\.spaceId[\s\S]*proposal\.spaceId/);
    assert.doesNotMatch(writebackProposalStore, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(writebackProposalStore, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(writebackProposalStore, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const syncMirrorProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "sync", "mirror_projection.ts"),
      "utf8"
    );
    assert.doesNotMatch(syncMirrorProjection, /else if \(!mirrorProjection\?\.projection\)[\s\S]*writeBatch\(operations\)/);
    assert.match(syncMirrorProjection, /commitEmptyDataConnectionMirrorRunProjectionBatches/);
    assert.match(syncMirrorProjection, /commitDataConnectionMirrorProjectionWriteBatch\([\s\S]*operations[\s\S]*mirrorProjection\.projection/);
    assert.match(syncMirrorProjection, /readPlatformDatasetKernelConfirmedActiveView/);
    assert.match(syncMirrorProjection, /alreadyPublishedActiveView \? \[\] : operations/);
    assert.match(syncMirrorProjection, /alreadyPublishedActiveView/);
    assert.doesNotMatch(syncMirrorProjection, /dataConnectionMirrorProjectionDatasetKernelAlreadyPublished/);
    assert.doesNotMatch(syncMirrorProjection, /if \(datasetKernelAlreadyPublished\)[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(syncMirrorProjection, /writeBatch\(operations\)/);
    assert.doesNotMatch(syncMirrorProjection, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(syncMirrorProjection, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(syncMirrorProjection, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const objectIndex = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.ts"),
      "utf8"
    );
    assert.match(objectIndex, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const agentRunStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agent_run_store.ts"),
      "utf8"
    );
    assert.match(agentRunStore, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*agent-run\.upsert[\s\S]*event\.append[\s\S]*writeProjection[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(agentRunStore, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(agentRunStore, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(agentRunStore, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const foundryConfigProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config.ts"),
      "utf8"
    );
    assert.match(foundryConfigProjection, /const operations = \[[\s\S]*projectionOperations[\s\S]*foundryConfigAuditEventOperation/);
    assert.match(foundryConfigProjection, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(foundryConfigProjection, /writeProjection\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /replaceOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /projectionOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /if\s*\(\s*replaceOperations\.length\s*\)[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.doesNotMatch(foundryConfigProjection, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(foundryConfigProjection, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(foundryConfigProjection, /platformDatasetKernelProjectionLedgerWriteOperations\b/);
    const foundryConfigImportWrites = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config_overlay_import_writes.ts"),
      "utf8"
    );
    assert.match(foundryConfigImportWrites, /platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild/);
    assert.match(foundryConfigImportWrites, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*importOperations[\s\S]*writeProjection[\s\S]*actor: importedBy/);
    assert.doesNotMatch(foundryConfigImportWrites, /writeBatch\(importOperations\)/);

    const foundryConfigProjectionRunner = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config_ontology_projection_runner.ts"),
      "utf8"
    );
    assert.match(foundryConfigProjectionRunner, /platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild\(/);
    assert.match(foundryConfigProjectionRunner, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*operations[\s\S]*writeProjection[\s\S]*confirmActiveView:\s*false/);
    assert.match(foundryConfigProjectionRunner, /const tenant = platformTenantScope\(options\)/);
    assert.match(foundryConfigProjectionRunner, /runPlatformProjectionBatch[\s\S]*\.\.\.tenant/);
    assert.match(foundryConfigProjectionRunner, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*\.\.\.tenant[\s\S]*confirmActiveView:\s*false/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /if\s*\(\s*operations\.length\s*\)/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /if\s*\(\s*!\s*operations\.length\s*\)/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /operations\.length\s*\?\s*commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /operations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /writeProjection\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(foundryConfigProjectionRunner, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const assetGraph = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph.ts"),
      "utf8"
    );
    assert.match(assetGraph, /const operations = \[platformAssetGraphSnapshotWriteOperation\(namespace, persisted\)\]/);
    assert.match(assetGraph, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const workflowLineageRelationships = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "relationships", "relationships.ts"),
      "utf8"
    );
    assert.match(workflowLineageRelationships, /const operations: PlatformPersistenceWriteOperation\[] = \[[\s\S]*workflow-lineage\.relationships\.upsert[\s\S]*event\.append/);
    assert.match(workflowLineageRelationships, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService, operations, writeProjection[\s\S]*\.\.\.tenant[\s\S]*actor/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionLedgerWriteOperations\b/);

    const projectResources = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_projects.ts"),
      "utf8"
    );
    const projectResourceHelpers = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_projects_helpers.ts"),
      "utf8"
    );
    assert.match(projectResources, /writeResourceRecordWithDatasetKernelProjection\(/);
    assert.match(projectResourceHelpers, /const operations = \[[\s\S]*resourceWriteOperations/);
    assert.match(projectResourceHelpers, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService, operations, options\.writeProjection[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(projectResources, /if \(!writeProjection\)[\s\S]*writeBatch\(operations\)/);
    assert.match(projectResources, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*project-resource-files\.compact[\s\S]*event\.append[\s\S]*writeProjection[\s\S]*\.\.\.tenant/);
    assert.match(projectResources, /resourceWriteResponse\(resource,\s*\{[\s\S]*writeProjection/);
    assert.match(projectResources, /resourceFileWriteResponse\(\{[\s\S]*files: appendedFiles[\s\S]*writeProjection/);
    for (const source of [projectResources, projectResourceHelpers]) {
      assert.doesNotMatch(source, /platformDatasetKernelProjectionPublishWriteOperations/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionLedgerWriteOperations\b/);
    }
    const projectModel = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_project_model.ts"),
      "utf8"
    );
    assert.match(projectModel, /type ResourceWriteResponseOptions =[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel/);
    assert.match(projectModel, /type ResourceFileWriteResponseOptions =[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel/);
    assert.match(projectModel, /fileCount:\s*input\.activeViewFiles\.length/);
    assert.match(projectModel, /const rowEvents = input\.activeViewFiles\.map/);

    const logicRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_runs.ts"),
      "utf8"
    );
    const logicEvalRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_eval_runs.ts"),
      "utf8"
    );
    for (const source of [logicRuns, logicEvalRuns]) {
      assert.match(source, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*event\.append[\s\S]*writeProjection[\s\S]*\.\.\.tenant/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionPublishWriteOperations/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionLedgerWriteOperations\b/);
    }

    const writeProposalService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "actions", "write_proposal_service.ts"),
      "utf8"
    );
    assert.match(writeProposalService, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*governed-write\.proposal\.upsert[\s\S]*activeViewProposals: actionWriteProposalActiveViewRecords/);
    assert.match(writeProposalService, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*governed-write\.execution-outbox\.upsert[\s\S]*activeViewOutbox: actionWriteOutboxActiveViewRecords/);
    assert.doesNotMatch(writeProposalService, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(writeProposalService, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(writeProposalService, /platformDatasetKernelProjectionLedgerWriteOperations\b/);
  });

  it("keeps execution-history DatasetKernel reads and writes tenant scoped", () => {
    const agentRunStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agent_run_store.ts"),
      "utf8"
    );
    const agentRunExecution = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agent_run_execution.ts"),
      "utf8"
    );
    const logicRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_runs.ts"),
      "utf8"
    );
    const logicEvalRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_eval_runs.ts"),
      "utf8"
    );
    const logicService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic.ts"),
      "utf8"
    );

    assert.match(agentRunStore, /platformTenantScope/);
    assert.match(agentRunStore, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(agentRunStore, /platformDatasetKernelProjectionPublishWriteOperations/);

    for (const source of [logicRuns, logicEvalRuns]) {
      assert.match(source, /platformTenantScope/);
      assert.match(source, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*\.\.\.tenant/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionPublishWriteOperations/);
    }

    for (const source of [agentRunStore, logicRuns]) {
      assert.match(source, /planPlatformDatasetKernelGovernedActiveViewRead\([\s\S]*\.\.\.tenant/);
      assert.match(source, /executePlatformDatasetKernelReadPlan/);
      assert.match(source, /executionHistoryDatasetKernelReadDiagnostic/);
      assert.doesNotMatch(source, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    }

    assert.match(agentRunStore, /return \(await runHistoryKernelRead\(agentId, filters\)\)\?\.activeView/);

    assert.match(agentRunExecution, /saveRun\(run,\s*platformTenantScope\(request\)\)/);
    assert.match(logicService, /persistLogicRun\([\s\S]*platformTenantScope\(request\)/);
    assert.match(logicService, /persistLogicEvalRun\([\s\S]*tenant/);
  });

  it("keeps projection publish active-view envelopes on the DatasetKernel writer", () => {
    const projectionWriter = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_writer.ts"),
      "utf8"
    );
    const publishResultSurfaces = [
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config.ts"),
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.ts"),
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "relationships", "relationships.ts")
    ];

    assert.match(projectionWriter, /platformDatasetKernelProjectionResultWithActiveView/);
    for (const file of publishResultSurfaces) {
      const source = readFileSync(file, "utf8");
      assert.match(source, /platformDatasetKernelProjectionResultWithActiveView/);
      assert.doesNotMatch(source, /projectionLedger\.activeView\s*\?\s*\{\s*activeView/);
      assert.doesNotMatch(source, /result\.activeView\s*\?\s*\{\s*activeView/);
    }
  });

  it("keeps read-only Asset Graph snapshots off DatasetKernel write projections", () => {
    const assetGraphService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph_service.ts"),
      "utf8"
    );
    const assetGraphVisibility = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "assets", "platform_asset_graph_visibility.ts"),
      "utf8"
    );
    const runtimeServices = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "runtime", "platform_runtime_services.ts"),
      "utf8"
    );

    assert.doesNotMatch(assetGraphService, /platformDatasetKernelWriteProjectionFromAssetGraphSnapshot/);
    assert.doesNotMatch(assetGraphVisibility, /platformDatasetKernelWriteProjectionFromAssetGraphSnapshot/);
    assert.doesNotMatch(assetGraphVisibility, /visibleWriteProjection/);
    assert.doesNotMatch(runtimeServices, /PlatformAssetGraphSnapshotResponse[\s\S]{0,260}writeProjection/);
  });

  it("keeps Asset Graph read-surface metadata on DatasetKernel", () => {
    const assetGraphProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_asset_graph.ts"),
      "utf8"
    );
    const assetGraphRuntime = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph.ts"),
      "utf8"
    );
    const assetGraphBuilder = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph_builder.ts"),
      "utf8"
    );
    const assetGraphQuery = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "assets", "platform_asset_graph_query.ts"),
      "utf8"
    );
    const assetGraphLineage = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "assets", "platform_asset_graph_lineage.ts"),
      "utf8"
    );
    const assetGraphVisibility = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "assets", "platform_asset_graph_visibility.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "platform",
      "assets",
      "platform_asset_graph_storage.ts"
    );

    assert.match(assetGraphProvider, /platformDatasetKernelAssetGraphStorageMetadata/);
    assert.match(assetGraphProvider, /platformDatasetKernelAssetGraphWithActiveView/);
    assert.match(assetGraphProvider, /platformStorageKernelReadSurfaceContract/);
    for (const source of [assetGraphRuntime, assetGraphQuery, assetGraphLineage, assetGraphVisibility]) {
      assert.match(source, /platformDatasetKernelAssetGraphWithActiveView/);
      assert.doesNotMatch(source, /storage:\s*\{\s*\.\.\.[^}]+,\s*activeView\s*\}/);
      assert.doesNotMatch(source, /kernel:\s*activeView\s*\?\s*\{\s*\.\.\.kernel,\s*activeView\s*\}/);
      assert.doesNotMatch(source, /\.\.\.\(activeView\s*\?\s*\{\s*activeView\s*\}/);
    }
    for (const source of [assetGraphRuntime, assetGraphBuilder, assetGraphQuery, assetGraphLineage]) {
      assert.match(source, /platformDatasetKernelAssetGraphStorageMetadata as assetGraphStorageMetadata/);
      assert.doesNotMatch(source, /platform_asset_graph_storage\.js/);
    }
    assert.equal(existsSync(productStorageHelper), false);
  });

  it("keeps Project Resource File read-surface metadata on DatasetKernel", () => {
    const projectResourceProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_project_resources.ts"),
      "utf8"
    );
    const projectModel = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_project_model.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "platform",
      "projects",
      "platform_project_storage.ts"
    );

    assert.match(projectResourceProvider, /platformDatasetKernelProjectResourceFileStorageMetadata/);
    assert.match(projectResourceProvider, /platformDatasetKernelProjectResourceFileWithActiveView/);
    assert.match(projectResourceProvider, /platformStorageKernelReadSurfaceContract/);
    assert.match(projectModel, /platformDatasetKernelProjectResourceFileStorageMetadata as projectResourceFileStorageMetadata/);
    assert.match(projectModel, /platformDatasetKernelProjectResourceFileWithActiveView/);
    assert.doesNotMatch(projectModel, /kernel:\s*activeView\s*===\s*kernel\.activeView/);
    assert.doesNotMatch(projectModel, /\.\.\.\(input\.activeView\s*\?\s*\{\s*activeView/);
    assert.doesNotMatch(projectModel, /platform_project_storage\.js/);
    assert.equal(existsSync(productStorageHelper), false);
  });

  it("keeps Workflow Lineage read-surface metadata on DatasetKernel", () => {
    const workflowLineageProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_workflow_lineage.ts"),
      "utf8"
    );
    const workflowLineageService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "workflow_lineage_service.ts"),
      "utf8"
    );
    const workflowLineageBuilder = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "builder", "workflow_lineage_builder.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "workflow_lineage",
      "workflow_lineage_storage.ts"
    );

    assert.match(workflowLineageProvider, /platformDatasetKernelWorkflowLineageStorageMetadata/);
    assert.match(workflowLineageProvider, /platformDatasetKernelWorkflowLineageWithActiveView/);
    assert.match(workflowLineageProvider, /platformStorageKernelReadSurfaceContract/);
    assert.match(workflowLineageService, /platformDatasetKernelWorkflowLineageWithActiveView/);
    assert.doesNotMatch(workflowLineageService, /activeView\s*\?\s*\{\s*\.\.\.kernel,\s*activeView/);
    assert.doesNotMatch(workflowLineageService, /\.\.\.\(activeView\s*\?\s*\{\s*activeView/);
    for (const source of [workflowLineageService, workflowLineageBuilder]) {
      assert.match(source, /platformDatasetKernelWorkflowLineageStorageMetadata as workflowLineageStorageMetadata/);
      assert.doesNotMatch(source, /workflow_lineage_storage\.js/);
    }
    assert.equal(existsSync(productStorageHelper), false);
  });

  it("keeps Object Query read-surface metadata on DatasetKernel", () => {
    const metadataProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const objectQuery = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_query.ts"),
      "utf8"
    );
    const objectIndex = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.ts"),
      "utf8"
    );

    assert.match(metadataProvider, /platformDatasetKernelObjectQueryStorageMetadata/);
    assert.match(metadataProvider, /platformDatasetKernelObjectQueryWithActiveView/);
    assert.match(metadataProvider, /platformStorageKernelReadSurfaceContract/);
    assert.match(objectQuery, /platformDatasetKernelObjectQueryStorageMetadata as platformObjectQueryStorageMetadata/);
    assert.match(objectIndex, /platformDatasetKernelObjectQueryStorageMetadata as platformObjectQueryStorageMetadata/);
    assert.match(objectIndex, /platformDatasetKernelObjectQueryWithActiveView/);
    assert.doesNotMatch(objectQuery, /platformStorageKernelReadSurfaceContract/);
    assert.doesNotMatch(objectQuery, /surfaceId:\s*"object-query\.results"/);
    assert.doesNotMatch(objectIndex, /platformStorageKernelReadSurfaceContract/);
    assert.doesNotMatch(objectIndex, /\.\.\.\(activeView\s*\?\s*\{\s*activeView/);
  });

  it("keeps Platform Application read-surface metadata on DatasetKernel", () => {
    const metadataProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const applicationRegistry = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "applications", "platform_applications.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "platform",
      "applications",
      "platform_application_storage.ts"
    );

    assert.match(metadataProvider, /platformDatasetKernelApplicationStorageMetadata/);
    assert.match(metadataProvider, /surfaceId:\s*"platform-applications\.catalog"/);
    assert.match(metadataProvider, /readerId:\s*"platform-applications\.list"/);
    assert.match(metadataProvider, /surfaceId:\s*"platform-applications\.detail"/);
    assert.match(metadataProvider, /readerId:\s*"platform-applications\.get"/);
    assert.match(applicationRegistry, /platformDatasetKernelApplicationStorageMetadata as platformApplicationStorageMetadata/);
    assert.doesNotMatch(applicationRegistry, /platform_application_storage\.js/);
    assert.doesNotMatch(applicationRegistry, /platformStorageKernelReadSurfaceContract/);
    assert.equal(existsSync(productStorageHelper), false);
  });

  it("keeps Vector Store read-surface metadata on DatasetKernel", () => {
    const metadataProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const vectorStoreService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "vector-store", "platform_vector_store.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "platform",
      "vector-store",
      "platform_vector_store_storage.ts"
    );

    assert.match(metadataProvider, /platformDatasetKernelVectorStoreStorageMetadata/);
    assert.match(metadataProvider, /surfaceId:\s*"vector-store\.search"/);
    assert.match(metadataProvider, /readerId:\s*"platform-vector-store\.search"/);
    assert.match(vectorStoreService, /platformDatasetKernelVectorStoreStorageMetadata as vectorStoreStorageMetadata/);
    assert.doesNotMatch(vectorStoreService, /platform_vector_store_storage\.js/);
    assert.doesNotMatch(vectorStoreService, /platformStorageKernelReadSurfaceContract/);
    assert.equal(existsSync(productStorageHelper), false);
  });

  it("keeps Ontology read-surface metadata on DatasetKernel", () => {
    const ontologyProvider = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_ontology_projection.ts"),
      "utf8"
    );
    const registryRouteModel = readFileSync(
      join(process.cwd(), "apps", "api", "src", "ontology", "registry", "registry_route_model.ts"),
      "utf8"
    );
    const productStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "ontology",
      "registry",
      "ontology_registry_storage.ts"
    );

    assert.match(ontologyProvider, /platformDatasetKernelOntologyStorageMetadata/);
    assert.match(ontologyProvider, /platformDatasetKernelOntologyWithActiveView/);
    assert.match(ontologyProvider, /platformStorageKernelReadSurfaceContract/);
    assert.match(registryRouteModel, /platformDatasetKernelOntologyStorageMetadata as ontologyStorageMetadata/);
    assert.match(registryRouteModel, /platformDatasetKernelOntologyWithActiveView/);
    assert.doesNotMatch(registryRouteModel, /ontologyKernelWithActiveView/);
    assert.doesNotMatch(registryRouteModel, /\.\.\.kernel,\s*activeView/);
    assert.doesNotMatch(registryRouteModel, /\.\.\.\(options\.activeView\s*\?\s*\{\s*activeView/);
    assert.doesNotMatch(registryRouteModel, /ontology_registry_storage\.js/);
    assert.equal(existsSync(productStorageHelper), false);
  });
});

function exportedFunctionSource(source: string, functionName: string): string {
  const start = source.indexOf(`export function ${functionName}`);
  assert.notEqual(start, -1, `${functionName} export missing`);
  const nextExport = source.indexOf("\nexport function ", start + 1);
  return nextExport === -1 ? source.slice(start) : source.slice(start, nextExport);
}
