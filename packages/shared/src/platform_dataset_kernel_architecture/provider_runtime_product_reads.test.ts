import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  join,
  relative,
  readdirSync,
  readFileSync,
  sourceLineCount
} from "./_architecture_helpers.js";

describe("platform dataset kernel provider runtime product reads", () => {
  it("keeps projection publish receipt APIs behind the DatasetKernel gateway", () => {
    const allowedFiles = new Set([
      "apps/api/src/core/persistence/platform_dataset_kernel_commit_gateway.ts",
      "apps/api/src/core/persistence/platform_dataset_kernel_projection_writer.ts",
      "apps/api/src/core/persistence/platform_dataset_kernel_projection_test_support.ts"
    ]);
    const violations: string[] = [];
    for (const file of productionSourceFiles(join(process.cwd(), "apps", "api", "src"))) {
      const relativeFile = relative(process.cwd(), file).replace(/\\/g, "/");
      if (allowedFiles.has(relativeFile)) continue;
      const source = readFileSync(file, "utf8");
      if (/platformDatasetKernelProjectionPublish(ResultFromActiveView|WriteOperations)|publishPlatformDatasetKernelProjection(?:Once)?\(/.test(source)) {
        violations.push(relativeFile);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("limits skipped active-view confirmation to asynchronous projection drains", () => {
    const allowedFiles = new Set([
      "apps/api/src/data_connection/sync/mirror_projection.ts",
      "apps/api/src/platform/foundry-config/foundry_config_ontology_projection_runner.ts",
      "apps/api/src/workflow_lineage/relationships/relationships.ts"
    ]);
    const violations: string[] = [];
    for (const file of productionSourceFiles(join(process.cwd(), "apps", "api", "src"))) {
      const relativeFile = relative(process.cwd(), file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      if (/confirmActiveView:\s*false/.test(source) && !allowedFiles.has(relativeFile)) {
        violations.push(relativeFile);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("keeps product DatasetKernel reads behind read plans", () => {
    const commitConfirmationFiles = new Set([
      "apps/api/src/data_connection/sync/mirror_projection.ts"
    ]);
    const violations: string[] = [];
    for (const file of productRuntimeSourceFiles()) {
      const relativeFile = relative(process.cwd(), file).replace(/\\/g, "/");
      if (commitConfirmationFiles.has(relativeFile)) continue;
      const source = readFileSync(file, "utf8");
      if (
        /platform_dataset_kernel_(?:projection_reader|active_view_reader|projection_ledger_reader|primitive_reader)\.js/.test(source)
      ) {
        violations.push(relativeFile);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("keeps product active-view reads on the DatasetKernel active-view reader", () => {
    const appendAndConfirmSurfaces: string[] = [];

    for (const file of appendAndConfirmSurfaces) {
      const source = readFileSync(file, "utf8");
      assert.match(source, /publishPlatformDatasetKernelProjection(?:Once)?/);
      assert.doesNotMatch(source, /appendPlatformDatasetKernelProjectionLedgerEntry(?:Once)?AndReadActiveView/);
      assert.doesNotMatch(source, /platformDatasetKernelProjectionLedgerTransaction\b/);
      assert.doesNotMatch(source, /publishPlatformDatasetKernelProjection(?:Once)?\([\s\S]{0,260}createdAt:/);
      assert.doesNotMatch(source, /writeProjection\??\.transactions\[0\]\?\.committedAt/);
      assert.doesNotMatch(source, /result\.writeProjection\??\.transactions\[0\]\?\.committedAt/);
      assert.doesNotMatch(source, /response\.writeProjection\??\.transactions\[0\]\?\.committedAt/);
      assert.doesNotMatch(source, /readPlatformDatasetKernelConfirmedActiveView/);
      assert.doesNotMatch(source, /listPlatformDatasetKernelActiveViewRecords/);
    }
    const objectIndex = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.ts"),
      "utf8"
    );
    assert.match(objectIndex, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(objectIndex, /confirmedObjectIndexProjectionPublish\(projectionLedger\)/);
    assert.match(objectIndex, /DatasetKernel projection did not publish an active view for object index rebuild/);
    assert.match(objectIndex, /DatasetKernel projection did not publish a receipt for object index rebuild/);
    assert.doesNotMatch(objectIndex, /result\.activeView \?\? writeProjection\.activeView/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(objectIndex, /platformDatasetKernelProjectionPublishReceiptFromActiveView/);
    assert.doesNotMatch(objectIndex, /result\.receipt\?\.status/);
    assert.doesNotMatch(objectIndex, /publishPlatformDatasetKernelProjection(?:Once)?/);
    assert.match(objectIndex, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*object-index\.replace[\s\S]*event\.append[\s\S]*writeProjection/);
    const foundryConfigProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config.ts"),
      "utf8"
    );
    assert.match(foundryConfigProjection, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(foundryConfigProjection, /platformDatasetKernelProjectionResultWithActiveView/);
    assert.doesNotMatch(foundryConfigProjection, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(foundryConfigProjection, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(foundryConfigProjection, /publishPlatformDatasetKernelProjection(?:Once)?/);
    assert.doesNotMatch(foundryConfigProjection, /writeProjection\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /replaceOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /projectionOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigProjection, /if\s*\(\s*replaceOperations\.length\s*\)[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(foundryConfigProjection, /const operations = \[[\s\S]*projectionOperations[\s\S]*foundryConfigAuditEventOperation/);
    assert.match(foundryConfigProjection, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection[\s\S]*\.\.\.tenant/);
    assert.match(foundryConfigProjection, /DatasetKernel ontology projection rebuild did not publish an active view/);
    assert.match(foundryConfigProjection, /DatasetKernel ontology draft publish did not publish a receipt/);
    assert.match(foundryConfigProjection, /DatasetKernel ontology draft publish did not publish an active view/);
    assert.match(foundryConfigProjection, /isOntologyDraftKind\(updated\.kind\)[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection/);
    assert.match(foundryConfigProjection, /snapshotId: `ontology-projection:\$\{draftId\}:\$\{publishedVersion\}`/);
    assert.doesNotMatch(foundryConfigProjection, /\.\.\.\(projectionLedger\.receipt \? \{ publishReceipt: projectionLedger\.receipt \} : \{\}\)/);
    assert.doesNotMatch(foundryConfigProjection, /const projectionOperation = foundryConfigOntologyDefinitionProjectionOperation\(updated, storage\);[\s\S]*await writeFoundryConfigBatch\(\[[\s\S]*projectionOperation \? \[projectionOperation\]/);
    const foundryConfigImportWrites = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config_overlay_import_writes.ts"),
      "utf8"
    );
    assert.match(foundryConfigImportWrites, /platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild/);
    assert.match(foundryConfigImportWrites, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*importOperations[\s\S]*writeProjection[\s\S]*actor: importedBy/);
    assert.match(foundryConfigImportWrites, /DatasetKernel ontology overlay import projection did not publish an active view/);
    assert.match(foundryConfigImportWrites, /publishReceipt: projectionLedger\.receipt/);
    assert.match(foundryConfigImportWrites, /activeView: projectionLedger\.activeView/);
    assert.doesNotMatch(foundryConfigImportWrites, /writeBatch\(importOperations\)/);
    const foundryConfigContract = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "foundry_config.ts"),
      "utf8"
    );
    assert.match(
      foundryConfigContract,
      /interface FoundryConfigOntologyProjectionRebuildResult[\s\S]*writeProjection: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelTransactionProjectionReadModel;/
    );
    assert.doesNotMatch(foundryConfigContract, /FoundryConfigOntologyProjectionRebuildResult[\s\S]*writeProjection\?:/);
    assert.match(
      foundryConfigContract,
      /interface FoundryConfigOntologyProjectionRebuildResult[\s\S]*publishReceipt: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelProjectionPublishReceipt;/
    );
    assert.doesNotMatch(foundryConfigContract, /FoundryConfigOntologyProjectionRebuildResult[\s\S]*publishReceipt\?:/);
    assert.match(
      foundryConfigContract,
      /interface FoundryConfigOntologyProjectionRebuildResult[\s\S]*activeView: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelActiveView;/
    );
    assert.doesNotMatch(foundryConfigContract, /FoundryConfigOntologyProjectionRebuildResult[\s\S]*activeView\?:/);
    assert.match(
      foundryConfigContract,
      /interface FoundryConfigOntologyOverlayImportSuccessResult[\s\S]*writeProjection: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: import\("\.\/platform_dataset_kernel\.js"\)\.PlatformDatasetKernelActiveView;/
    );
    const foundryConfigProjectionTests = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config_ontology_projection.test.ts"),
      "utf8"
    );
    assert.match(foundryConfigProjectionTests, /publishes empty ontology projection rebuilds through DatasetKernel/);
    assert.match(foundryConfigProjectionTests, /publishes skipped ontology projection runner batches through DatasetKernel/);
    assert.match(foundryConfigProjectionTests, /result\.writeProjection\.activeView\.rowCount,\s*0/);
    assert.match(foundryConfigProjectionTests, /const writeProjection = result\.writeProjection;[\s\S]*const publishReceipt = result\.publishReceipt;[\s\S]*const activeView = result\.activeView;[\s\S]*assert\.ok\(writeProjection\);[\s\S]*assert\.ok\(publishReceipt\);[\s\S]*assert\.ok\(activeView\);/);
    assert.match(foundryConfigProjectionTests, /activeViews\[0\]\?\.payload\.rowCount,\s*0/);
    assert.match(foundryConfigProjectionTests, /dataset-kernel:ontology_projection:\$\{snapshotId\}/);
    assert.doesNotMatch(foundryConfigProjectionTests, /publishReceipt\?\./);
    assert.doesNotMatch(foundryConfigProjectionTests, /publishReceipt\.activeView\?\./);
    const marketplace = readFileSync(
      join(process.cwd(), "apps", "api", "src", "marketplace", "marketplace.ts"),
      "utf8"
    );
    assert.match(marketplace, /platformDatasetKernelDatasetRefFromMarketplaceInstallations/);
    assert.match(marketplace, /platformDatasetKernelWriteProjectionFromMarketplaceInstallations/);
    assert.match(marketplace, /platformDatasetKernelMarketplaceStorageMetadata/);
    assert.match(marketplace, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(marketplace, /executePlatformDatasetKernelReadPlan/);
    assert.match(marketplace, /planPlatformDatasetKernelGovernedActiveViewRead/);
    assert.match(marketplace, /requireMarketplaceExperiencePersistence/);
    assert.match(marketplace, /listMarketplaceInstallationsPage/);
    assert.match(marketplace, /MarketplaceInstallationCursor/);
    assert.match(marketplace, /marketplaceTenantScope/);
    assert.match(marketplace, /const tenant = marketplaceTenantScope\(filters\)/);
    assert.match(marketplace, /listMarketplaceInstallationsPage\([\s\S]*\.\.\.tenant/);
    assert.match(marketplace, /seenCursors\.has\(cursorKey\)/);
    assert.match(marketplace, /cursor = nextCursor/);
    assert.match(marketplace, /planPlatformDatasetKernelGovernedActiveViewRead\([\s\S]*\.\.\.tenant/);
    assert.match(marketplace, /const operations = \[[\s\S]*\.\.\.extraOperations/);
    assert.match(marketplace, /kind:\s*"marketplace-installation\.upsert"/);
    assert.match(marketplace, /activeViewInstallations/);
    assert.match(marketplace, /const installingInstallation: MarketplaceInstallation = \{[\s\S]*status: "installing"/);
    assert.match(marketplace, /writeInstallations\(\s*\[installingInstallation\][\s\S]*marketplaceInstallationActiveViewWith\(installingInstallation, existingInstallations\)/);
    assert.match(marketplace, /const installationWrite = await writeInstallations\(\[installation\][\s\S]*marketplaceInstallationActiveViewWith\(installation, installations\)/);
    assert.match(marketplace, /writeInstallations\([\s\S]*tenant/);
    assert.match(marketplace, /return \{[\s\S]*installation,[\s\S]*writeProjection: installationWrite\.writeProjection,[\s\S]*publishReceipt: installationWrite\.publishReceipt,[\s\S]*activeView: installationWrite\.activeView,[\s\S]*storage: await marketplaceInstallationStorageMetadata/);
    assert.match(marketplace, /installations\.filter\(\(item\) => item\.installationId !== installation\.installationId\)/);
    assert.match(marketplace, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService,\s*operations,\s*writeProjection/);
    assert.match(marketplace, /confirmedMarketplaceInstallationProjectionPublish\(projectionLedger\)/);
    assert.match(marketplace, /DatasetKernel projection did not publish an active view for marketplace installation writes/);
    assert.match(marketplace, /DatasetKernel projection did not publish a receipt for marketplace installation writes/);
    assert.doesNotMatch(marketplace, /result\.activeView \?\? writeProjection\.activeView/);
    assert.doesNotMatch(marketplace, /platformDatasetKernelProjectionPublishReceiptFromActiveView/);
    assert.doesNotMatch(marketplace, /result\.receipt\?\.status/);
    assert.match(marketplace, /projectId:\s*normalizedFilters\.projectId/);
    assert.match(marketplace, /marketplaceInstallationStorageMetadata\("marketplace_catalog"[\s\S]*filters\)/);
    assert.match(marketplace, /marketplaceInstallationStorageMetadata\("marketplace_installations"[\s\S]*filters\)/);
    assert.match(marketplace, /marketplaceDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(marketplace, /activeView: readResult\.read\.status === "ready" \? readResult\.read\.activeView : undefined/);
    assert.match(marketplace, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService,\s*operations,\s*writeProjection,\s*\{[\s\S]*\.\.\.tenantScope/);
    assert.doesNotMatch(marketplace, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.match(marketplace, /plugin:\s*runtimePlugin/);
    assert.match(marketplace, /registrySource:\s*result\.source/);
    assert.match(marketplace, /loadedPluginIds:\s*result\.registry\.plugins\.map/);
    assert.doesNotMatch(marketplace, /await persistenceService\.writeBatch\(\[[\s\S]*marketplaceInstallationOperation/);
    assert.doesNotMatch(marketplace, /marketplaceInstallationOperation/);
    assert.doesNotMatch(marketplace, /listPlatformDatasetKernelGovernedRowEventsViaPlan/);
    assert.doesNotMatch(marketplace, /marketplaceInstallationsFromRowEvents|marketplaceInstallationFromRowEvent/);
    assert.doesNotMatch(marketplace, /platform_dataset_kernel_projection_reader\.js/);
    const marketplaceContract = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "marketplace.ts"),
      "utf8"
    );
    assert.match(
      marketplaceContract,
      /interface MarketplaceInstallationResponse[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: PlatformDatasetKernelActiveView;/
    );
    assert.match(marketplaceContract, /interface MarketplaceDatasetKernelReadDiagnostic/);
    assert.match(marketplaceContract, /kernelRead\?: MarketplaceDatasetKernelReadDiagnostic;/);
    assert.doesNotMatch(marketplaceContract, /interface MarketplaceInstallationResponse[\s\S]*writeProjection\?:/);
    assert.doesNotMatch(marketplaceContract, /interface MarketplaceInstallationResponse[\s\S]*publishReceipt\?:/);
    const marketplaceTests = readFileSync(
      join(process.cwd(), "apps", "api", "src", "marketplace", "marketplace.test.ts"),
      "utf8"
    );
    assert.doesNotMatch(marketplaceTests, /kernelRead\?\./);
    assert.doesNotMatch(marketplaceTests, /publishReceipt\.activeView\?\./);
    const marketplaceKernel = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_marketplace.ts"),
      "utf8"
    );
    assert.match(marketplaceKernel, /platformDatasetKernelDatasetRefFromMarketplaceInstallations/);
    assert.match(marketplaceKernel, /projectId: options\.projectId \?\? marketplaceInstallationScopedProjectId\(activeViewInstallations\)/);
    assert.match(marketplaceKernel, /const activeViewInstallations = options\.activeViewInstallations \?\? options\.installations/);
    assert.match(marketplaceKernel, /rowCount: activeViewInstallations\.length/);
    assert.match(marketplaceKernel, /operation:\s*"append"/);
    assert.match(marketplaceKernel, /marketplaceRuntimePluginSourceRefs/);
    assert.match(marketplaceKernel, /marketplaceActivationDraftKernelSourceRefs/);
    assert.match(marketplaceKernel, /sourceSystem:\s*"platform_dataset_kernel"/);
    assert.match(marketplaceKernel, /dataset-kernel:\$\{kernel\.provider\}:\$\{kernel\.transactionId\}/);
    assert.match(marketplaceKernel, /foundry-config-draft-published:\$\{draft\.draftId\}:\$\{draft\.publishedVersion \?\? "unknown"\}/);
    assert.match(marketplaceKernel, /sourceSystem:\s*"platform_plugin_registry"/);
    assert.match(marketplaceKernel, /runtime-plugin:\$\{plugin\.pluginId\}/);
    assert.match(marketplaceKernel, /runtime-plugin-configured:\$\{pluginId\}/);
    assert.match(marketplaceKernel, /runtime-plugin-loaded:\$\{pluginId\}/);
    const workflowLineageRelationships = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "relationships", "relationships.ts"),
      "utf8"
    );
    assert.match(workflowLineageRelationships, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(workflowLineageRelationships, /platformDatasetKernelProjectionResultWithActiveView/);
    assert.match(workflowLineageRelationships, /publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;/);
    assert.match(workflowLineageRelationships, /activeView: PlatformDatasetKernelActiveView;/);
    assert.match(workflowLineageRelationships, /confirmedWorkflowLineageProjectionPublish\(projectionLedger\)/);
    assert.match(workflowLineageRelationships, /DatasetKernel projection did not publish an active view for workflow lineage rebuild/);
    assert.match(workflowLineageRelationships, /DatasetKernel projection did not publish a receipt for workflow lineage rebuild/);
    assert.doesNotMatch(workflowLineageRelationships, /result\.activeView \?\? writeProjection\.activeView/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionPublishReceiptFromActiveView/);
    assert.doesNotMatch(workflowLineageRelationships, /result\.receipt\?\.status/);
    assert.doesNotMatch(workflowLineageRelationships, /publishPlatformDatasetKernelProjection(?:Once)?/);
    assert.match(workflowLineageRelationships, /const operations: PlatformPersistenceWriteOperation\[] = \[[\s\S]*workflow-lineage\.relationships\.upsert[\s\S]*event\.append/);
    assert.match(workflowLineageRelationships, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService, operations, writeProjection[\s\S]*\.\.\.tenant[\s\S]*actor/);

    const actionWriteProposals = readFileSync(
      join(process.cwd(), "apps", "api", "src", "actions", "write_proposal_service.ts"),
      "utf8"
    );
    assert.match(actionWriteProposals, /const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch\(/);
    assert.match(actionWriteProposals, /DatasetKernel governed write proposal did not publish an active view/);
    assert.match(actionWriteProposals, /DatasetKernel governed write execution outbox did not publish an active view/);
    const dataConnectionWritebackProposals = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "writeback", "writeback_proposal_store.ts"),
      "utf8"
    );
    assert.match(dataConnectionWritebackProposals, /writeProposalLifecycleBatch/);
    assert.match(dataConnectionWritebackProposals, /await persistence\.writeBatch\(operations\)/);
    assert.doesNotMatch(dataConnectionWritebackProposals, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.doesNotMatch(dataConnectionWritebackProposals, /writeBackProposalActiveViewProposals/);

    const projectionWriter = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_writer.ts"),
      "utf8"
    );
    const commitGateway = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_commit_gateway.ts"),
      "utf8"
    );
    const projectionReader = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_reader.ts"),
      "utf8"
    );
    const readPlanner = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_read_planner.ts"),
      "utf8"
    );
    const readPlanRowEvents = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_read_plan_row_events.ts"),
      "utf8"
    );
    const readPlanPolicy = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_read_plan_policy.ts"), "utf8");
    assert.ok(sourceLineCount(projectionWriter) <= 120);
    assert.match(projectionWriter, /platformDatasetKernelTransactionProjectionPlan/);
    assert.match(projectionWriter, /assertPlatformDatasetKernelProjectionPublishable/);
    assert.equal(/platformDatasetKernelProjectionPublishResultFromActiveView/.test(projectionWriter) && /platform_dataset_kernel_projection_receipt\.js/.test(projectionWriter), true);
    assert.match(projectionWriter, /appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView/);
    assert.match(projectionWriter, /appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView/);
    assert.match(projectionWriter, /platformDatasetKernelProjectionLedgerAtomicWriteOperations/);
    assert.doesNotMatch(projectionWriter, /export (?:async )?function [^{]+PlatformDatasetKernelTransactionProjectionReadModel\s*\|\s*undefined/);
    assert.doesNotMatch(projectionWriter, /PlatformDatasetKernelTransactionProjectionReadModel\s*\|\s*undefined/);
    assert.ok(sourceLineCount(commitGateway) <= 120);
    assert.match(commitGateway, /commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(commitGateway, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.match(commitGateway, /planPlatformDatasetKernelGovernedActiveViewRead\([\s\S]*writeProjection\.activeView\.dataset/);
    assert.match(commitGateway, /executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)/);
    assert.doesNotMatch(commitGateway, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.ok(sourceLineCount(projectionReader) <= 80);
    assert.match(projectionReader, /readPlatformDatasetKernelDatasetActiveView as readActiveViewDatasetActiveView/);
    assert.match(projectionReader, /platform_dataset_kernel_active_view_reader\.js/);
    assert.ok(sourceLineCount(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_active_view_reader.ts"), "utf8")) <= 120);
    assert.equal(/readPlatformDatasetKernelPrimitiveRuntimeInventory as readPublishPrimitiveRuntimeInventory[\s\S]*platform_dataset_kernel_publish_inventory_reader\.js/.test(projectionReader) && /platform_dataset_kernel_projection_model\.js/.test(projectionReader) && !/platform_dataset_kernel_projection_ledger\.js/.test(projectionReader), true);
    const projectionLedger = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_ledger.ts"), "utf8");
    const projectionAppendResult = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_append_result.ts"), "utf8");
    const projectionTransaction = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_transaction.ts"), "utf8");
    assert.equal(/platform_dataset_kernel_projection_append_result\.js[\s\S]*platform_dataset_kernel_projection_transaction\.js[\s\S]*platform_dataset_kernel_projection_write_operations\.js/.test(projectionLedger) && !/platform_dataset_kernel_publish_inventory_reader|platform_dataset_kernel_projection_primitive_writer|primitivePersistenceRecord|function primitiveUpdatedAt|persistenceTransactionTypeFromDatasetKernelOperation|assertPlatformDatasetKernelProjectionReady|platform_dataset_kernel_projection_publish_receipt|platformDatasetKernelProjectionPublishReceiptFromLedgerTransaction|platformDatasetKernelProjectionLedgerAtomicWriteOperations|readPlatformDatasetKernelConfirmedActiveView|listTransactions|persistenceNamespace|listPlatformDatasetKernelProjectionLedgerEntries|listPlatformDatasetKernelActiveView|readPlatformDatasetKernelActiveView|readPlatformDatasetKernelDatasetActiveView|listPlatformDatasetKernelPrimitiveRecords|readPlatformDatasetKernelPrimitiveCounts|export (async )?function (readPlatformDatasetKernelPrimitiveCounts|listPlatformDatasetKernelPrimitiveRecords|(read|list)PlatformDatasetKernelActiveView|readPlatformDatasetKernelProjectionPublishInventory|emptyPlatformDatasetKernelProjectionPublishInventory)/.test(projectionLedger) && sourceLineCount(projectionAppendResult) <= 80 && sourceLineCount(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_write_operations.ts"), "utf8")) <= 80 && sourceLineCount(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_primitive_writer.ts"), "utf8")) <= 120 && sourceLineCount(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_receipt.ts"), "utf8")) <= 120 && sourceLineCount(projectionTransaction) <= 120 && sourceLineCount(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_ledger_reader.ts"), "utf8")) <= 80, true);
    assert.doesNotMatch(projectionLedger, /export (?:async )?function [^{]+PlatformDatasetKernelTransactionProjectionReadModel\s*\|\s*undefined/);
    assert.doesNotMatch(projectionLedger, /PlatformDatasetKernelTransactionProjectionReadModel\s*\|\s*undefined/);
    assert.doesNotMatch(projectionAppendResult, /export (?:async )?function [^{]+PlatformDatasetKernelTransactionProjectionReadModel\s*\|\s*undefined/);
    assert.doesNotMatch(projectionTransaction, /PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>\s*\|\s*undefined/);
    assert.ok(sourceLineCount(readPlanner) <= 120);
    assert.match(readPlanner, /(?=[\s\S]*platform_dataset_kernel_read_plan)(?=[\s\S]*platform_dataset_kernel_read_plan_result)(?=[\s\S]*proofChain)(?=[\s\S]*failedProofStep)(?=[\s\S]*platform_dataset_kernel_read_plan_policy\.js)/);
    assert.match(readPlanner, /platform_dataset_kernel_read_plan_policy\.js/);
    assert.doesNotMatch(readPlanner, /status\.startsWith\("schema_"\)/);
    assert.match(readPlanner, /executePlatformDatasetKernelReadPlan/);
    assert.doesNotMatch(readPlanner, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.equal(sourceLineCount(readPlanRowEvents) <= 80 && /executePlatformDatasetKernelReadPlan/.test(readPlanRowEvents) && /platform_dataset_kernel_primitive_reader\.js/.test(readPlanRowEvents), true);
    assert.equal(sourceLineCount(readPlanPolicy) <= 120 && /platformDatasetKernelReadPlanRecommendedAction/.test(readPlanPolicy) && /refresh_materialization/.test(readPlanPolicy) && /repair_governance/.test(readPlanPolicy) && /inspect_ledger/.test(readPlanPolicy) && /platformDatasetKernelReadPlanFailedProofStep[\s\S]*schema_governance[\s\S]*lineage_contract[\s\S]*row_event[\s\S]*current_view/.test(readPlanPolicy), true);
    const governedReader = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_reader.ts"),
      "utf8"
    );
    const activeViewReader = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_active_view_reader.ts"),
      "utf8"
    );
    const primitiveReader = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_primitive_reader.ts"),
      "utf8"
    );
    const governedActiveViewReads = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_active_view_reads.ts"), "utf8");
    const governedPrimitiveReads = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_primitive_reads.ts"), "utf8");
    const governedLedgerReads = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_ledger_reads.ts"), "utf8");
    const governedReadResult = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_read_result.ts"), "utf8");
    const governedProofChecks = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_proof_checks.ts"), "utf8");
    const governedActiveViewProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_active_view_proof.ts"), "utf8");
    const governedCurrentViewProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_current_view_proof.ts"), "utf8");
    const governedGovernanceProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_governance_proof.ts"), "utf8");
    const governedLedgerProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_ledger_proof.ts"), "utf8");
    const governedRowEventProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_row_event_proof.ts"), "utf8");
    const governedSchemaProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_schema_proof.ts"), "utf8");
    const governedTransactionProof = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_transaction_proof.ts"), "utf8");
    assert.equal(sourceLineCount(governedReader) <= 220 && sourceLineCount(governedActiveViewReads) <= 40 && sourceLineCount(governedPrimitiveReads) <= 100 && sourceLineCount(governedLedgerReads) <= 60 && sourceLineCount(governedReadResult) <= 60 && sourceLineCount(governedProofChecks) <= 30 && sourceLineCount(governedActiveViewProof) <= 60 && sourceLineCount(governedCurrentViewProof) <= 180 && sourceLineCount(governedGovernanceProof) <= 80 && sourceLineCount(governedLedgerProof) <= 70 && sourceLineCount(governedRowEventProof) <= 220 && sourceLineCount(governedSchemaProof) <= 150 && sourceLineCount(governedTransactionProof) <= 90, true);
    assert.match(governedReadResult, /platform_dataset_kernel_governed_active_view_read[\s\S]*platformDatasetKernelGovernedActiveViewReadResult/);
    assert.equal(/(?=[\s\S]*readDatasetKernelGovernedActiveView)(?=[\s\S]*platform_dataset_kernel_projection_reader\.js)/.test(governedActiveViewReads) && /listPlatformDatasetKernelProjectionLedgerEntries[\s\S]*platform_dataset_kernel_projection_ledger_reader\.js[\s\S]*platformDatasetKernelGovernedLedgerTransactionId[\s\S]*transactionId: ledgerTransactionId/.test(governedLedgerReads), true);
    assert.match(governedReader, /platform_dataset_kernel_governed_proof_checks\.js/);
    assert.doesNotMatch(governedReader, /PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS|PLATFORM_DATASET_KERNEL_VERSION|function platformDatasetKernelRowEventsHave/);
    assert.match(governedGovernanceProof, /platformDatasetKernelGovernedGovernanceProofStatus[\s\S]*platformDatasetKernelSchemaGovernanceHasPrimitiveIdentity[\s\S]*platformDatasetKernelLineageContractHasPrimitiveIdentity/);
    assert.match(governedLedgerProof, /(?=[\s\S]*platformDatasetKernelGovernedLedgerProofStatus)(?=[\s\S]*platformDatasetKernelProjectionLedgerMatchesPrimitives)(?=[\s\S]*missing_projection_ledger)(?=[\s\S]*projection_ledger_mismatch)/);
    assert.match(governedProofChecks, /platform_dataset_kernel_governed_active_view_proof\.js[\s\S]*platform_dataset_kernel_governed_current_view_proof\.js[\s\S]*platform_dataset_kernel_governed_governance_proof\.js[\s\S]*platform_dataset_kernel_governed_ledger_proof\.js[\s\S]*platform_dataset_kernel_governed_row_event_proof\.js[\s\S]*platform_dataset_kernel_governed_transaction_proof\.js/);
    assert.match(governedActiveViewProof, /(?=[\s\S]*platformDatasetKernelGovernedActiveViewProofStatus)(?=[\s\S]*platformDatasetKernelActiveViewHasPrimitiveIdentity)(?=[\s\S]*active_view_identity_mismatch)(?=[\s\S]*missing_dataset_transaction)/);
    assert.match(governedCurrentViewProof, /platform_dataset_kernel_governed_schema_proof\.js/);
    assert.doesNotMatch(governedProofChecks, /function platformDatasetKernelActiveViewHasPrimitiveIdentity/);
    assert.doesNotMatch(governedProofChecks, /function platformDatasetKernelTransactionHas|PLATFORM_DATASET_KERNEL_VERSION|datasetTransaction\.status !== "committed"/);
    assert.doesNotMatch(governedProofChecks, /function platformDatasetKernel(ProjectionLedgerMatchesPrimitives|ProjectionLedgerActiveViewMatchesPrimitive|GovernedRelationMismatchStatus|ActiveViewClosesTransaction|RowEventsCloseTransaction|LineageClosesTransaction)/);
    assert.doesNotMatch(governedProofChecks, /function platformDatasetKernel(RowEventsHave|SchemaGovernanceHasPrimitiveIdentity|LineageContractHasPrimitiveIdentity)/);
    assert.doesNotMatch(governedProofChecks, /function platformDatasetKernelSchema(Version|Fingerprint|ReviewState|ChangeStatus|Evidence)Closes/);
    assert.match(governedReader, /platformDatasetKernelGovernedActiveViewProofStatus/);
    assert.match(governedReader, /platformDatasetKernelGovernedLedgerProofStatus/);
    assert.match(governedReader, /platformDatasetKernelGovernedTransactionProofStatus/);
    assert.match(governedReader, /platformDatasetKernelGovernedGovernanceProofStatus/);
    assert.match(governedReader, /platformDatasetKernelGovernedRowEventProofStatus/);
    assert.match(governedReader, /platformDatasetKernelGovernedCurrentViewProofStatus/);
    assert.match(governedTransactionProof, /platformDatasetKernelGovernedTransactionProofStatus/);
    assert.match(governedTransactionProof, /platformDatasetKernelTransactionHasPrimitiveIdentity/);
    assert.match(governedTransactionProof, /datasetTransaction\.status !== "committed"/);
    assert.match(governedTransactionProof, /platformDatasetKernelTransactionHasValidTemporalCursor/);
    assert.match(governedTransactionProof, /dataset_transaction_identity_mismatch[\s\S]*dataset_transaction_not_committed[\s\S]*dataset_transaction_temporal_mismatch/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelGovernedCurrentViewProofStatus/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelProjectionLedgerActiveViewMatchesPrimitive/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelGovernedRelationMismatchStatus/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelActiveViewClosesTransaction/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelActiveViewHasContentDigest/);
    assert.match(governedSchemaProof, /platformDatasetKernelGovernedSchemaClosureStatus/);
    assert.match(governedSchemaProof, /platformDatasetKernelSchemaVersionCloses/);
    assert.match(governedSchemaProof, /platformDatasetKernelSchemaFingerprintCloses/);
    assert.match(governedSchemaProof, /platformDatasetKernelSchemaReviewStateCloses/);
    assert.match(governedSchemaProof, /platformDatasetKernelSchemaChangeStatusCloses/);
    assert.match(governedSchemaProof, /platformDatasetKernelSchemaEvidenceCloses/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHavePrimitiveIdentity/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveSourceIdentity/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHavePayloadShape/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveValidOperation/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveSchemaGovernanceIdentity/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveContentDigest/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveUniqueKeys/);
    assert.match(governedRowEventProof, /platformDatasetKernelRowEventsHaveValidTemporalCursor/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelRowEventsCloseTransaction/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelLineageClosesTransaction/);
    assert.match(governedCurrentViewProof, /platformDatasetKernelTransactionRebuildsActiveView/);
    assert.match(governedCurrentViewProof, /projection_ledger_mismatch/);
    assert.match(governedSchemaProof, /schema_digest_mismatch[\s\S]*schema_version_mismatch[\s\S]*schema_fingerprint_mismatch[\s\S]*schema_review_state_mismatch[\s\S]*schema_change_status_mismatch[\s\S]*schema_evidence_mismatch/);
    assert.match(governedCurrentViewProof, /active_view_row_count_mismatch/);
    assert.match(governedCurrentViewProof, /active_view_commit_mismatch[\s\S]*active_view_content_digest_mismatch/);
    assert.match(governedCurrentViewProof, /lineage_contract_mismatch/);
    assert.match(governedCurrentViewProof, /row_event_relation_mismatch/);
    assert.match(activeViewReader, /\["projectId",\s*\["dataset", "projectId"\]\]/);
    assert.match(activeViewReader, /\["resourceId",\s*\["dataset", "resourceId"\]\]/);
    assert.match(activeViewReader, /\["resourceType",\s*\["dataset", "resourceType"\]\]/);
    assert.match(activeViewReader, /\["objectTypeId",\s*\["dataset", "objectTypeId"\]\]/);
    assert.match(primitiveReader, /path:\s*\["dataset", "projectId"\]/);
    assert.match(primitiveReader, /path:\s*\["dataset", "resourceId"\]/);
    assert.match(primitiveReader, /path:\s*\["dataset", "resourceType"\]/);
    assert.match(primitiveReader, /path:\s*\["dataset", "objectTypeId"\]/);
    assert.match(governedGovernanceProof, /missing_schema_governance[\s\S]*schema_governance_identity_mismatch[\s\S]*lineage_contract_identity_mismatch/);
    assert.match(governedReader, /platform_dataset_kernel_governed_active_view_reads\.js[\s\S]*platform_dataset_kernel_governed_ledger_reads\.js[\s\S]*platform_dataset_kernel_governed_primitive_reads\.js[\s\S]*platform_dataset_kernel_governed_read_result\.js/);
    assert.match(governedPrimitiveReads, /readDatasetKernelDatasetTransaction[\s\S]*readDatasetKernelSchemaGovernance[\s\S]*readDatasetKernelLineageContract[\s\S]*readDatasetKernelRowEvents/);
    assert.match(governedPrimitiveReads, /"dataset_transaction"[\s\S]*"schema_governance"[\s\S]*"lineage_contract"[\s\S]*"row_event"/);
    assert.doesNotMatch(governedReader, /platform_dataset_kernel_projection_reader|listPlatformDatasetKernel(PrimitiveRecords|ProjectionLedgerEntries)|interface PlatformDatasetKernelGovernedActiveViewRead|function governedActiveViewRead|async function readDatasetKernel(DatasetTransaction|SchemaGovernance|LineageContract|RowEvents)/);
    assert.match(governedRowEventProof, /missing_row_events[\s\S]*row_event_count_mismatch[\s\S]*row_event_identity_mismatch[\s\S]*row_event_source_mismatch[\s\S]*row_event_payload_mismatch[\s\S]*row_event_operation_mismatch[\s\S]*row_event_schema_governance_mismatch[\s\S]*row_event_content_digest_mismatch[\s\S]*row_event_key_mismatch[\s\S]*row_event_temporal_mismatch/);
    assert.doesNotMatch(governedReader, /const (schemaGovernance = ledgerEntry\.payload\.writeProjection\.schemaGovernance|lineage = ledgerEntry\.payload\.lineage)/);
    const governedReadStatus = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_read_status.ts"),
      "utf8"
    );
    const governedInventoryReader = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_governed_inventory_reader.ts"), "utf8");
    const publishInventoryProjection = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_publish_inventory_projection.ts"), "utf8");
    const publishInventoryAccumulator = readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_publish_inventory_accumulator.ts"), "utf8");
    assert.match(governedReadStatus, /PlatformDatasetKernelGovernedActiveViewReadStatus/);
    assert.match(governedInventoryReader, /governedStatus: governedRead\.status/);
    assert.match(governedInventoryReader, /platformDatasetKernelReadPlanPublishAttentionReasons\(\s*governedRead\.status,\s*entry\.payload\.projectionStatus\s*\)/);
    assert.match(governedInventoryReader, /planPlatformDatasetKernelGovernedActiveViewRead/);
    assert.match(governedInventoryReader, /executePlatformDatasetKernelReadPlan/);
    assert.equal(/readPlanAction: readResult\.recommendedAction[\s\S]*readPlanFailedProofStep: readResult\.failedProofStep/.test(governedInventoryReader) && /createPlatformDatasetKernelPublishInventoryAccumulator/.test(governedInventoryReader) && /readPlanFailedProofStepCounts/.test(publishInventoryAccumulator) && /platformDatasetKernelReadPlanRepairIntentFromItem/.test(publishInventoryAccumulator) && /createPlatformDatasetKernelPublishInventoryAccumulator/.test(publishInventoryProjection), true);
    assert.doesNotMatch(governedInventoryReader, /platformDatasetKernelReadPlanRepairIntentFromItem/);
    assert.equal(/platformDatasetKernelReadPlanPublishAttentionReasons[\s\S]*projection_not_ready/.test(readPlanPolicy) && /platformDatasetKernelReadPlanAttentionReasons[\s\S]*active_view_missing[\s\S]*governed_\$\{status\}/.test(readPlanPolicy) && /platform_dataset_kernel_read_plan_repair_intent[\s\S]*platformDatasetKernelReadPlanRepairTarget[\s\S]*platformDatasetKernelReadPlanRepairPriority/.test(readPlanPolicy), true);
    assert.doesNotMatch(governedInventoryReader, /projection_not_ready/);
    assert.doesNotMatch(governedInventoryReader, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.doesNotMatch(governedInventoryReader, /readPlatformDatasetKernelGovernedDatasetActiveView/);

    const syncMirrorProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "sync", "mirror_projection.ts"),
      "utf8"
    );
    assert.match(syncMirrorProjection, /dataConnectionMirrorProjectionTenant/);
    assert.match(syncMirrorProjection, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,/);
    assert.doesNotMatch(syncMirrorProjection, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel \| undefined/);
    assert.doesNotMatch(syncMirrorProjection, /if \(!writeProjection\) return false/);
    assert.doesNotMatch(syncMirrorProjection, /mirrorProjection\?\.projection/);
    assert.match(syncMirrorProjection, /readPlatformDatasetKernelConfirmedActiveView/);
    assert.match(syncMirrorProjection, /commitDataConnectionMirrorProjectionWriteBatch\([\s\S]*operations[\s\S]*mirrorProjection\.projection/);
    assert.match(syncMirrorProjection, /alreadyPublishedActiveView \? \[\] : operations/);
    assert.doesNotMatch(syncMirrorProjection, /dataConnectionMirrorProjectionDatasetKernelAlreadyPublished/);
    assert.doesNotMatch(syncMirrorProjection, /const ledgerTransactionId = `dataset-kernel:\$\{writeProjection\.projectionPlan\.provider\}:\$\{transactionId\}`/);
    assert.doesNotMatch(syncMirrorProjection, /if \(datasetKernelAlreadyPublished\)[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(syncMirrorProjection, /else if \(!mirrorProjection\?\.projection\)[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(syncMirrorProjection, /writeBatch\(operations\)/);
    assert.match(syncMirrorProjection, /commitEmptyDataConnectionMirrorRunProjectionBatches/);
    assert.match(syncMirrorProjection, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*alreadyPublishedActiveView \? \[\] : operations[\s\S]*writeProjection[\s\S]*\.\.\.tenant[\s\S]*confirmActiveView:\s*false/);
    assert.doesNotMatch(syncMirrorProjection, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(syncMirrorProjection, /publishPlatformDatasetKernelProjectionOnce\(/);
    const foundryConfigTenantProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "foundry-config", "foundry_config.ts"),
      "utf8"
    );
    assert.match(foundryConfigTenantProjection, /foundryConfigContextTenant/);
    assert.match(foundryConfigTenantProjection, /const tenant = foundryConfigContextTenant\(context\)/);
    assert.match(foundryConfigTenantProjection, /const operations = \[[\s\S]*projectionOperations[\s\S]*foundryConfigAuditEventOperation/);
    assert.match(foundryConfigTenantProjection, /commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection,\s*\{[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(foundryConfigTenantProjection, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(foundryConfigTenantProjection, /writeProjection\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigTenantProjection, /replaceOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(foundryConfigTenantProjection, /projectionOperations\.length\s*\?[\s\S]*writeBatch\(operations\)/);
    assert.match(foundryConfigTenantProjection, /platform_dataset_kernel_commit_gateway\.js/);
    assert.doesNotMatch(foundryConfigTenantProjection, /platform_dataset_kernel_projection_reader\.js/);
    assert.doesNotMatch(foundryConfigTenantProjection, /publishPlatformDatasetKernelProjectionOnce\(/);
    const projectResources = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_projects.ts"),
      "utf8"
    );
    const projectResourceHelpers = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_projects_helpers.ts"),
      "utf8"
    );
    assert.match(projectResources, /writeResourceRecordWithDatasetKernelProjection\(/);
    assert.match(projectResourceHelpers, /writeResourceRecordWithDatasetKernelProjection[\s\S]*const operations = \[[\s\S]*resourceWriteOperations/);
    assert.match(projectResourceHelpers, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService, operations, options\.writeProjection,\s*\{[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(projectResources, /if \(!writeProjection\)[\s\S]*writeBatch\(operations\)/);
    assert.doesNotMatch(projectResources, /\.\.\.\(writeProjection \? \{ writeProjection \} : \{\}\)/);
    assert.match(projectResources, /confirmedProjectResourceFileProjectionPublish\(projectionPublish,\s*writeProjection\)/);
    assert.match(projectResourceHelpers, /platformDatasetKernelProjectionPublishReceiptFromActiveView\([\s\S]*writeProjection[\s\S]*activeView/);
    assert.match(projectResourceHelpers, /DatasetKernel projection did not publish an active view for project resource file writes/);
    assert.doesNotMatch(projectResourceHelpers, /result\.activeView \?\? writeProjection\.activeView/);
    assert.match(projectResources, /resourceWriteResponse\(resource,\s*\{[\s\S]*writeProjection/);
    assert.match(projectResources, /resourceFileWriteResponse\(\{[\s\S]*files: appendedFiles[\s\S]*writeProjection/);
    assert.match(projectResources, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService,\s*\[[\s\S]*project-resource-files\.compact[\s\S]*event\.append[\s\S]*writeProjection,\s*\{[\s\S]*\.\.\.tenant/);
    const sharedProjects = readFileSync(join(process.cwd(), "packages", "shared", "src", "projects.ts"), "utf8");
    assert.match(sharedProjects, /interface PlatformProjectResourceFileWriteResponse extends PlatformProjectResourceFileResponse[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: PlatformDatasetKernelActiveView;/);
    assert.doesNotMatch(sharedProjects, /interface PlatformProjectResourceFileWriteResponse[\s\S]*writeProjection\?:/);
    assert.match(sharedProjects, /interface PlatformProjectResourceFileCompactionResponse[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: PlatformDatasetKernelActiveView;/);
    assert.doesNotMatch(sharedProjects, /interface PlatformProjectResourceFileCompactionResponse[\s\S]*publishReceipt\?:/);
    const projectContract = readFileSync(join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_project_contract.ts"), "utf8");
    assert.match(projectContract, /appendResourceFiles\?\([\s\S]*Promise<PlatformProjectResourceFileWriteResponse>/);
    const projectResourceTests = readFileSync(join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_projects.test.ts"), "utf8");
    assert.match(projectResourceTests, /const uploadWriteProjection = upload\.writeProjection/);
    assert.match(projectResourceTests, /const appendedWriteProjection = appended\.writeProjection/);
    assert.doesNotMatch(projectResourceTests, /writeProjection\?\./);
    assert.doesNotMatch(projectResourceTests, /publishReceipt\?\./);
    assert.doesNotMatch(projectResourceTests, /Receipt\.activeView\?\./);
    assert.doesNotMatch(projectResources, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(projectResourceHelpers, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(projectResources, /publishPlatformDatasetKernelProjection\(/);
    assert.match(projectResources, /projectResourceFileDatasetKernelRead\(/);
    assert.match(projectResourceHelpers, /projectResourceFileDatasetKernelRead\([\s\S]*executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)/);
    assert.match(projectResourceHelpers, /planPlatformDatasetKernelGovernedActiveViewRead\([\s\S]*\.\.\.projectTenant\(options\)/);
    assert.match(projectResourceHelpers, /projectResourceFileDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(projectResources, /kernelRead:\s*datasetKernelRead\.kernelRead/);
    assert.doesNotMatch(projectResources, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.match(sharedProjects, /kernelRead\?: PlatformProjectResourceFileDatasetKernelReadDiagnostic;/);
    assert.match(sharedProjects, /interface PlatformProjectResourceFileDatasetKernelReadDiagnostic/);
    assert.match(projectResourceTests, /project_resource_file_dataset_kernel_read_diagnostic/);
    assert.match(projectResourceTests, /serve_current_view/);
    assert.match(projectResourceTests, /`dataset-kernel:project_resource_files:\$\{appendOperation\.transactionId\}`/);
    assert.doesNotMatch(projectResourceTests, /kernelRead\?\./);
    assert.match(projectResources, /platform_dataset_kernel_commit_gateway\.js/);
    assert.match(projectResources, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(projectResources, /platform_dataset_kernel_projection_reader\.js/);
    const mirrorDatasetStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "storage", "mirror_dataset_store.ts"),
      "utf8"
    );
    assert.doesNotMatch(mirrorDatasetStore, /writeRows\s*\(/);
    assert.doesNotMatch(mirrorDatasetStore, /writeDataConnectionMirroredDatasetRows/);
    assert.doesNotMatch(mirrorDatasetStore, /projectedDataConnectionMirroredDatasetRowsAfterWrite/);
    assert.doesNotMatch(mirrorDatasetStore, /commitPlatformDatasetKernelProjectionWriteBatch/);
    const sharedDataConnection = readFileSync(join(process.cwd(), "packages", "shared", "src", "data_connection_mirror.ts"), "utf8");
    assert.doesNotMatch(sharedDataConnection, /DataConnectionMirroredDatasetRowsWriteResponse/);
    const mirrorDatasetStoreTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "storage", "mirror_dataset_store.test.ts"),
      "utf8"
    );
    assert.doesNotMatch(mirrorDatasetStoreTest, /publishReceipt\?\./);
    assert.doesNotMatch(mirrorDatasetStoreTest, /publishReceipt\.activeView\?\./);
    assert.doesNotMatch(mirrorDatasetStoreTest, /kernelRead\?\./);
    assert.match(mirrorDatasetStore, /dataConnectionMirrorDatasetActiveViewRead\([\s\S]*organizationId: filters\.organizationId[\s\S]*spaceId: filters\.spaceId/);
    assert.match(mirrorDatasetStore, /planPlatformDatasetKernelGovernedActiveViewRead\(\{[\s\S]*datasetId[\s\S]*targetObjectTypeId[\s\S]*\},\s*\{\s*namespace: persistenceNamespace\(storage\.namespace\)/);
    assert.match(mirrorDatasetStore, /executePlatformDatasetKernelReadPlan\(persistence,\s*plan\)/);
    assert.match(mirrorDatasetStore, /kernelRead: dataConnectionDatasetKernelReadPlanDiagnostic\(result\)/);
    assert.match(mirrorDatasetStore, /kind: "data_connection_dataset_kernel_read_diagnostics"/);
    assert.doesNotMatch(mirrorDatasetStore, /proofChain/);
    assert.match(mirrorDatasetStore, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(mirrorDatasetStore, /platform_dataset_kernel_projection_reader\.js/);
    const dataConnectionScheduling = ["schedules.ts", "kernel_read_policy.ts"].map((file) => readFileSync(join(process.cwd(), "apps", "api", "src", "data_connection", "sync", file), "utf8")).join("\n");
    assert.match(dataConnectionScheduling, /DataConnectionSyncScheduleKernelReadResolver[\s\S]*dataConnectionSyncScheduleKernelReadDecision\(scheduleKernelRead\)[\s\S]*recommendedAction === "serve_current_view"[\s\S]*resultStatus: "blocked"/);
    assert.doesNotMatch(dataConnectionScheduling, /platform_dataset_kernel_read_planner/);
    const dataConnectionConnectorServiceTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "connectors", "service.test.ts"),
      "utf8"
    );
    const dataConnectionScheduleTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "sync", "schedules.test.ts"),
      "utf8"
    );
    assert.doesNotMatch(dataConnectionConnectorServiceTest, /kernelRead\?\./);
    assert.doesNotMatch(dataConnectionScheduleTest, /kernelRead\?\./);
    const assetGraph = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph.ts"),
      "utf8"
    );
    const sharedAssetGraph = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "asset_graph.ts"),
      "utf8"
    );
    const sharedAssetGraphKernel = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_asset_graph.ts"),
      "utf8"
    );
    assert.match(assetGraph, /interface AssetGraphPrimitiveReadOptions extends PlatformTenantScope[\s\S]*transactionId\?: string/);
    assert.match(assetGraph, /\.\.\.\(options\.organizationId \? \{ organizationId: options\.organizationId \} : \{\}\)[\s\S]*\.\.\.\(options\.spaceId \? \{ spaceId: options\.spaceId \} : \{\}\)[\s\S]*\.\.\.\(options\.transactionId \? \{ transactionId: options\.transactionId \} : \{\}\)/);
    assert.match(assetGraph, /assetGraphPrimitiveRead\([\s\S]*executePlatformDatasetKernelReadPlan\(persistence, readPlan\)/);
    assert.match(assetGraph, /assetGraphDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(assetGraph, /withAssetGraphKernelRead/);
    assert.match(sharedAssetGraph, /kernelRead\?: PlatformAssetGraphDatasetKernelReadDiagnostic;/);
    assert.match(sharedAssetGraph, /interface PlatformAssetGraphDatasetKernelReadDiagnostic/);
    assert.match(sharedAssetGraphKernel, /platformDatasetKernelAssetGraphWithKernelRead/);
    assert.match(assetGraph, /platformAssetGraphSnapshotWriteOperation\(namespace, persisted\)/);
    assert.match(assetGraph, /const operations = \[platformAssetGraphSnapshotWriteOperation\(namespace, persisted\)\]/);
    assert.match(assetGraph, /writeProjection[\s\S]*commitPlatformDatasetKernelProjectionWriteBatch\(persistence, operations, writeProjection[\s\S]*\.\.\.tenant/);
    assert.match(assetGraph, /function platformAssetGraphMaterializedResponse\([\s\S]*PlatformAssetGraphMaterializedResponse/);
    assert.match(assetGraph, /Materialized Asset Graph responses require a DatasetKernel publish receipt/);
    assert.match(assetGraph, /activeView: graph\.storage\.activeView/);
    assert.match(assetGraph, /interface ConfirmedAssetGraphProjectionPublish[\s\S]*publishReceipt: NonNullable<PlatformDatasetKernelProjectionPublishResult\["receipt"\]>;[\s\S]*activeView: PlatformDatasetKernelActiveView;/);
    assert.match(assetGraph, /function confirmedAssetGraphProjectionPublish\([\s\S]*ConfirmedAssetGraphProjectionPublish/);
    assert.match(assetGraph, /DatasetKernel Asset Graph materialization did not publish an active view/);
    assert.match(assetGraph, /DatasetKernel Asset Graph materialization did not publish a receipt/);
    assert.match(assetGraph, /const confirmedProjectionPublish = confirmedAssetGraphProjectionPublish\([\s\S]*projectionLedger[\s\S]*primitiveRead\.activeView/);
    assert.match(assetGraph, /publishReceipt: result\.receipt/);
    assert.match(assetGraph, /return platformAssetGraphMaterializedResponse\([\s\S]*confirmedProjectionPublish\.publishReceipt/);
    assert.match(sharedAssetGraph, /interface PlatformAssetGraphMaterializedResponse extends PlatformAssetGraphResponse[\s\S]*writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: PlatformDatasetKernelActiveView;/);
    assert.doesNotMatch(sharedAssetGraph, /interface PlatformAssetGraphMaterializedResponse[\s\S]*writeProjection\?:/);
    const assetGraphServiceTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "asset_graph", "platform_asset_graph_service.test.ts"),
      "utf8"
    );
    assert.doesNotMatch(assetGraphServiceTest, /publishReceipt\?\./);
    assert.doesNotMatch(assetGraphServiceTest, /publishReceipt\.activeView\?\./);
    assert.doesNotMatch(assetGraphServiceTest, /kernelRead\?\./);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(assetGraph, /platformDatasetKernelProjectionPublishReceiptFromActiveView/);
    assert.doesNotMatch(assetGraph, /publishReceipt\?\.activeView/);
    assert.doesNotMatch(assetGraph, /projectionLedger\.receipt\)/);
    assert.match(assetGraph, /assetGraphPrimitiveRead\(runtime,\s*\{[\s\S]*\.\.\.tenant,[\s\S]*transactionId: writeProjection\.activeView\.transactionId/);
    assert.match(assetGraph, /alreadyPublishedActiveView: existingPrimitiveRead\.activeView/);
    assert.match(assetGraph, /withAssetGraphKernelRead\([\s\S]*existingPrimitiveRead\.kernelRead/);
    assert.doesNotMatch(assetGraph, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.match(assetGraph, /platform_dataset_kernel_commit_gateway\.js/);
    assert.match(assetGraph, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(assetGraph, /platform_dataset_kernel_projection_reader\.js/);
    assert.doesNotMatch(assetGraph, /publishPlatformDatasetKernelProjectionOnce\(/);
    const workflowLineageService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "workflow_lineage_service.ts"),
      "utf8"
    );
    const workflowLineageServiceTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "workflow_lineage_service.test.ts"),
      "utf8"
    );
    assert.match(workflowLineageRelationships, /const tenant = \{[\s\S]*organizationId: scopePayload\.organizationId[\s\S]*spaceId: scopePayload\.spaceId/);
    assert.match(workflowLineageRelationships, /const operations: PlatformPersistenceWriteOperation\[] = \[[\s\S]*workflow-lineage\.relationships\.upsert[\s\S]*event\.append/);
    assert.match(workflowLineageRelationships, /commitPlatformDatasetKernelProjectionWriteBatch\(persistenceService, operations, writeProjection,\s*\{[\s\S]*\.\.\.tenant[\s\S]*actor/);
    assert.doesNotMatch(workflowLineageRelationships, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.match(workflowLineageRelationships, /platform_dataset_kernel_commit_gateway\.js/);
    assert.doesNotMatch(workflowLineageRelationships, /platform_dataset_kernel_projection_reader\.js/);
    assert.match(workflowLineageService, /workflowLineagePrimitiveRead\([\s\S]*organizationId: scope\.organizationId[\s\S]*spaceId: scope\.spaceId/);
    assert.match(workflowLineageService, /planPlatformDatasetKernelGovernedActiveViewRead\(\s*dataset,\s*\{[\s\S]*organizationId: scope\.organizationId[\s\S]*spaceId: scope\.spaceId/);
    assert.match(workflowLineageService, /executePlatformDatasetKernelReadPlan\(this\.persistence,\s*readPlan\)/);
    assert.match(workflowLineageService, /workflowLineageDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(workflowLineageService, /platformDatasetKernelWorkflowLineageWithKernelRead/);
    assert.match(workflowLineageService, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(workflowLineageService, /platform_dataset_kernel_projection_reader\.js/);
    assert.match(workflowLineageServiceTest, /workflow_lineage_dataset_kernel_read_diagnostic/);
    assert.match(workflowLineageServiceTest, /missing_active_view/);
    assert.match(workflowLineageServiceTest, /serve_current_view/);
    assert.doesNotMatch(workflowLineageServiceTest, /kernelRead\?\./);
    assert.match(workflowLineageServiceTest, /const writeProjection = result\.writeProjection/);
    assert.match(workflowLineageServiceTest, /const publishReceipt = result\.publishReceipt/);
    assert.match(workflowLineageServiceTest, /publishReceipt\.status/);
    assert.doesNotMatch(workflowLineageServiceTest, /result\?\.writeProjection\?\./);
    assert.doesNotMatch(workflowLineageServiceTest, /rebuilt[A-Z]\?\.writeProjection\?\./);
    assert.doesNotMatch(workflowLineageServiceTest, /publishReceipt\?\./);
    assert.doesNotMatch(workflowLineageServiceTest, /publishReceipt\.activeView\?\./);
    const objectIndexSource = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.ts"),
      "utf8"
    );
    const objectIndexTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index.test.ts"),
      "utf8"
    );
    assert.match(objectIndexSource, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*object-index\.replace[\s\S]*event\.append[\s\S]*writeProjection[\s\S]*\.\.\.tenant/);
    assert.doesNotMatch(objectIndexSource, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(objectIndexSource, /written\?\.writeProjection/);
    assert.doesNotMatch(objectIndexSource, /written\.publishReceipt \?/);
    assert.doesNotMatch(objectIndexSource, /written\.activeView \?/);
    assert.doesNotMatch(objectIndexSource, /\.\.\.\(written\?\.writeProjection \? \{ writeProjection: written\.writeProjection \} : \{\}\)/);
    assert.match(objectIndexTest, /const writeProjection = result\.writeProjection/);
    assert.doesNotMatch(objectIndexTest, /result\?\.writeProjection\?\./);
    assert.doesNotMatch(objectIndexTest, /publishReceipt\?\./);
    assert.doesNotMatch(objectIndexTest, /publishReceipt\.activeView\?\./);
    assert.doesNotMatch(objectIndexTest, /kernelRead\?\./);
    assert.match(objectIndexSource, /datasetKernelReadForSnapshot\([\s\S]*planPlatformDatasetKernelGovernedActiveViewRead\(\s*\{\s*datasetId: "object-index"\s*\}/);
    assert.match(objectIndexSource, /executePlatformDatasetKernelReadPlan\(this\.persistence,\s*readPlan\)/);
    assert.match(objectIndexSource, /objectIndexDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(objectIndexSource, /platformDatasetKernelObjectQueryWithKernelRead/);
    assert.match(objectIndexTest, /object_index_dataset_kernel_read_diagnostic/);
    assert.match(objectIndexTest, /missing_active_view/);
    assert.match(objectIndexTest, /serve_current_view/);
    assert.match(objectIndexSource, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(objectIndexSource, /platform_dataset_kernel_projection_reader\.js/);
    const materializationWorker = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_materialization_worker.ts"),
      "utf8"
    );
    const materializationWorkerTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_materialization_worker.test.ts"),
      "utf8"
    );
    const runtimeSystem = readFileSync(
      join(process.cwd(), "apps", "api", "src", "presets", "core", "platform_core_runtime_system.ts"),
      "utf8"
    );
    assert.match(materializationWorker, /const tenant = tenantOptions\(options\)/);
    assert.match(materializationWorker, /commitPlatformDatasetKernelProjectionWriteBatch\([\s\S]*terminalJobOperation[\s\S]*writeProjection[\s\S]*\.\.\.\(tenant \?\? \{\}\)[\s\S]*actor/);
    assert.match(materializationWorker, /alreadyPublishedActiveView: existingProjectionRead\.activeView/);
    assert.match(materializationWorker, /platformMaterializationJobCompleteOperation\(namespace, job, tenant\)/);
    assert.match(materializationWorker, /materializationProjectionRead\([\s\S]*planPlatformDatasetKernelGovernedActiveViewRead\([\s\S]*writeProjection\.activeView\.dataset[\s\S]*transactionId: writeProjection\.activeView\.transactionId/);
    assert.match(materializationWorker, /executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)/);
    assert.match(materializationWorker, /materializationDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(materializationWorker, /kernelRead\?: PlatformMaterializationDatasetKernelReadDiagnostic;/);
    assert.match(materializationWorker, /export type PlatformMaterializationWorkerDatasetKernelRunResult =/);
    assert.match(materializationWorker, /export type PlatformMaterializationWorkerNonDatasetKernelRunResult =/);
    assert.match(materializationWorker, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;[\s\S]*publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;[\s\S]*activeView: PlatformDatasetKernelActiveView;/);
    assert.match(materializationWorker, /if \(!result\.writeProjection\)[\s\S]*status: "completed"[\s\S]*job: succeeded/);
    assert.match(materializationWorker, /const writeProjection = result\.writeProjection/);
    assert.match(materializationWorker, /const confirmedProjectionRead = existingProjectionRead\.activeView[\s\S]*materializationProjectionRead\(persistence, writeProjection, namespace, tenant\)/);
    assert.match(materializationWorker, /const activeView = confirmedProjectionRead\.activeView \?\? projectionLedger\.activeView/);
    assert.match(materializationWorker, /if \(!projectionLedger\)[\s\S]*DatasetKernel projection did not publish a receipt for materialization worker completion/);
    assert.match(materializationWorker, /confirmedMaterializationProjectionPublish\([\s\S]*projectionLedger,[\s\S]*activeView/);
    assert.match(materializationWorker, /DatasetKernel projection did not publish an active view for materialization worker completion/);
    assert.match(materializationWorker, /DatasetKernel projection did not publish a receipt for materialization worker completion/);
    assert.match(materializationWorker, /status: "completed"[\s\S]*job: succeeded,[\s\S]*writeProjection,[\s\S]*publishReceipt: confirmedProjectionPublish\.publishReceipt,[\s\S]*\.\.\.\(confirmedProjectionRead\.kernelRead \? \{ kernelRead: confirmedProjectionRead\.kernelRead \} : \{\}\),[\s\S]*activeView: confirmedProjectionPublish\.activeView/);
    assert.match(materializationWorker, /platform_dataset_kernel_commit_gateway\.js/);
    assert.match(materializationWorker, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(materializationWorker, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel \| undefined/);
    assert.doesNotMatch(materializationWorker, /publishReceipt\?: PlatformDatasetKernelProjectionPublishReceipt/);
    assert.doesNotMatch(materializationWorker, /if \(!writeProjection\)[\s\S]*writeTerminalJob/);
    assert.doesNotMatch(materializationWorker, /result\.activeView \?\? writeProjection\.activeView/);
    assert.doesNotMatch(materializationWorker, /projectionLedger\.activeView \?\? result\.activeView/);
    assert.doesNotMatch(materializationWorker, /writeProjection\?\.activeView/);
    assert.doesNotMatch(materializationWorker, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.doesNotMatch(materializationWorker, /\.\.\.\(writeProjection \? \{ writeProjection \} : \{\}\)/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionPublishWriteOperations/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionPublishResultFromActiveView/);
    assert.doesNotMatch(materializationWorker, /platformDatasetKernelProjectionPublishReceiptFromActiveView/);
    assert.doesNotMatch(materializationWorker, /result\.receipt\?\.status/);
    assert.doesNotMatch(materializationWorker, /platform_dataset_kernel_projection_reader\.js/);
    assert.doesNotMatch(materializationWorker, /publishPlatformDatasetKernelProjectionOnce\(/);
    assert.match(materializationWorkerTest, /platform_materialization_dataset_kernel_read_diagnostic/);
    assert.doesNotMatch(materializationWorkerTest, /publishReceipt\.activeView\?\./);
    assert.doesNotMatch(materializationWorkerTest, /kernelRead\?\./);
    const projectResourceMaterialization = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "projects", "platform_project_resource_file_materialization.ts"),
      "utf8"
    );
    assert.match(projectResourceMaterialization, /const writeProjection = result\.writeProjection/);
    assert.match(projectResourceMaterialization, /writeProjection,/);
    assert.match(projectResourceMaterialization, /if \(!result\.activeView\)[\s\S]*project resource file compaction must return a DatasetKernel active view/);
    assert.match(projectResourceMaterialization, /writeProjection,[\s\S]*activeView: result\.activeView/);
    assert.doesNotMatch(projectResourceMaterialization, /result\.writeProjection \? \{ writeProjection: result\.writeProjection \}/);
    assert.doesNotMatch(projectResourceMaterialization, /\.\.\.\(result\.activeView \? \{ activeView: result\.activeView \} : \{\}\)/);
    const workflowLineageMaterialization = readFileSync(
      join(process.cwd(), "apps", "api", "src", "workflow_lineage", "workflow_lineage_materialization.ts"),
      "utf8"
    );
    const objectIndexMaterialization = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "objects", "platform_object_index_materialization.ts"),
      "utf8"
    );
    assert.match(workflowLineageMaterialization, /if \(!result\.activeView\)[\s\S]*workflow lineage rebuild must return a DatasetKernel active view/);
    assert.match(workflowLineageMaterialization, /writeProjection: result\.writeProjection,[\s\S]*activeView: result\.activeView/);
    assert.doesNotMatch(workflowLineageMaterialization, /platformDatasetKernelProjectionResultWithActiveView/);
    assert.match(objectIndexMaterialization, /if \(!result\.activeView\)[\s\S]*object index rebuild must return a DatasetKernel active view/);
    assert.match(objectIndexMaterialization, /writeProjection: result\.writeProjection,[\s\S]*activeView: result\.activeView/);
    assert.doesNotMatch(objectIndexMaterialization, /\.\.\.\(result\.activeView \? \{ activeView: result\.activeView \} : \{\}\)/);
    for (const materializationProof of [
      "apps/api/src/presets/core/platform_core_runtime_search_materialization.test.ts",
      "apps/api/src/workflow_lineage/workflow_lineage_materialization.test.ts",
      "apps/api/src/platform/objects/platform_object_index_materialization.test.ts",
      "apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts"
    ]) {
      const source = readFileSync(join(process.cwd(), ...materializationProof.split("/")), "utf8");
      assert.doesNotMatch(source, /result\.writeProjection\?\./, `${materializationProof} must assert materialization write projections`);
    }
    for (const materializationProof of [
      "apps/api/src/workflow_lineage/workflow_lineage_materialization.test.ts",
      "apps/api/src/platform/objects/platform_object_index_materialization.test.ts",
      "apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts"
    ]) {
      const source = readFileSync(join(process.cwd(), ...materializationProof.split("/")), "utf8");
      assert.doesNotMatch(source, /result\.activeView\?\./, `${materializationProof} must assert materialization active views`);
    }
    assert.match(runtimeSystem, /dataConnectionMirroredDatasetCandidates\([\s\S]*sourceScope/);
    assert.match(runtimeSystem, /listRowsPage\(namespace,\s*\{\s*[\s\S]*filters:\s*scope/);
    assert.match(runtimeSystem, /globalSearchDatasetKernelActiveViewDiagnostic\([\s\S]*const resolvedTenant = platformTenantScope\(tenant\)/);
    assert.match(runtimeSystem, /planPlatformDatasetKernelGovernedActiveViewRead\(\s*\{\s*datasetId: "global-search"\s*\},\s*\{[\s\S]*\.\.\.resolvedTenant[\s\S]*transactionId: snapshotId/);
    assert.match(runtimeSystem, /executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)/);
    assert.doesNotMatch(runtimeSystem, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    const persistenceRoutes = readFileSync(
      join(process.cwd(), "apps", "api", "src", "routes", "persistence.ts"),
      "utf8"
    );
    assert.match(persistenceRoutes, /readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory/);
    assert.match(persistenceRoutes, /const tenant = platformTenantScope\(\{\s*organizationId: user\.organizationId,\s*spaceId: user\.defaultSpaceId\s*\}\)/);
    assert.match(persistenceRoutes, /readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory\(context\.persistence,\s*datasetKernelInventoryQuery\(/);
    assert.match(persistenceRoutes, /datasetKernelInventoryQuery\([\s\S]*,\s*tenant\)/);
    assert.match(persistenceRoutes, /platform_dataset_kernel_governed_inventory_reader\.js/);
    assert.match(persistenceRoutes, /platformDatasetKernelRepairDispatchPlan\(inventory\.publishInventory\.repairIntents/);
    assert.match(persistenceRoutes, /dispatchPlatformDatasetKernelRepairIntents\(inventory\.publishInventory\.repairIntents/);
    assert.match(persistenceRoutes, /platform_dataset_kernel_repair_dispatch_result/);
    assert.match(persistenceRoutes, /repairDispatchPlan/);
    assert.match(persistenceRoutes, /repairReceiptInventory/);
    assert.match(persistenceRoutes, /dataset-kernel\/repairs\/reviews\/lifecycle/);
    assert.match(persistenceRoutes, /platform_dataset_kernel_repair_review_lifecycle_result[\s\S]*transitionPolicy/);
    assert.match(persistenceRoutes, /platformDatasetKernelRepairReviewLifecycleTransitionPolicy\(/);
    assert.match(persistenceRoutes, /writePlatformDatasetKernelRepairReviewLifecycle\(context\.persistence,\s*lifecycleRecord/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_lifecycle.ts"), "utf8"), /platformDatasetKernelRepairReviewLifecycleRecord\(record,\s*options\)/);
    assert.match(persistenceRoutes, /readPlatformDatasetKernelRepairDispatchReceiptInventory\(context\.persistence/);
    assert.match(persistenceRoutes, /platform_dataset_kernel_repair_dispatcher\.js[\s\S]*platform_dataset_kernel_repair_inventory\.js[\s\S]*platform_dataset_kernel_repair_review_lifecycle_policy\.js/);
    const repairDispatcher = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_dispatcher.ts"),
      "utf8"
    );
    assert.match(repairDispatcher, /platform_dataset_kernel_repair_dispatch_execution_receipt/);
    assert.doesNotMatch(repairDispatcher, /readPlatformDatasetKernelRepairDispatchReceiptInventory/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_inventory.ts"), "utf8"), /platform_dataset_kernel_repair_dispatch_receipt_inventory/);
    assert.match(repairDispatcher, /platform_dataset_kernel_repair_docket\.js/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_inventory.ts"), "utf8"), /platform_dataset_kernel_repair_review_lifecycle\.js[\s\S]*platform_dataset_kernel_repair_storage_status\.js/);
    assert.match(repairDispatcher, /manualReviewDocket/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_inventory.ts"), "utf8"), /reviewLifecycleInventory[\s\S]*reviewExternalReferenceInventory/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_storage_status.ts"), "utf8"), /platform_dataset_kernel_repair_storage_kernel_status[\s\S]*manualReviewProofStepCounts[\s\S]*lifecycleStatusCounts[\s\S]*lifecycleControlActionCounts[\s\S]*externalReferenceSystemCounts[\s\S]*externalReferenceStatusCounts/);
    assert.match(repairDispatcher, /manualReviewDocket: platformDatasetKernelRepairDispatchManualReviewDocket\(manualReviewItems\)/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_inventory.ts"), "utf8"), /platformDatasetKernelRepairReviewBacklog\(\s*manualReviewDocket,\s*reviewLifecycleInventory,\s*reviewExternalReferenceInventory\s*\)/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_inventory.ts"), "utf8"), /platformDatasetKernelRepairReviewLifecycleInventory\(reviewLifecycleRecords\)[\s\S]*platformDatasetKernelRepairReviewExternalReferenceInventory\(reviewExternalReferenceRecords\)/);
    assert.match(repairDispatcher, /queued projection rebuild from DatasetKernel read-plan repair intent/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_materialization.ts"), "utf8"), /intent\.action !== "refresh_materialization" && intent\.action !== "repair_projection"[\s\S]*global_search_rebuild[\s\S]*object_index_rebuild[\s\S]*workflow_lineage_rebuild/);
    assert.match(repairDispatcher, /dispatchStatusCounts[\s\S]*dispatchActionCounts[\s\S]*receiptStatusCounts[\s\S]*materializationQueuedCount/);
    assert.match(repairDispatcher, /platform_dataset_kernel_repair_receipt\.js/);
    assert.doesNotMatch(repairDispatcher, /function platformDatasetKernelRepairDispatchReceipt/);
    assert.doesNotMatch(repairDispatcher, /priority: dispatch\.priority/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_receipt.ts"), "utf8"), /platform_storage_kernel\.repair_dispatch_receipt[\s\S]*priority: dispatch\.priority[\s\S]*governedStatus: dispatch\.governedStatus[\s\S]*attentionReasons: dispatch\.attentionReasons/);
    assert.doesNotMatch(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_storage_status.ts"), "utf8"), /platform_storage_kernel\.repair_dispatch_receipt";/);
    assert.match(repairDispatcher, /receiptStore\?\.upsertRecord/);
    assert.match(persistenceRoutes, /receiptStore: context\.persistence/);
    const repairDocket = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_docket.ts"),
      "utf8"
    );
    assert.match(repairDocket, /platform_dataset_kernel_repair_dispatch_manual_review_docket/);
    assert.match(repairDocket, /platform_dataset_kernel_repair_dispatch_manual_review_item/);
    assert.match(repairDocket, /reviewId/);
    assert.match(repairDocket, /reviewSubject/);
    assert.match(repairDocket, /dataset-kernel-review:/);
    assert.match(repairDocket, /uniqueReviewCount/);
    assert.match(repairDocket, /duplicateReceiptCount/);
    assert.match(repairDocket, /openReviewIds/);
    assert.match(repairDocket, /duplicateReviewIds/);
    assert.match(repairDocket, /highPriorityReviewIds/);
    assert.match(repairDocket, /reviewIdCounts/);
    assert.match(repairDocket, /reviewSubjectCounts/);
    assert.match(repairDocket, /highPriorityCount/);
    assert.match(repairDocket, /reviewLaneCounts/);
    assert.match(repairDocket, /readPlanFailedProofStepCounts/);
    assert.match(repairDocket, /recommendedReviewActionCounts/);
    assert.match(repairDocket, /review_schema_or_lineage_contract/);
    assert.match(repairDocket, /inspect_projection_ledger/);
    assert.match(repairDocket, /countRepairManualReviewItemValues/);
    const repairReviewLifecycle = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_lifecycle.ts"),
      "utf8"
    );
    assert.match(repairReviewLifecycle, /platform_storage_kernel\.repair_review_lifecycle/);
    assert.doesNotMatch(repairReviewLifecycle, /platform_storage_kernel\.repair_review_external_reference/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_external_reference.ts"), "utf8"), /platform_storage_kernel\.repair_review_external_reference[\s\S]*platform_dataset_kernel_repair_review_external_reference_inventory/);
    assert.match(repairReviewLifecycle, /platform_dataset_kernel_repair_review_lifecycle_inventory[\s\S]*statusCounts[\s\S]*routingStatusCounts[\s\S]*routingOwnerCounts[\s\S]*controlActionCounts/);
    assert.match(repairReviewLifecycle, /claimedReviewIds[\s\S]*closedReviewIds[\s\S]*openReviewIds/);
    assert.doesNotMatch(repairReviewLifecycle, /function platformDatasetKernelRepairReviewBacklog/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_backlog.ts"), "utf8"), /platform_dataset_kernel_repair_review_backlog[\s\S]*actionableReviewIds[\s\S]*routingQueue[\s\S]*routingDecision[\s\S]*externallyReferencedReviewIds/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_routing.ts"), "utf8"), /platform_dataset_kernel_repair_review_routing_queue[\s\S]*orphanLifecycleReviewIds[\s\S]*orphanExternalReferenceIds[\s\S]*claimedReviewIds[\s\S]*externallyOwnedReviewIds[\s\S]*pendingExternallyOwnedReviewIds[\s\S]*decidedExternallyOwnedReviewIds[\s\S]*storageOwnedReviewIds[\s\S]*highPriorityStorageOwnedReviewIds[\s\S]*platform_dataset_kernel_repair_review_routing_decision[\s\S]*inspect_orphan_repair_facts[\s\S]*monitor_claimed_review[\s\S]*reconcile_external_owner[\s\S]*wait_for_external_owner[\s\S]*controlAction[\s\S]*nextReviewIds[\s\S]*laneCounts[\s\S]*providerCounts[\s\S]*externalOwnerSystemCounts/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_backlog.ts"), "utf8"), /orphanLifecycleReviewIds[\s\S]*orphanExternalReferenceIds/);
    assert.doesNotMatch(repairReviewLifecycle, /platform_dataset_kernel_repair_review_lifecycle_transition_policy/);
    assert.match(readFileSync(join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_repair_review_lifecycle_policy.ts"), "utf8"), /platform_dataset_kernel_repair_review_lifecycle_transition_policy[\s\S]*routingStatus[\s\S]*routingOwner[\s\S]*controlAction[\s\S]*DatasetKernel repair review is closed; reopen it before claim or close/);
    const agentRunStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agent_run_store.ts"),
      "utf8"
    );
    assert.match(agentRunStore, /runHistoryKernelRead\([\s\S]*executePlatformDatasetKernelReadPlan\(options\.persistence,\s*readPlan\)/);
    assert.match(agentRunStore, /planPlatformDatasetKernelGovernedActiveViewRead\(dataset,\s*\{[\s\S]*\.\.\.tenant/);
    assert.match(agentRunStore, /executionHistoryDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(agentRunStore, /const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(agentRunStore, /DatasetKernel Agent run history did not publish an active view/);
    assert.match(agentRunStore, /runHistoryActiveView\([\s\S]*return \(await runHistoryKernelRead\(agentId, filters\)\)\?\.activeView/);
    assert.match(agentRunStore, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(agentRunStore, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.doesNotMatch(agentRunStore, /platform_dataset_kernel_projection_reader\.js/);
    assert.doesNotMatch(agentRunStore, /platform_dataset_kernel_projection_ledger\.js/);
    assert.doesNotMatch(agentRunStore, /readPlatformDatasetKernelActiveView\b/);
    assert.doesNotMatch(agentRunStore, /listPlatformDatasetKernelActiveViewRecords/);
    const agentRunService = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agents.ts"),
      "utf8"
    );
    assert.match(agentRunService, /const runHistoryRead = await runHistoryKernelRead\(agentId, filters\)/);
    assert.match(agentRunService, /kernelRead: runHistoryRead\.kernelRead/);

    const logicRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_runs.ts"),
      "utf8"
    );
    assert.match(logicRuns, /getPersistedLogicRunHistoryKernelRead\([\s\S]*executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)/);
    assert.match(logicRuns, /planPlatformDatasetKernelGovernedActiveViewRead\(dataset,\s*\{[\s\S]*\.\.\.tenant/);
    assert.match(logicRuns, /executionHistoryDatasetKernelReadDiagnostic\(readResult\)/);
    assert.match(logicRuns, /const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(logicRuns, /DatasetKernel Logic run history did not publish an active view/);
    assert.match(logicRuns, /getPersistedLogicRunHistoryActiveView\([\s\S]*return \(await getPersistedLogicRunHistoryKernelRead\(storage, persistence, filters\)\)\?\.activeView/);
    assert.match(logicRuns, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(logicRuns, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.doesNotMatch(logicRuns, /platform_dataset_kernel_projection_reader\.js/);
    assert.doesNotMatch(logicRuns, /platform_dataset_kernel_projection_ledger\.js/);
    assert.doesNotMatch(logicRuns, /readPlatformDatasetKernelActiveView\b/);
    assert.doesNotMatch(logicRuns, /listPlatformDatasetKernelActiveViewRecords/);
    const logicRoute = readFileSync(join(process.cwd(), "apps", "api", "src", "routes", "logic.ts"), "utf8");
    assert.match(logicRoute, /const runHistoryRead = await logic\.runHistoryKernelRead\?\.\(\{/);
    assert.match(logicRoute, /kernelRead: runHistoryRead\.kernelRead/);
    const logicEvalRuns = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_eval_runs.ts"),
      "utf8"
    );
    assert.match(logicEvalRuns, /const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch/);
    assert.match(logicEvalRuns, /DatasetKernel Logic eval run history did not publish an active view/);
    const sharedAgents = readFileSync(join(process.cwd(), "packages", "shared", "src", "agents_runtime.ts"), "utf8");
    const sharedLogic = readFileSync(join(process.cwd(), "packages", "shared", "src", "logic.ts"), "utf8");
    const sharedExecutionHistory = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_execution_history.ts"), "utf8");
    assert.match(sharedExecutionHistory, /interface PlatformExecutionHistoryDatasetKernelReadDiagnostic/);
    assert.match(sharedAgents, /kernelRead\?: PlatformExecutionHistoryDatasetKernelReadDiagnostic;/);
    assert.match(sharedLogic, /kernelRead\?: PlatformExecutionHistoryDatasetKernelReadDiagnostic;/);
    const agentRunStoreTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "agents", "platform_agent_run_store.test.ts"),
      "utf8"
    );
    const logicStorageTest = readFileSync(
      join(process.cwd(), "apps", "api", "src", "platform", "logic", "platform_logic_storage.test.ts"),
      "utf8"
    );
    assert.doesNotMatch(agentRunStoreTest, /(?:confirmedActiveView|otherTenantActiveView|activeView)\?\./);
    assert.doesNotMatch(logicStorageTest, /(?:confirmedActiveView|otherTenantActiveView)\?\./);
    const ontologyRoute = readFileSync(
      join(process.cwd(), "apps", "api", "src", "routes", "ontology.ts"),
      "utf8"
    );
    assert.match(ontologyRoute, /planPlatformDatasetKernelGovernedActiveViewRead\(\s*\{\s*datasetId: "ontology-projection"\s*\},\s*\{[\s\S]*namespace: ONTOLOGY_DATASET_KERNEL_NAMESPACE[\s\S]*\.\.\.tenant/);
    assert.match(ontologyRoute, /executePlatformDatasetKernelReadPlan\(persistence,\s*readPlan\)\.catch\(\(\) => null\)/);
    assert.match(ontologyRoute, /readResult\.read\.status === "ready" \? readResult\.read\.activeView : undefined/);
    assert.match(ontologyRoute, /platform_dataset_kernel_read_planner\.js/);
    assert.doesNotMatch(ontologyRoute, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.doesNotMatch(ontologyRoute, /platform_dataset_kernel_projection_reader\.js/);

    const runtimeSystemSummary = readFileSync(
      join(process.cwd(), "apps", "api", "src", "presets", "core", "platform_core_runtime_system.ts"),
      "utf8"
    );
    assert.match(runtimeSystemSummary, /readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory/);
    assert.match(runtimeSystemSummary, /emptyPlatformDatasetKernelGovernedPrimitiveRuntimeInventory/);
    assert.match(runtimeSystemSummary, /planPlatformDatasetKernelGovernedActiveViewRead/);
    assert.match(runtimeSystemSummary, /executePlatformDatasetKernelReadPlan/);
    assert.doesNotMatch(runtimeSystemSummary, /readPlatformDatasetKernelGovernedActiveViewViaPlan/);
    assert.match(runtimeSystemSummary, /platformDatasetKernelPrimitiveRuntimeSummary\([\s\S]*const resolvedTenant = platformTenantScope\(tenant\)/);
    assert.match(runtimeSystemSummary, /readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory\(persistence,\s*\{\s*[\s\S]*\.\.\.resolvedTenant/);
    assert.match(runtimeSystemSummary, /publishProofMode:\s*"projection-head"/);
    assert.match(runtimeSystemSummary, /publishScanLimit:\s*100/);
    assert.doesNotMatch(runtimeSystemSummary, /platform_dataset_kernel_projection_reader\.js/);
    assert.match(runtimeSystemSummary, /platform_dataset_kernel_read_planner\.js/);
    assert.match(runtimeSystemSummary, /platform_dataset_kernel_governed_inventory_reader\.js/);
    assert.doesNotMatch(runtimeSystemSummary, /platform_dataset_kernel_projection_ledger\.js/);
    assert.doesNotMatch(runtimeSystemSummary, /readPlatformDatasetKernelActiveView\b/);
    assert.doesNotMatch(runtimeSystemSummary, /listPlatformDatasetKernelActiveViewInventory/);
    assert.doesNotMatch(runtimeSystemSummary, /readPlatformDatasetKernelPrimitiveCounts/);
    assert.doesNotMatch(runtimeSystemSummary, /DATASET_KERNEL_PRIMITIVES/);
    assert.doesNotMatch(runtimeSystemSummary, /listPlatformDatasetKernelActiveViewRecords/);
    assert.doesNotMatch(runtimeSystemSummary, /listPlatformDatasetKernelPrimitiveRecords/);
  });
});

function productionSourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) return productionSourceFiles(fullPath);
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return [];
    return [fullPath];
  });
}

function productRuntimeSourceFiles(): string[] {
  return [
    "actions",
    "aip_control",
    "asset_graph",
    "control_panel",
    "data_connection",
    "marketplace",
    "ontology",
    "pipeline",
    "platform",
    "plugins",
    "routes",
    "workflow_lineage",
    "workshop"
  ].flatMap((directory) => productionSourceFiles(join(process.cwd(), "apps", "api", "src", directory)));
}
