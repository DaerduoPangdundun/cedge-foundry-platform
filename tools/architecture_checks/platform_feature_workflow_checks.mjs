import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceWithoutComments
} from "./platform_feature_check_helpers.mjs";

export function checkWorkflowLineageBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (isPlatformRouteContributionSource(file) && !source.includes("workflowLineageRoute")) {
    errors.push(`${file}: Workflow Lineage routes must be mounted through the platform route registry`);
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes('runtimeCapabilityService(runtime, "core.workflow-lineage", "workflowLineage")')) {
      errors.push(`${file}: Workflow Lineage route contribution must resolve the first-class runtime service`);
    }
    if (source.includes("createWorkflowLineageService(runtime")) {
      errors.push(`${file}: Workflow Lineage route contribution must not create concrete services in the route registry`);
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"core.workflow-lineage"', 'service: "workflowLineage"', '"/api/workflow-lineage/relationships"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Workflow Lineage through the workflowLineage service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of ["PlatformWorkflowLineageService", "PlatformWorkflowLineageMutationContext", "workflowLineage?: PlatformWorkflowLineageService"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform runtime services must expose Workflow Lineage as a first-class SDK facade (${token})`);
      }
    }
    for (const token of ["PlatformProjectionWorkerService", "projections?: PlatformProjectionWorkerService"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform runtime services must expose projection workers as a first-class runtime service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts") {
    for (const token of ["../../workflow_lineage/workflow_lineage_service.js", "workflowLineage: createWorkflowLineageService", "options.runtime"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform core runtime must compose Workflow Lineage as a runtime service (${token})`);
      }
    }
    for (const token of [
      "createPlatformProjectionWorkerService",
      "requirePlatformProjectionWorkerPersistence",
      "createFoundryConfigOntologyDefinitionProjectionWorker",
      "projections: projectionWorkers"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform core runtime must register projection workers for transaction-driven read models (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workflow_lineage/builder/workflow_lineage_builder.ts") {
    if (!source.includes("buildWorkshopBindings")) {
      errors.push(`${file}: Workflow Lineage object/action/toolbox edges must reuse the Workshop binding resolver`);
    }
    if (!source.includes("visibleObjectBindings") || !source.includes("boundActionIds") || !source.includes("boundToolboxIds")) {
      errors.push(`${file}: Workflow Lineage visible action/toolbox nodes must be selected from Workshop bindings`);
    }
    for (const token of [
      "WORKFLOW_LINEAGE_BRANCH_DRAFT_PAGE_SIZE = 500",
      "listWorkflowLineageBranchDrafts",
      "encodeFoundryConfigDraftCursor(lastDraft)",
      "seenCursors.has(nextCursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage branch resources must page Foundry Config drafts instead of reading a fixed first page (${token})`);
      }
    }
    if (/foundryConfigService\.listDrafts\s*\(\s*\{\s*limit:\s*50\b/.test(source)) {
      errors.push(`${file}: Workflow Lineage branch resources must not stop at the first 50 Foundry Config drafts`);
    }
    for (const token of [
      "const relatedObject = objects.find",
      "const relatedToolbox = selectedToolboxes.find",
      "action.objectTypes?.some",
      "action.requiredToolboxes?.includes",
      "const actionTypes = ((actions?.actionTypes ?? []) as ActionRecord[]).slice",
      "const selectedToolboxes = toolboxes.slice"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage must not reimplement Workshop object/action/toolbox binding inference (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/workflow_lineage.ts") {
    requireProjectScopedRouteAccess(file, source, errors, "Workflow Lineage", [
      "requireWorkflowLineageProjectAccess(request, context, scope, \"write\")",
      "actor: access.actor",
      "workflowLineageSessionUser(request, context)"
    ]);
    for (const token of [
      "PlatformWorkflowLineageService",
      "workflowLineage.lineage",
      "workflowLineage.relationshipHistory",
      "workflowLineage.relationships",
      "workflowLineage.saveSettings",
      "workflowLineage.upsertRelationship",
      "workflowLineage.deleteRelationship",
      "relationshipHistoryIdFromPath"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage route must stay a thin HTTP adapter over the workflow lineage service (${token})`);
      }
    }
    for (const token of [
      "#shared/workflow-lineage",
      "WorkflowLineageSettingsSaveRequest",
      "WorkflowLineageRelationshipSaveRequest",
      "WorkflowLineageRelationshipDeleteRequest",
      "workflowLineageSettingsSaveRequestSchema",
      "workflowLineageRelationshipSaveRequestSchema",
      "workflowLineageRelationshipDeleteRequestSchema"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage route must parse request bodies with shared workflow-lineage DTOs (${token})`);
      }
    }
    if (source.includes("readJsonBody<unknown>")) {
      errors.push(`${file}: Workflow Lineage route must not parse request bodies as unknown`);
    }
    for (const token of [
      "buildWorkflowLineage",
      "readWorkflowLineageRelationshipHistory",
      "readWorkflowLineageRelationships",
      "writeWorkflowLineageSettings",
      "upsertWorkflowLineageRelationship",
      "deleteWorkflowLineageRelationship"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage route must not inline lineage builder, persistence, or relationship orchestration (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workflow_lineage/routes/route_model.ts") {
    for (const token of [
      "readWorkflowLineageSettingsSaveRequest",
      "readWorkflowLineageRelationshipSaveRequest",
      "readWorkflowLineageRelationshipDeleteRequest",
      "relationshipMutationFromRequest",
      "relationshipIdFromPath",
      "relationshipHistoryIdFromPath",
      "/history",
      "relationshipQueryFromUrl",
      "relationshipQueryLimit",
      "workflowLineageRouteErrorStatus"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage route model must own request body, path, query, and error projection (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "PlatformRuntime", "PlatformPersistenceService"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage route model must stay independent from HTTP responses and runtime services (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workflow_lineage/workflow_lineage_service.ts") {
    for (const token of [
      "PlatformWorkflowLineageService",
      "PlatformRuntimeProvider",
      "createWorkflowLineageService",
      "buildWorkflowLineage",
      "readWorkflowLineageSettings",
      "writeWorkflowLineageSettings",
      "readWorkflowLineageRelationships",
      "queryWorkflowLineageRelationships",
      "readWorkflowLineageRelationshipHistory",
      "upsertWorkflowLineageRelationship",
      "deleteWorkflowLineageRelationship",
      "resolveWorkflowLineageActor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage service must own lineage read/write use-case orchestration (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "readJsonBody", "../http"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage service must stay independent from HTTP routing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workflow_lineage/relationships/relationships.ts") {
    for (const token of [
      "readWorkflowLineageRelationshipRecordOverlay",
      "readWorkflowLineageRelationshipHistory",
      "requirePagedWorkflowLineagePersistence",
      "listAllWorkflowLineageRelationshipStates",
      "listAllWorkflowLineageRemovedEdgeStates",
      "findWorkflowLineageRelationshipStateById",
      "persistence.workflowLineage.listRelationshipHistory",
      "workflowLineage.getRelationshipsSnapshot",
      "WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE = 1000",
      "limit: WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE",
      "nextWorkflowLineagePaginationCursor",
      "pagination cursor did not advance",
      "workflow-lineage.relationships.upsert",
      "workflow-lineage.relationship.upserted",
      "workflow-lineage.relationship.deleted"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage relationship use-cases must keep aggregate compatibility state, overlay reads, and audit events (${token})`);
      }
    }
    if (/limit:\s*5000/.test(source)) {
      errors.push(`${file}: Workflow Lineage projection rebuilds must not request 5000 overlay rows per page`);
    }
    if (/\.listRelationshipStates\s*\([^)]*,\s*500\s*\)/.test(source) || /\.listRemovedEdgeStates\s*\([^)]*,\s*500\s*\)/.test(source)) {
      errors.push(`${file}: Workflow Lineage relationship reads must use paged overlay persistence instead of legacy 500-row list reads`);
    }
    if (/includeDeleted:\s*true,\s*limit:\s*500/.test(source)) {
      errors.push(`${file}: Workflow Lineage relationship history fallback must page relationship states by id instead of querying a fixed 500-row window`);
    }
  }
  if (file === "apps/api/src/workflow_lineage/relationships/relationship_operations.ts") {
    for (const token of [
      "WORKFLOW_LINEAGE_RELATIONSHIP_RECORD_TYPE",
      "WORKFLOW_LINEAGE_REMOVED_EDGE_RECORD_TYPE",
      "relationshipStateOperations",
      "workflow-lineage.relationship-state.upsert",
      "workflow-lineage.removed-edge-state.upsert",
      "workflow-lineage.relationship.upserted",
      "workflow-lineage.relationship.deleted"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage relationship operations must keep relationship-level dedicated state writes and audit events (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/WorkflowLineage.tsx") {
    if (!source.includes("./app/WorkflowLineageApp")) {
      errors.push(`${file}: Workflow Lineage root entrypoint must delegate to the app composition module`);
    }
    for (const token of ["apiDelete", "apiGet", "apiPost", "apiPut", "withProjectIdQuery"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage root entrypoint must not own HTTP transport (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx") {
    for (const token of [
      "function buildLineage",
      "function buildRuntimeSources",
      "function buildRuntimeSyncs",
      "function buildBranchResources",
      "function statusFromString",
      "function dataConnectionStatus"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: workflow lineage graph semantics must come from /api/workflow-lineage, not frontend builder logic (${token})`);
      }
    }
    // The page is intentionally a view-only composition root. Native transport
    // belongs to the controller's feature client, not in the JSX composition
    // surface. Keep the shared contract check here and validate the client
    // delegation on the controller below so a refactor does not force a
    // dead/unused client import into the page just to satisfy this guard.
    if (!source.includes("#shared/workflow-lineage")) {
      errors.push(`${file}: Workflow Lineage UI must consume the shared backend contract through its feature client`);
    }
    if (!source.includes("./graph/history/WorkflowLineageGraphHistory")) {
      errors.push(`${file}: Workflow Lineage UI must delegate graph snapshot normalization and history limits to its pure model`);
    }
    if (!source.includes("./controllers/useWorkflowLineageController")) {
      errors.push(`${file}: Workflow Lineage UI must delegate state and commands to its controller facade`);
    }
    for (const token of ["workshop/clients/workshopClient", "publishWorkshopDraft("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own Workshop bulk-publish transport (${token})`);
      }
    }
    for (const token of ["/api/model-resources", "workflowLineageModelReplacementDefinition("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own model replacement transport (${token})`);
      }
    }
    for (const token of ["/api/workshop/drafts/", "workflowLineageWorkshopFunctionUpgradePayload("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own Workshop function-upgrade transport (${token})`);
      }
    }
    for (const token of ["/ontology-resources/delete/preflight", "bulkDeleteObjectTypeIds"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own governed bulk-delete transport (${token})`);
      }
    }
    for (const token of ["bulkActionCriteriaCandidates", "workflowLineageActionCriteriaGuardrails("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own bulk action-criteria draft orchestration (${token})`);
      }
    }
    for (const token of ["bulkFunctionUpgradeCandidates", "workflowLineageFunctionUpgradePayload("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own bulk function-upgrade draft orchestration (${token})`);
      }
    }
    for (const token of ["loadSqlStudioWorkspace(", "setSqlStudioPreviewWorkspace"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own SQL Studio preview transport (${token})`);
      }
    }
    for (const token of ["apiDelete", "apiGet", "apiPut", "withProjectIdQuery", "/api/workflow-lineage"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own native HTTP transport details (${token})`);
      }
    }
    for (const token of ["type GraphEditSnapshot", "function pushGraphHistorySnapshot", "if (stack.length > 100)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage UI must not own graph-history model invariants (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/controllers/useWorkflowLineageController.ts") {
    for (const token of [
      "../client/workflowLineageClient",
      "loadWorkflowLineage(",
      "../bulk-actions/useWorkflowLineageBulkPublish",
      "../bulk-actions/useWorkflowLineageBulkModelReplacement",
      "../bulk-actions/useWorkflowLineageBulkWorkshopFunctionUpgrade",
      "../bulk-actions/useWorkflowLineageBulkDelete",
      "../bulk-actions/useWorkflowLineageBulkActionCriteria",
      "../bulk-actions/useWorkflowLineageBulkFunctionUpgrade",
      "../integrations/sql-studio/useWorkflowLineageSqlPreviewWorkspace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage controller must delegate transport and governed operations to owned feature modules (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/client/workflowLineageClient.ts") {
    for (const token of [
      "#shared/workflow-lineage",
      "apiDelete",
      "apiGet",
      "apiPut",
      "withProjectIdQuery",
      "loadWorkflowLineage",
      "saveWorkflowLineageSettings",
      "saveWorkflowLineageRelationship",
      "deleteWorkflowLineageRelationship",
      "loadWorkflowLineageRelationshipHistory",
      "/api/workflow-lineage?locale=",
      "/api/workflow-lineage/workflow",
      "/api/workflow-lineage/relationships"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage feature client must own typed, project-scoped native transport (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/graph/history/WorkflowLineageGraphHistory.ts") {
    for (const token of [
      "WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT = 100",
      "workflowLineageGraphEditSnapshot",
      "restoredWorkflowLineageGraphEditSnapshot",
      "pushWorkflowLineageGraphHistorySnapshot",
      "validNodeIds.has(nodeId)",
      "!hiddenNodeIdSet.has(nodeId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage graph-history model must own isolated snapshots, stale-node filtering, and bounded stacks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkPublish.ts") {
    for (const token of ["useState", "publishWorkshopDraft", "Promise.all", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage bulk-publish controller must own publication state and orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkModelReplacement.ts") {
    for (const token of ["/api/model-resources", "workflowLineageModelReplacementDefinition", "Promise.all", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage model-replacement controller must own model discovery and replacement orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkWorkshopFunctionUpgrade.ts") {
    for (const token of ["/api/workshop/drafts/", "workflowLineageWorkshopFunctionUpgradePayload", "Promise.all", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage Workshop function-upgrade controller must own draft update orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkDelete.ts") {
    for (const token of ["/ontology-resources/delete/preflight", "/ontology-resources/delete", "canCreateDraft", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage bulk-delete controller must own preflight and proposal orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkActionCriteria.ts") {
    for (const token of ["/api/foundry-config/drafts", "workflowLineageActionCriteriaGuardrails", "Promise.all", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage action-criteria controller must own governed draft orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/bulk-actions/useWorkflowLineageBulkFunctionUpgrade.ts") {
    for (const token of ["/api/foundry-config/drafts", "workflowLineageFunctionUpgradePayload", "Promise.all", "onReload"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage function-upgrade controller must own governed draft orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/integrations/sql-studio/useWorkflowLineageSqlPreviewWorkspace.ts") {
    for (const token of ["loadSqlStudioWorkspace", "withProjectIdQuery", "cancelled", "sourceKey"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage SQL preview hook must own scoped, cancellable preview loading (${token})`);
      }
    }
  }

  const frontendPrefix = "apps/foundry-web/src/features/workflow-lineage/";
  if (file.startsWith(frontendPrefix)) {
    const relativeFile = file.slice(frontendPrefix.length);
    if (!relativeFile.includes("/") && /\.(?:ts|tsx)$/.test(relativeFile) && relativeFile !== "WorkflowLineage.tsx") {
      errors.push(`${file}: Workflow Lineage keeps only its runtime entrypoint at the feature root`);
    }
    if ((relativeFile.startsWith("panels/") || relativeFile.startsWith("home/")) && /\.(?:ts|tsx)$/.test(relativeFile)) {
      for (const token of ["apiDelete", "apiGet", "apiPost", "apiPut", "withProjectIdQuery"]) {
        if (source.includes(token)) {
          errors.push(`${file}: Workflow Lineage presentation modules must delegate HTTP transport (${token})`);
        }
      }
    }
    if (relativeFile.startsWith("domain/") && /\.(?:ts|tsx)$/.test(relativeFile)) {
      for (const token of ["from \"react\"", "@blueprintjs/", "apiDelete", "apiGet", "apiPost", "apiPut", "window.", "document.", "navigator.", "localStorage", "sessionStorage"]) {
        if (source.includes(token)) {
          errors.push(`${file}: Workflow Lineage domain modules must remain pure (${token})`);
        }
      }
    }
  }
}

export function checkWorkshopBindingsBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (isPlatformRouteContributionSource(file) && !source.includes("workshopRoute")) {
    errors.push(`${file}: Workshop routes must be mounted through a runtime-aware route contribution so bindings can use ontology/action/tool services`);
  }
  if (isPlatformRouteContributionSource(file) && !source.includes('runtimeCapabilityService(runtime, "core.objects", "objects")')) {
    errors.push(`${file}: Workshop route contribution must pass core.objects so publish validation can verify saved ObjectSets`);
  }
  if (isPlatformRouteContributionSource(file)) {
    for (const token of [
      'runtimeCapabilityService(runtime, "core.ontology", "ontology")',
      'runtimeCapabilityService(runtime, "core.actions", "actions")',
      'runtimeCapabilityService(runtime, "core.tools", "tools")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop route contribution must pass ontology/action/tool services for publish contract validation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/workshop.ts") {
    if (!source.includes("buildWorkshopBindings") || !source.includes("/api/workshop/bindings")) {
      errors.push(`${file}: Workshop routes must expose backend-owned object/action/toolbox bindings`);
    }
    if (!source.includes("buildWorkshopPublishedAppsResponse") || !source.includes("/api/workshop/apps")) {
      errors.push(`${file}: Workshop routes must expose backend-owned published application read models`);
    }
    for (const token of [
      "WorkshopDraftListResponse",
      "WorkshopDraftLoadResponse",
      "WorkshopDraftSaveResponse",
      "WorkshopDraftPublishedResponse",
      "WorkshopPublishedAppListResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop routes must type draft and legacy published responses with shared workshop DTOs (${token})`);
      }
    }
    for (const token of [
      "routeObjectSetAccessRequest",
      "objects?: PlatformObjectService",
      "ontology?: PlatformOntologyService",
      "actions?: PlatformActionService",
      "tools?: PlatformToolService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop publish route must delegate publish validation through the backend service (${token})`);
      }
    }
    for (const token of [
      "validateWorkshopPublishPayload",
      "validation = await validateWorkshopPublishPayload",
      "published: await workshop.publishDraft"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop publish route must not inline publish validation or publish orchestration (${token})`);
      }
    }
    for (const token of [
      "sendJson(response, {\\n        ok: true,\\n        drafts:",
      "sendJson(response, {\\n        ok: true,\\n        apps:",
      "sendJson(response, {\\n          ok: true,\\n          draftId,\\n          draft",
      "sendJson(response, {\\n          ok: true,\\n          draftId,\\n          published",
      "sendJson(response, {\\n          ok: true,\\n          draft:"
    ]) {
      if (source.includes(token.replaceAll("\\n", "\n"))) {
        errors.push(`${file}: Workshop routes must not inline successful draft/list responses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/workshop_publish_routes.ts") {
    for (const token of [
      "publishValidatedWorkshopDraft",
      "validateWorkshopDraftForPublish",
      "routeObjectSetAccessRequest",
      "objects?: PlatformObjectService",
      "ontology?: PlatformOntologyService",
      "actions?: PlatformActionService",
      "tools?: PlatformToolService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop publish route module must delegate publish validation through the backend service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workshop/workshop.ts") {
    for (const token of ["MANUFACTURING_DEMO_PROJECT", "DEFAULT_WORKSHOP_PROJECT_ID"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop service must not default drafts or published apps to the manufacturing demo project (${token})`);
      }
    }
    if (!source.includes("workshop draft save requires projectId")) {
      errors.push(`${file}: Workshop service must require explicit projectId for draft saves`);
    }
    for (const token of [
      "getResourceCreateOperations",
      "createOperations",
      "atomic Workshop project resource creation is unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop records and implicit project resources must be prepared and committed in one batch (${token})`);
      }
    }
    if (source.includes("projects.createResource(")) {
      errors.push(`${file}: Workshop implicit project resources must not be committed before the Workshop record batch`);
    }
  }
  if (file === "apps/api/src/workshop/workshop_publish_service.ts") {
    for (const token of [
      "#shared/workshop",
      "PlatformWorkshopService",
      "PlatformObjectSetAccessRequest",
      "validateWorkshopPublishPayload",
      "publishValidatedWorkshopDraft",
      "workshop.getDraft",
      "workshop.publishDraft",
      "objectSetAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop publish service must own validation and publish orchestration (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "readJsonBody", "sendJson", "sendRouteError", "../http", "../route_helpers", "objectSetAccessRequest("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop publish service must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"core.workshop"', 'service: "workshop"', '"/api/workshop/apps"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Workshop service route ${token}`);
      }
    }
  }
  if (file === "apps/api/src/workshop/workshop_apps.ts") {
    for (const token of [
      "#shared/workshop",
      "WorkshopDraftPayload",
      "WorkshopPublishedAppsResponse",
      "WorkshopPublishedAppReference",
      "normalizeWorkshopDraftPayload",
      "workshopPublishedAppSummary",
      "objectTypeIds",
      "actionTypeIds",
      "savedObjectSetIds",
      "references",
      "assetReferences",
      "ontology_object_type",
      "saved_object_set",
      "action_type",
      "widgetKinds",
      "workshop.published"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop published app read model must expose normalized application asset metadata (${token})`);
      }
    }
  }
  if (file === "apps/api/src/workshop/workshop_publish_validation.ts") {
    for (const token of [
      "#shared/workshop",
      "WorkshopDraftPayload",
      "WorkshopPublishValidationResult",
      "validateAndCompileWorkshopModule",
      "PlatformOntologyService",
      "PlatformActionService",
      "PlatformToolService",
      "savedObjectSetId",
      "getSavedObjectSet",
      "objectTypeId",
      "actionId",
      "requiredToolboxIds",
      "toolboxId",
      "toolName",
      "ObjectSet variable references a missing saved ObjectSet"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop publish validation must enforce saved ObjectSet, ontology, action, toolbox, and tool contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx") {
    for (const token of [
      "function actionTargetsObject",
      "function toolboxSupportsObject",
      "actionRequiredContext",
      "objectTypeTools("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop object/action/toolbox bindings must come from /api/workshop/bindings, not frontend inference (${token})`);
      }
    }
    if (!source.includes("#shared/workshop")) {
      errors.push(`${file}: Workshop UI must consume shared backend binding contracts`);
    }
    const workshopObjectSetBoundaryIsWired = source.includes("savedObjectSetId")
      || source.includes("loadWorkshopSavedObjectSet")
      || (source.includes("bindMissingSavedObjectSets") && source.includes("useWorkshopDraftActions"));
    if (!workshopObjectSetBoundaryIsWired) {
      errors.push(`${file}: Workshop object variables must be backed by saved backend ObjectSets before publish`);
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/clients/workshopClient.ts") {
    for (const token of [
      "/api/workshop/bindings",
      "/api/object-sets/save",
      "normalizeWorkshopDraftPayload",
      "#shared/applications",
      "PlatformApplicationsResponse",
      "/api/apps?producer=workshop"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop UI must consume shared backend binding contracts and publish APIs (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/controllers/useWorkshopDraftActions.ts") {
    for (const token of [
      "workshopPublishValidationFromError",
      "publishValidation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop UI must surface backend publish validation details (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/workshopTypes.ts" && !source.includes("WorkshopDraftPayload")) {
    errors.push(`${file}: Workshop UI must surface backend publish validation details (WorkshopDraftPayload)`);
  }
  if (file === "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx") {
    for (const token of [
      "WorkshopPublishValidationResult",
      "publishValidation",
      "workshopPublishValidationFromError",
      "selectPublishedApp"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop UI must surface backend publish validation details (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/components/WorkshopCanonicalWorkspace.tsx"
    && !source.includes("WorkshopPublishValidationPanel")) {
    errors.push(`${file}: Workshop UI must surface backend publish validation details (WorkshopPublishValidationPanel)`);
  }
  if (file === "apps/foundry-web/src/features/workshop/controllers/useWorkshopResourceLifecycleController.ts") {
    for (const token of [
      'type: "platformApplication"',
      "assetReferences",
      "referenceCount",
      "loadPublishedAppIntoEditor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop published-app selection must preserve the global platformApplication asset contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/components/inspector/WorkshopInspector.tsx") {
    if (!source.includes("publishValidation")) {
      errors.push(`${file}: Workshop inspector must render backend publish validation details (publishValidation)`);
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/components/WorkshopInspector.tsx") {
    for (const token of [
      "WorkshopPublishValidationResult",
      "workshop-validation-panel",
      "publishValidation.summary.errors",
      "publishValidation.summary.warnings",
      "publishValidation.summary.objectTypes",
      "publishValidation.summary.actions",
      "publishValidation.summary.toolboxes",
      "publishValidation.summary.tools",
      "WorkshopValidationIssue"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop inspector must render backend publish validation details (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/workshop.ts") {
    for (const token of [
      "WORKSHOP_DRAFT_SCHEMA_VERSION",
      "WORKSHOP_WIDGET_KINDS",
      "WorkshopDraftPayload",
      "WorkshopObjectSetVariable",
      "WorkshopPlacedWidget",
      "normalizeWorkshopDraftPayload",
      "WorkshopPublishedAppReferenceKind",
      "WorkshopPublishedAppReference",
      "WorkshopPublishedAppReferences",
      "ontology_object_type",
      "saved_object_set",
      "action_type",
      "assetReferences"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop contract must expose app-to-ontology/ObjectSet/action references (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/business-capabilities.ts") {
    for (const token of [
      "platformApplication",
      "nestedStringArrayField",
      "ontologyObjectTypes",
      "actionTypes",
      "tools",
      "businessCapabilitiesForObjectType",
      "businessCapabilitiesForActionType",
      "businessCapabilitiesForTool"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: published app selections must map ontology/action/tool references to business capabilities (${token})`);
      }
    }
    for (const legacyType of ['selection.type === "workshopPublishedApp"', 'selection.type === "agentPublishedApp"']) {
      if (source.includes(legacyType)) {
        errors.push(`${file}: frontend app capability mapping must consume only global platformApplication selections, not ${legacyType}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/shared/inspector-model.ts") {
    for (const token of [
      "platformApplication",
      "payloadNestedArrayCount",
      "assetReferences",
      "ontologyObjectTypes",
      "savedObjectSets",
      "actionTypes",
      "tools",
      "inspector.referenceCount"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: selection inspector must expose published app asset reference counts (${token})`);
      }
    }
    for (const legacyType of ['selection.type === "workshopPublishedApp"', 'selection.type === "agentPublishedApp"']) {
      if (source.includes(legacyType)) {
        errors.push(`${file}: selection inspector must consume only global platformApplication assets, not ${legacyType}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/components/layout/InspectorPane.tsx") {
    for (const token of [
      "#shared/applications",
      "PlatformApplicationDetailCard",
      "asPlatformApplication",
      "dependenciesFor",
      "versionHistory",
      "producerDetailRoute",
      "selectionForDependency"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Inspector must consume PlatformApplicationDetail dependencies directly (${token})`);
      }
    }
    for (const legacyType of ['selection.type === "workshopPublishedApp"', 'selection.type === "agentPublishedApp"']) {
      if (source.includes(legacyType)) {
        errors.push(`${file}: Inspector must not restore producer-local published app selection branches (${legacyType})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/App.tsx") {
    for (const token of [
      "#shared/applications",
      "applicationRegistry",
      "/api/apps?limit=50",
      "PlatformApplicationResponse",
      "/api/apps/${encodeURIComponent(nextSelection.id)}",
      "scope.projectId ?? projectContext?.id",
      "handleSelect",
      "hasRuntimeService(runtime, \"applications\")"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry shell must load the global application registry and upgrade platformApplication selections through /api/apps/:id (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/overview/Overview.tsx") {
    for (const token of [
      "applicationRegistry",
      "data.applicationRegistry?.apps",
      "platformApplication",
      "selectionType: \"platformApplication\"",
      "home.publishedApplicationDetail"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry home recents must expose published apps as global platformApplication assets (${token})`);
      }
    }
  }
}
