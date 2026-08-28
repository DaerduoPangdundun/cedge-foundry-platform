import { isPlatformRouteContributionSource } from "./platform_feature_check_helpers.mjs";

function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

export function checkFoundryControlPlaneBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);

  if (/^apps\/api\/src\/actions\/[^/]+\.ts$/.test(file)) {
    errors.push(`${file}: Action modules must live in a responsibility-specific subdirectory`);
  }
  if (/^apps\/api\/src\/marketplace\/[^/]+\.ts$/.test(file)) {
    errors.push(`${file}: Marketplace modules must live in a responsibility-specific subdirectory`);
  }
  if (/^apps\/api\/src\/pipeline\/[^/]+\.ts$/.test(file)) {
    errors.push(`${file}: Pipeline modules must live in a responsibility-specific subdirectory`);
  }
  if (/^apps\/api\/src\/code\/[^/]+\.ts$/.test(file)) {
    errors.push(`${file}: Code modules must live in a responsibility-specific subdirectory`);
  }
  const codeModuleLineLimits = new Map([
    ["apps/api/src/code/build/code_build_worker.ts", 1_350],
    ["apps/api/src/code/build/code_build_builtin_packages.ts", 1_250]
  ]);
  const codeLineLimit = codeModuleLineLimits.get(file);
  if (codeLineLimit) {
    const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
    if (lineCount > codeLineLimit) {
      errors.push(`${file}: Code domain module must stay within ${codeLineLimit} lines (found ${lineCount})`);
    }
  }
  const pipelineModuleLineLimits = new Map([
    ["apps/api/src/pipeline/core/workspace.ts", 1_300],
    ["apps/api/src/pipeline/preview/preview.ts", 1_150]
  ]);
  const pipelineLineLimit = pipelineModuleLineLimits.get(file);
  if (pipelineLineLimit) {
    const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
    if (lineCount > pipelineLineLimit) {
      errors.push(`${file}: Pipeline domain module must stay within ${pipelineLineLimit} lines (found ${lineCount})`);
    }
  }
  if (file === "apps/api/src/marketplace/core/marketplace.ts") {
    const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
    if (lineCount > 1_250) {
      errors.push(`${file}: Marketplace core orchestration must stay within 1250 lines (found ${lineCount})`);
    }
    for (const forbidden of [
      "function resolveMarketplaceInstallationTransition(",
      "function validateMarketplaceProductPackage("
    ]) {
      if (source.includes(forbidden)) {
        errors.push(`${file}: Marketplace core orchestration must not absorb extracted domain logic (${forbidden})`);
      }
    }
  }

  if (file === "packages/shared/src/actions.ts") {
    for (const token of [
      "actionAuthorizationUsesPrincipalConstraints",
      '"allowedGroups"',
      '"approvalGroups"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Action principal authorization posture must use group-based constraints through one shared interpretation (${token})`);
      }
    }
  }

  if ([
    "apps/api/src/actions/registry/service.ts",
    "apps/api/src/routes/action_registry_routes.ts",
    "apps/api/src/presets/core/platform_core_runtime_registry.ts",
    "apps/api/src/presets/core/platform_core_runtime_action_tools.ts",
    "apps/api/src/platform/agents/platform_agent_awareness_catalog_summaries.ts"
  ].includes(file) && !source.includes("actionAuthorizationUsesPrincipalConstraints")) {
    errors.push(`${file}: Action registry and awareness summaries must use the shared group-based authorization posture`);
  }

  if (file === "apps/api/src/data_connection/connectors/windchill/writeback/windchill_connector_actions.ts") {
    for (const token of [
      "WINDCHILL_ALLOWED_GROUPS",
      "WINDCHILL_APPROVER_GROUPS",
      "submissionCriteria",
      'userAttribute: "group_ids"',
      "allowedGroups",
      "approvalGroups"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill Actions must use group-based submission and approval controls (${token})`);
      }
    }
    if (source.includes('const WINDCHILL_ALLOWED_ROLES = ["admin", "operator"')) {
      errors.push(`${file}: Windchill Actions must not restore generic legacy administrator or operator roles`);
    }
  }

  if (file === "apps/api/src/data_connection/connectors/openapply/actions.ts") {
    for (const token of [
      "submissionCriteria",
      'userAttribute: "group_ids"',
      "allowedGroups",
      "approvalGroups",
      "uses retired role-based Action controls"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: OpenApply Actions must use group-based submission and approval controls (${token})`);
      }
    }
  }

  if (file === "apps/api/src/actions/validation/platform_action_registry_validation.ts") {
    const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
    if (lineCount > 1_200) {
      errors.push(`${file}: Action registry orchestration must stay within 1200 lines (found ${lineCount})`);
    }
    for (const token of [
      "validatePlatformActionRegistry",
      "validatePlatformActionTypeDefinitions",
      "ontology.primaryObjectType",
      "ontology.affectedObjectTypes",
      "ontology.effectObjectTypes",
      "requiredToolboxes",
      "validatePlatformActionAuthorization",
      "executor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform action registry validation must check ${token}`);
      }
    }
    if (source.includes("function validateAuthorization(")) {
      errors.push(`${file}: Action authorization validation must remain in its focused module`);
    }
  }

  if (file === "apps/api/src/actions/validation/platform_action_authorization_validation.ts") {
    for (const token of [
      "validatePlatformActionAuthorization",
      "allowedGroups",
      "approvalGroups",
      "accessConstraints",
      "read-write-v1",
      "classification",
      "mandatoryMarkingIds",
      "organizationIds",
      "requiredActorMarkings",
      "allowedObjectMarkings",
      "blockedObjectMarkings",
      "is retired; configure accessConstraints.read and accessConstraints.write"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: focused Action authorization validation must check ${token}`);
      }
    }
  }

  if (file === "apps/api/src/actions/validation/action_preflight_service.ts") {
    for (const token of [
      "principal.markingIds",
      "roleMatched: allowedRoles.length === 0",
      "retired_roles:"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Action preflight must use authoritative principal markings and fail closed for retired role controls (${token})`);
      }
    }
    if (/verifiedActorMarkingsForPrincipal[\s\S]*?actorMarkingGrants/.test(source)) {
      errors.push(`${file}: Action definitions must not synthesize verified mandatory markings`);
    }
  }

  if (file === "apps/api/src/routes/governed_write.ts"
    && !source.includes("proposal approval uses retired role authorization")) {
    errors.push(`${file}: governed Proposal approval must fail closed for retired role authorization`);
  }

  if (file === "apps/api/src/routes/action_training_label_routes.ts"
    && !source.includes("training label review uses retired role authorization")) {
    errors.push(`${file}: training-label approval and publication must fail closed for retired role authorization`);
  }

  if (file === "apps/api/src/ontology/promotion/platform_ontology_promotion_validation.ts") {
    for (const token of [
      "validatePlatformOntologyPromotion",
      "validateOntologyDefinitions",
      "applyPlatformOntologyPromotionDraft",
      "ontology_object_type",
      "objectTypes",
      "links",
      "dataSources",
      "queryPatterns",
      "primaryKey",
      "displayField"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform ontology promotion validation must check ${token}`);
      }
    }
  }

  if (file === "apps/api/src/ontology/storage/platform_ontology_overlays.ts") {
    for (const token of [
      "createFoundryConfigOntologyOverlayStore",
      "applyPublishedOntologyOverlays",
      "PlatformOntologyOverlayStore",
      "foundry-config",
      "published",
      "PostgreSQL persistence is required for Foundry Config ontology overlays",
      "listPublishedFoundryConfigOntologyDrafts",
      "validateOntologyDefinitions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform ontology overlay loader must load published Foundry Config overlays into the active registry`);
      }
    }
    if (source.includes("listPublishedOntologyDrafts")) {
      errors.push(`${file}: platform ontology overlay loader must use the paged Foundry Config published-draft helper, not the ontology-only persistence shortcut`);
    }
    for (const token of ["node:fs", "node:fs/promises", "activeStorageDir", "publishedRoot("]) {
      if (source.includes(token)) {
        errors.push(`${file}: platform ontology overlay loader must not read published overlays from local filesystem fallback (${token})`);
      }
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts") {
    for (const token of [
      "foundry_config_draft_model.js",
      "validateDraft",
      "FoundryConfigValidationContext",
      "ontologyOverlays",
      "draft.published_ontology_overlay_loaded",
      "exportFoundryConfigOntologyOverlays",
      "previewFoundryConfigOntologyOverlayImport",
      "approveFoundryConfigOntologyOverlayImport",
      "listFoundryConfigOntologyOverlayApprovals",
      "importFoundryConfigOntologyOverlays",
      "foundry_config_ontology_overlay_bundle",
      "foundry_config_types.js",
      "export * from \"./foundry_config_types.js\"",
      "foundry_config_overlay_artifacts.js",
      "evaluateOntologyOverlayBundleArtifact",
      "foundry_config_overlay_imports.js",
      "normalizeOntologyOverlayBundle",
      "planOntologyOverlayImports",
      "validateOntologyOverlayImportBundle",
      "foundry_config_overlay_import_writes.js",
      "writeFoundryConfigOntologyOverlayImportPlan",
      "foundry_config_overlay_approval_responses.js",
      "prepareFoundryConfigOntologyOverlayApproval",
      "foundry_config_overlay_import_results.js",
      "foundryConfigOntologyOverlayImportSuccess",
      "foundry_config_audit.js",
      "appendFoundryConfigAuditEvent",
      "foundry_config_workspace.js",
      "getFoundryConfigWorkspaceLatestPublished",
      "foundry_config_draft_store.js",
      "listPublishedFoundryConfigOntologyDrafts",
      "foundry_config_overlay_approvals.js",
      "resolveFoundryConfigOntologyOverlayImportApproval",
      "foundryConfigOntologyOverlayApprovalOperation",
      "draft.published_ontology_overlay_refresh_requested",
      "ontology_overlays.import_committed",
      "foundry_config_ontology_projection_runner.js",
      "createFoundryConfigOntologyDefinitionProjectionWorker",
      "runFoundryConfigOntologyDefinitionProjectionBatch"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config drafts must validate and refresh published ontology overlays before review/publish`);
      }
    }
    for (const token of [
      "appendFoundryConfigPostCommitAuditEvent",
      "audit failed after commit",
      "function approvalsRoot",
      "function approvalPath",
      "function approvalRecordFromPreview",
      "function resolveOntologyOverlayImportApproval",
      "function auditPath",
      "function appendAudit",
      "appendFile(",
      "function workspacePath",
      "key: \"workspace\"",
      "requireFoundryConfigDraftPersistence",
      "function draftsRoot",
      "function publishedRoot",
      "function draftPath",
      "function writeDraft",
      "recordType: \"draft\"",
      "recordType: \"published\"",
      "persistence.upsertRecord",
      "recordType: \"ontology-overlay-approval\""
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry Config split helpers must own overlay approvals and audit persistence`);
      }
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_ontology_projection_runner.ts") {
    for (const token of [
      "runPlatformProjectionBatch",
      "FOUNDRY_CONFIG_TRANSACTION_AREA",
      "FOUNDRY_CONFIG_TRANSACTION_STREAM",
      "FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID",
      "PlatformProjectionWorker",
      "createFoundryConfigOntologyDefinitionProjectionWorker",
      "foundryConfigOntologyDefinitionProjectionOperationFromTransaction",
      "foundryConfigOntologyDefinitionProjectionOperation",
      "operationKind !== \"foundry-config.published-draft.upsert\"",
      "commitPlatformDatasetKernelProjectionWriteBatch",
      "projectedDefinitions",
      "skippedTransactions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config ontology projections must replay published-draft transactions through the shared projection runner (${token})`);
      }
    }
    if (source.includes("foundryConfigOntologyDefinitionProjectionRebuildOperations")) {
      errors.push(`${file}: incremental Foundry Config projection runner must not rebuild all published drafts`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_imports.ts") {
    for (const token of [
      "normalizeOntologyOverlayBundle",
      "planOntologyOverlayImports",
      "validateOntologyOverlayImportBundle",
      "previewFoundryConfigOntologyOverlayImport",
      "foundry_config_ontology_overlay_import_preview",
      "diffDefinitions",
      "evaluateOntologyOverlayBundleArtifact",
      "foundryConfigPublishedRecordId",
      "getFoundryConfigPublishedDraftRecord",
      "from \"./foundry_config_types.js\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay import planning and preview diff logic must stay in the split import helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_import_writes.ts") {
    for (const token of [
      "writeFoundryConfigOntologyOverlayImportPlan",
      "foundryConfigDraftRecordOperation",
      "foundryConfigPublishedDraftRecordOperation",
      "foundryConfigOntologyDefinitionProjectionOperation",
      "foundryConfigWorkspaceLatestPublishedOperation",
      "foundryConfigOntologyOverlayApprovalOperation",
      "foundryConfigAuditEventOperation",
      "tenant",
      "commitPlatformDatasetKernelProjectionWriteBatch",
      "PostgreSQL persistence is required for Foundry Config ontology overlay import writes"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay import write operations must stay in the split write helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
    if (!source.includes("lifecycleEvent")) {
      errors.push(`${file}: Foundry Config overlay import lifecycle audit must commit with overlay state and DatasetKernel projection writes`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_approval_responses.ts") {
    for (const token of [
      "prepareFoundryConfigOntologyOverlayApproval",
      "previewFoundryConfigOntologyOverlayImport",
      "validateFoundryConfigOntologyOverlayApprovalPolicyRequest",
      "createFoundryConfigOntologyOverlayApprovalRecord",
      "ontology_overlays.approved",
      "foundry_config_ontology_overlay_approval",
      "from \"./foundry_config_types.js\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay approval response assembly must stay in the split response helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_import_results.ts") {
    for (const token of [
      "foundryConfigOntologyOverlayImportValidationFailure",
      "foundryConfigOntologyOverlayImportSkipped",
      "foundryConfigOntologyOverlayImportApprovalFailure",
      "foundryConfigOntologyOverlayImportSuccess",
      "foundry_config_ontology_overlay_import",
      "latestPublishedFields",
      "from \"./foundry_config_types.js\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay import result assembly must stay in the split result helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_types.ts") {
    for (const token of [
      "#shared/foundry-config",
      "FoundryConfigDraftRecord",
      "FoundryConfigValidationContext",
      "FoundryConfigOntologyOverlayPromotionMetadata",
      "FoundryConfigOntologyOverlayApprovalRecord",
      "FoundryConfigOntologyOverlayImportPreview",
      "FoundryConfigOntologyOverlayImportRequest",
      "FoundryConfigOntologyOverlayImportResult",
      "FoundryConfigOntologyOverlayApprovalResponse",
      "FoundryConfigWorkspaceResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config public contracts must be re-exported from the shared contract in the split types module`);
      }
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_artifacts.ts") {
    for (const token of [
      "promotionSigningSecret",
      "digestOntologyOverlayBundlePayload",
      "createOntologyOverlayPromotionMetadata",
      "evaluateOntologyOverlayBundleArtifact",
      "timingSafeEqual",
      "canonicalJson"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay artifact digest/signature logic must stay in the split artifact helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_draft_store.ts") {
    for (const token of [
      "writeFoundryConfigDraftRecord",
      "writeFoundryConfigPublishedDraftRecord",
      "getFoundryConfigPublishedDraftRecord",
      "getFoundryConfigDraftRecord",
      "listFoundryConfigDraftRecords",
      "listPublishedFoundryConfigOntologyDrafts",
      "listPublishedFoundryConfigDraftRecords",
      "encodeFoundryConfigDraftCursor",
      "encodeFoundryConfigPublishedDraftCursor",
      "FOUNDRY_CONFIG_DRAFT_PAGE_LIMIT",
      "FOUNDRY_CONFIG_PUBLISHED_DRAFT_PAGE_LIMIT",
      "seenCursors.has(nextCursor)",
      "foundry-config.draft.upsert",
      "foundry-config.published-draft.upsert",
      "foundryConfigPublishedRecordId",
      "requireFoundryConfigDraftPersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config draft and published persistence must stay in the split draft store`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
    if (source.includes("Math.max(50, Math.min((options.limit ?? 50) * 2, 500))")) {
      errors.push(`${file}: Foundry Config draft listing must page through persistence cursors instead of relying on a widened single-page read`);
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_workspace.ts") {
    for (const token of [
      "foundryConfigWorkspaceRoot",
      "setFoundryConfigWorkspaceLatestPublished",
      "getFoundryConfigWorkspaceLatestPublished",
      "foundryConfigWorkspaceLatestPublishedOperation",
      "persistenceService.writeBatch",
      "persistenceService.foundryConfig.getWorkspaceLatestPublished"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config workspace pointer persistence must stay in the split workspace helper`);
      }
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_audit.ts") {
    for (const token of [
      "appendFoundryConfigAuditEvent",
      "persistenceService.writeBatch",
      "foundryConfigAuditEventOperation",
      "foundry_config.event",
      "draftId: stringValue(event.draftId) || undefined"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config audit persistence must stay in the split audit helper`);
      }
    }
  }

  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_approvals.ts") {
    for (const token of [
      "writeFoundryConfigOntologyOverlayApproval",
      "listFoundryConfigOntologyOverlayApprovals",
      "createFoundryConfigOntologyOverlayApprovalRecord",
      "resolveFoundryConfigOntologyOverlayImportApproval",
      "foundry-config.overlay-approval.upsert",
      "foundryConfigOntologyOverlayApprovalOperation",
      "digestVerified",
      "signatureVerified",
      "validateFoundryConfigOntologyOverlayApprovalPolicyRequest",
      "foundryConfigApprovalPolicyDefaults",
      "effectiveApprovalPolicyBody",
      "validateApprovalPolicyBinding",
      "requireChangeTicket",
      "requireSeparateImporter",
      "requireRuntimeBinding",
      "approvalTtlSeconds",
      "expiresAt",
      "sourceRuntimeId",
      "targetRuntimeId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay approval persistence and import policy must stay in the split approval helper`);
      }
    }
    if (source.includes("from \"./foundry_config.js\"")) {
      errors.push(`${file}: Foundry Config split helpers must import contracts from foundry_config_types.ts, not the main service`);
    }
  }

  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "/api/foundry-config/ontology-overlays/export",
      "/api/foundry-config/ontology-overlays/preview",
      "/api/foundry-config/ontology-overlays/approve",
      "/api/foundry-config/ontology-overlays/approvals",
      "/api/foundry-config/ontology-overlays/import",
      "exportOntologyOverlays",
      "previewOntologyOverlayImport",
      "approveOntologyOverlayImport",
      "listOntologyOverlayApprovals",
      "importOntologyOverlays"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config routes must expose ontology overlay export/import`);
      }
    }
  }

  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of [
      "exportOntologyOverlays()",
      "previewOntologyOverlayImport(body: FoundryConfigOntologyOverlayImportRequest)",
      "approveOntologyOverlayImport(body: FoundryConfigOntologyOverlayImportRequest)",
      "listOntologyOverlayApprovals(options: { limit?: number } & PlatformTenantScope)",
      "importOntologyOverlays(body: FoundryConfigOntologyOverlayImportRequest)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PlatformFoundryConfigService must expose ontology overlay export/import`);
      }
    }
    if (!source.includes("validateRegistry(): PlatformActionRegistryValidationResult")) {
      errors.push(`${file}: PlatformActionService must expose platform action registry validation diagnostics`);
    }
  }

  if (file === "apps/api/src/core/runtime/control_plane_services.ts" && !source.includes("FoundryConfigValidationContext")) {
    errors.push(`${file}: Foundry Config service must accept active ontology validation context`);
  }
  if (file === "apps/api/src/routes/action_registry_routes.ts" && !source.includes("/api/action-types/registry-validation")) {
    errors.push(`${file}: action routes must expose platform action registry validation diagnostics`);
  }
  if (file === "apps/api/src/routes/persistence.ts" && !source.includes("/api/runtime/persistence/summary")) {
    errors.push(`${file}: persistence routes must expose usage summary diagnostics`);
  }
  if (file === "apps/api/src/routes/projections.ts") {
    for (const token of [
      "/api/runtime/projections",
      "/api/runtime/projections/drain",
      "runMatch",
      "context.projections.listWorkers()",
      "context.projections.runWorker(workerId)",
      "context.projections.drain",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "projection worker drain requires platform admin permission"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection worker routes must expose admin-gated list/run/drain operations (${token})`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file)) {
    for (const token of [
      "handleProjectionRoutes",
      "core.projections",
      "\"projections\"",
      "/api/runtime/projections"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform route registry must mount projection worker routes through runtime capabilities (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_business_capability_validation.ts" && !source.includes("validateRegistry()")) {
    errors.push(`${file}: business capability validation must consume PlatformActionService.validateRegistry()`);
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts" && !source.includes("/api/action-types/registry-validation")) {
    errors.push(`${file}: runtime capabilities must advertise action registry validation diagnostics`);
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts" && !source.includes("/api/runtime/persistence/summary")) {
    errors.push(`${file}: runtime capabilities must advertise persistence usage summary diagnostics`);
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts" && (!source.includes("core.projections") || !source.includes("/api/runtime/projections/drain"))) {
    errors.push(`${file}: runtime capabilities must advertise projection worker operations`);
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts" && (!source.includes("/api/foundry-config/ontology-overlays/preview") || !source.includes("/api/foundry-config/ontology-overlays/approve"))) {
    errors.push(`${file}: runtime capabilities must advertise Foundry Config ontology overlay export/import routes`);
  }
}
