import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceContainsToken
} from './platform_feature_check_helpers.mjs';

export function checkDataConnectionFrontendBoundaries(file, source, errors) {
  if (file === "apps/foundry-web/src/features/data-connection/panels/SyncPlanner.tsx") {
    for (const token of [
      'schedule.status === "active" && schedule.lastStatus === "blocked"',
      'dataConnection.syncScheduleRetryScheduled',
      'dataConnection.syncScheduleLastResult',
      "schedule.diagnostics[0]",
      'dataConnection.syncScheduleRecheck',
      'schedule.status === "active" ? syncScheduleTimeLabel',
      'counts.selected > 1 && !bulkScheduleArmed',
      'dataConnection.syncScheduleConfirmBulk',
      'dataConnection.syncScheduleCadence',
      'onScheduleIntervalChange(Number(event.currentTarget.value))',
      'dataConnection.syncScheduleMixedCadence',
      'counts.selected === 0 || syncScheduleIntervalMixed',
      'dataConnection.syncScheduleConfirmRunDue',
      'visibleDueCount === 0',
      'dataConnection.syncScheduleConfirmRemove',
      'onRemoveSchedule?.(schedule)'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: active schedules waiting after a failed execution must expose retry and diagnostic state (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionOperationsModel.ts") {
    if (!source.includes('runnableIds.size === 1 ? new Set(runnableIds) : new Set()')) {
      errors.push(`${file}: planner must auto-select a single runnable sync without silently selecting every sync on multi-sync sources`);
    }
    for (const token of ["syncPlannerScheduleCadence", "intervals.size === 1", "mixed: intervals.size > 1"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: planner cadence must hydrate from one saved interval and surface mixed saved intervals (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts") {
    for (const token of ["sourceType.id ===", "sourceType.id !==", "switch (sourceType.id)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source creation fields and defaults must come from sourceType.configuration, not frontend source-type branches (${token})`);
      }
    }
    for (const token of ["sourceType.configuration?.fields", "sourceType.configuration?.credentialModes", "sourceType.configuration?.defaultConnectionMode", "sourceWizardConnectionDetailsReady", "field.required"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source creation must consume the authoritative source type configuration contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts") {
    if (source.includes("const connectionDetailsReady = true")) {
      errors.push(`${file}: source creation must not treat empty connector configuration as complete`);
    }
    for (const token of [
      "sourceWizardConnectionDetailsReady({",
      "connectionFields",
      "connectionModes: sourceType.configuration?.connectionModes",
      "credentialFields",
      "credentialAlreadyConfigured"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source completion must be derived from the authoritative required field contract (${token})`);
      }
    }
    for (const token of [
      "setSavedWizardSource(nextSavedSource)",
      "sourceCredentialSaveFailureMessage(error)",
      "dataConnection.sourceCredentialSaveFailedAfterSourceSaved"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: credential provisioning failures must preserve and disclose the already-saved source configuration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/SourceWizardFooter.tsx" && source.includes("dataConnection.createSourceAndContinue")) {
    errors.push(`${file}: the name step must not claim a source was created before the connection details are persisted`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/SourceWizardGenericConnectionStep.tsx") {
    for (const token of ["connectionModes.map", "setConnectionMode(mode)", "ButtonGroup", "sourceConnectionModeLabel(mode)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source topology selection must render only authoritative connection modes (${token})`);
      }
    }
    if (!source.includes('autoComplete={field.type === "secret" ? "new-password" : "off"}')) {
      errors.push(`${file}: source credential inputs must prevent browser credential autofill`);
    }
    if (source.includes('i18n.t("dataConnection.encrypted")')) {
      errors.push(`${file}: unsaved credential input must not be labeled as already encrypted`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/SourceWizardSummaryStep.tsx") {
    for (const token of ['onOpenLiveSource(source, "exploreSource")', 'onOpenLiveSource(source, "overview")']) {
      if (!source.includes(token)) {
        errors.push(`${file}: summary Explore and Open Source actions must route to distinct source tabs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/catalog/source_type_configuration.ts") {
    for (const token of [
      'sourceType.workerSupport.includes("foundry_worker")',
      'sourceType.workerSupport.includes("agent_worker")',
      'sourceType.workerSupport.includes("local_runtime")',
      "requiredField(",
      'version: "2"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector setup contracts must publish required fields and worker-backed connection modes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/catalog/source_type_catalog.ts" && !source.includes("sourceTypeConfiguration(sourceType)")) {
    errors.push(`${file}: every platform source type must publish its authoritative source configuration contract`);
  }
  if (file === "apps/api/src/routes/data_connection_source_routes.ts" && !source.includes("validateDataConnectionCreateSourceRequest(body, sourceType)")) {
    errors.push(`${file}: source creation must validate requests against the authoritative source type configuration contract`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx") {
    for (const token of ["emptyDataConnectionRegistry", "dataConnectionRegistryForDisplay", 'version: "pending"']) {
      if (source.includes(token)) {
        errors.push(`${file}: a missing Data Connection registry must render loading or failure, not a synthetic successful empty registry (${token})`);
      }
    }
    for (const token of ["dataConnectionRegistryLoadState", "if (!registry)", "registryError"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection must gate workspace rendering on an authoritative registry (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts") {
    const timeoutBody = source.match(/export function withFoundryRuntimeLoadTimeout[\s\S]*?\n\}/u)?.[0] ?? "";
    if (!timeoutBody.includes("reject(new Error(") || timeoutBody.includes("resolve(null)")) {
      errors.push(`${file}: runtime registry timeouts must reject explicitly instead of resolving as absent data`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/DataConnectionHome.tsx") {
    if (source.includes("source.health.lastCheckedAt")) {
      errors.push(`${file}: Last viewed must come from persisted source access records, not connector health timestamps`);
    }
    for (const token of ["sourceAccesses", "lastViewedAt ? formatConnectionDate(lastViewedAt"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection recents must render authoritative source access records (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useDataConnectionHomeController.ts") {
    for (const token of ["recentSourceIds", "projectSavedSources", "sourceTimestamp(", "health.lastCheckedAt"]) {
      if (source.includes(token)) {
        errors.push(`${file}: recent sources must not use local ids, saved-source insertion, or health timestamps (${token})`);
      }
    }
    if (!source.includes("DataConnectionSourceAccessRecord")) {
      errors.push(`${file}: recent source ordering must consume the shared persisted access contract`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionWorkbenchController.ts") {
    for (const token of ["localStorage", "readRecentSourceIds", "writeRecentSourceIds", "recentSourceIds"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source opening must not maintain browser-local recent state (${token})`);
      }
    }
    if (!source.includes("onSourceOpened(source.id)")) {
      errors.push(`${file}: every source opening path must emit an authoritative access mutation`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionSourceAccessController.ts") {
    for (const token of ["loadDataConnectionSourceAccesses", "recordDataConnectionSourceAccess", "setError", "setAccesses"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source access controller must use backend persistence and explicit error state (${token})`);
      }
    }
    if (source.includes("localStorage")) {
      errors.push(`${file}: source access state must not use browser persistence`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionPreviewModel.ts") {
    for (const token of [
      "preview?.fields.length ? preview.fields : requestFields",
      "preview?.rows ?? []",
      "preview?.rowCount ?? rows.length",
      "source?.health.summary"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: source preview panels must not synthesize fields, rows, counts, or summaries when connector preview evidence is absent (${token})`);
      }
    }
    for (const token of ['status: "idle" | "loading" | "error" | "ready"', "rowCount: number | null", "requires connector preview evidence"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source preview panel model must expose an explicit evidence state (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionModel.tsx") {
    for (const token of ["return syncTarget || source.id", "`object-${index + 1}`", "`redis-key-${index + 1}`", "?? activeSyncs[index]"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source explorer resource identities must come from connector preview or exact sync evidence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionOperationsModel.ts") {
    for (const token of [
      "run.objectRefs.map(readinessObjectRefLabel)",
      "i18n.t(\"dataConnection.syncScope\")",
      "sourceId: run.sourceId",
      "source.objectRefs",
      "sync.connectorSourceId",
      "sourceIds.has(operation.scope.sourceId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: sync run operation history must expose persisted object scope and retain source ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/source-live/SourceLivePage.tsx") {
    for (const token of [
      "): Promise<boolean> {",
      "const completed = await onRunSync(sync, options);",
      "return completed;"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source-level sync wrappers must return the governed execution outcome so Explore Source cannot report a successful run as failed (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionPreviewController.ts") {
    for (const token of ["sourceSchemaFailed", "sourcePreviewLoading", "sourcePreviewFailed", "previewStatus"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source preview controller must distinguish loading and failure from confirmed empty previews (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useSourceLivePageController.ts") {
    const objectPreviewBody = source.match(/async function loadObjectPreview\(\)[\s\S]*?\n    \}/u)?.[0] ?? "";
    for (const token of ["schema?.fields ?? []", "setResourcePreviewSchema(null);\n      }\n\n      const previewRequest"] ) {
      if (objectPreviewBody.includes(token)) {
        errors.push(`${file}: Explore Source must not request a preview after schema failure or substitute an empty field list (${token})`);
      }
    }
    if (!objectPreviewBody.includes("previewRequestModel(schema.fields, 7)")) {
      errors.push(`${file}: Explore Source preview requests must be derived from the authoritative connector object schema`);
    }
    for (const token of ["resourceDiscoveryLoading", "resourceDiscoveryFailed", "setResourceDiscoveryFailed(true)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector resource discovery must expose loading and failure instead of projecting an empty successful list (${token})`);
      }
    }
    for (const token of [
      'source.status === "blocked"',
      'source.runtime === "postgres_client" && source.status !== "ready"',
      "!projectId || !sourceTypeId || sourceExploreBlocker",
      "!sourceTypeId || !objectRef || sourceExploreBlocker"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: blocked source exploration must suppress connector discovery and preview while preserving partial Windchill coverage (${token})`);
      }
    }
    if (source.includes("postgresExploreBlocked")) {
      errors.push(`${file}: source exploration health must not be exposed as a PostgreSQL-only UI contract`);
    }
    for (const token of [
      "candidate.connectorSyncId === syncId || candidate.id === syncId",
      "discoveredSyncExecutionRef(syncId, source)",
      "onRunSync(item.sync, { objectRefs: item.objectRefs })",
      "syncPaneResources.filter((resource) => !savedResourceIds.has(resource.id))",
      "setLastSyncScopeResources(syncPaneResources)",
      ": lastSyncScopeResources",
      "setSavedResourceIds((current) =>",
      "}, [source.id, sourceTypeId]);",
      "...sourceTypeObjectRefs(sourceTypeId, source.objectRefs)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Explore Source execution must resolve projected sync identity, persist object scope, and use the governed plan/run controller (${token})`);
      }
    }
    for (const token of ["requestDataConnectionSyncRun", '\"snapshot\", { dryRun: false }']) {
      if (source.includes(token)) {
        errors.push(`${file}: Explore Source must not bypass governed sync planning or force a connector-independent snapshot transaction (${token})`);
      }
    }
    if (source.includes("[source.id, source.objectRefs, sourceTypeId]")) {
      errors.push(`${file}: saving object scope on the same source must merge saved evidence without erasing the in-flight or completed sync result`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of ["createDataConnectionSourceAccessStore", "listSourceAccesses", "recordSourceAccess"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection service must own persisted source access behavior (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_catalog_routes.ts") {
    for (const token of [
      "/api/data-connection/source-accesses",
      "/api/data-connection/sources/:sourceId/access"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose project-scoped source access APIs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_routes.ts") {
    for (const token of [
      "/api/data-connection/sources/:sourceId",
      "deleteSourceCredential",
      "deleteSourceSyncSchedules",
      'syncConfigurations: "archived"',
      "data connection source credential cleanup failed",
      "data connection source sync schedule cleanup failed",
      'mirrorHistory: "retained"',
      'auditHistory: "retained"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose project-scoped source access APIs (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts") {
    for (const token of ["buildSourceWizardDraftSource", "writeSourceWizardDraft", ".catch(() => null)", "fallbackFolder"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source wizard must use project draft and output-folder services without browser/local fallbacks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceWizardDraftPersistence.ts") {
    for (const token of ["localStorage", "getItem(", "setItem(", "removeItem(", "?? fallback"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source wizard draft persistence must remain project-backed (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionPreviewModel.ts" && source.includes("connectorProfileSyncIdsForSource")) {
    errors.push(`${file}: source detail syncs must use backend-projected source.syncIds instead of frontend connector profile fallback`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionOperationsController.ts") {
    for (const token of ["sync.connectorSyncId ?? sync.id", "displaySyncIds: string[] = syncIds"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projected Sync execution must use connector identity while retaining project display progress (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/SourceLiveDatasetPreview.tsx") {
    for (const token of ["demoDatasetPreviewColumns", "demoDatasetPreviewRows", "demoPostgresExplorerResources", "datasetPreviewRid", "datasetPreviewFileSize"]) {
      if (source.includes(token)) {
        errors.push(`${file}: sync preview must render backend preview data and must not synthesize dataset identity, files, size, schema, or rows (${token})`);
      }
    }
    if (!source.includes('i18n.t("dataConnection.previewUnavailable")')) {
      errors.push(`${file}: missing sync preview data must render an explicit unavailable state`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useSourceLivePageController.ts") {
    for (const token of [
      'setSyncBuildView("loadingSyncs")',
      'setSyncBuildView("loadingDataset")',
      'setDatasetSchemaState("loadingSchema")',
      'name: "object_ref"',
      "setSyncBuildElapsedSeconds",
      "setPostgresSourceSaved(true)",
      "savePostgresSourceSettings",
      "demoPostgresExplorerResources"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: sync workflow must not use timer-driven builds, browser-local save success, or fabricated connector resources (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts") {
    for (const token of [
      'useState("training-password")',
      'useState("database.sandbox.training.palantir.com")',
      'useState("postgres_user")',
      '["existing-postgres-training"]',
      'MIIDdzCCAl+gAwIBAgIEbW9jaw==',
      'postgresHost.trim() ||'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: new source wizard must not prefill PostgreSQL credentials, endpoints, policies, or certificates (${token})`);
      }
    }
    for (const token of ["emptyPostgresConnectionDraft", "postgresConnectionDraftReady", "existingEgressPolicies", "appliedEgressPolicyIds", "requestEgressForm"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source creation must not retain PostgreSQL or egress configuration state without a persistence contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/SourceWizardPostgresConnectionStep.tsx") {
    for (const token of ["dataConnectionPostgresSourceWizardTutorial", "postgresTutorial.", "Data Connection Training - PostgreSQL", "database.sandbox.training.palantir.com", "postgres_user", "server-pass"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL wizard preview must reflect current form state rather than tutorial fixtures (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/source-live/SourceLivePage.tsx") {
    if (!source.includes('error instanceof Error ? error.message.trim() : ""')) {
      errors.push(`${file}: source identity update failures must expose the authoritative API detail`);
    }
    for (const token of [
      'dataConnection.viewConnectionSettings',
      'sourceProjectBinding?.configurationOwner === "project"',
      'dataConnection.projectManagedConfigurationDescription',
      'dataConnection.runtimeManagedConfigurationDescription'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connection settings must disclose project-managed versus runtime-managed read-only ownership (${token})`);
      }
    }
    for (const token of ["sourceExploreBlocker", "renderSourceExploreBlocked", 'dataConnection.sourceExplorerUnavailable']) {
      if (!source.includes(token)) {
        errors.push(`${file}: blocked connectors must share one evidence-backed source explorer unavailable state (${token})`);
      }
    }
    if (source.includes("postgresExploreBlocked")) {
      errors.push(`${file}: blocked source explorer UX must not branch on PostgreSQL identity`);
    }
    for (const token of [
      'status === "loading" ? loadingLabel',
      'const credentialRequired = status === "loading"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: credential facts must remain loading instead of fabricating unavailable or unreported values (${token})`);
      }
    }
    for (const token of [
      'sourceProjectBinding?.origin === "configured_source"',
      'sourceProjectBinding.configurationOwner === "project"',
      "sourceConfigurationEditable",
      "updateDataConnectionSourceConfiguration({",
      "sourceConfigurationSaving",
      'text={i18n.t("dataConnection.editConfiguration")}'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project-owned source configuration edits must remain ownership-gated and persist through the governed resource API (${token})`);
      }
    }
    for (const token of [
      "sourceDeleteCleanupFailed(response)",
      'dataConnection.deleteSourceCleanupFailed',
      "disabled={deleteSourceDeleted}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source deletion must surface partial credential or schedule cleanup instead of navigating away as if cleanup succeeded (${token})`);
      }
    }
    for (const token of [
      "sourceType?.configuration?.credentialModes.flatMap",
      "sourceCredentialValues[field.key]",
      "field.required",
      'autoComplete={field.type === "secret" ? "new-password" : "off"}',
      "rotateSourceCredential(uniqueCredentialFields.length ? sourceCredentialValues : undefined)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: configured source credential rotation must render and submit the source-type credential schema (${token})`);
      }
    }
    for (const token of [
      "SourceLiveBuildDetails",
      "SourceLiveDatasetPreview",
      "renderPostgresConnectionSettings",
      "renderPostgresSourceSavedToast",
      'postgresPassword || "postgres-secret"',
      "createPostgresSync",
      "demoPostgresHost",
      "demoPostgresSyncConfigurationWorkflow"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source UI must not expose fabricated PostgreSQL save, sync creation, credentials, or build completion (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts") {
    for (const token of [
      "loadAllDataConnectionMirroredDatasetRows",
      "loadAllDataConnectionSourceMirrorCheckpoints",
      "loadAllDataConnectionMirrorSchemaReviews",
      "collectCursorPages",
      'duplicateItemPolicy: "reject"',
      "maxItems: 100_000",
      "pageSignal",
      "cursorUpdatedAt",
      "cursorRowId",
      "cursorDueAt",
      "cursorCheckpointId",
      "rows.length !== expected",
      "checkpoints.length !== firstPage.summary.total",
      "reviews.length !== firstPage.summary.total"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror evidence clients must page to an exact authoritative total (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/sourceLiveSyncCheckpointModel.ts") {
    for (const token of [
      "modes: latest.mode ? [latest.mode] : []",
      "statuses: latest.status ? [latest.status] : []",
      "currentCheckpointGeneration(matching, latest)",
      "lastSuccessfulRunId === latest.lastSuccessfulRunId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: current sync checkpoint mode and status must come from the latest authoritative checkpoint (${token})`);
      }
    }
    for (const token of [
      "modes: unique(matching.map",
      "statuses: unique(matching.map"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: current sync configuration must not merge obsolete historical checkpoint modes or statuses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph.ts") {
    for (const token of ["data_connection_source_instance", "data_connection_source_health_record", "data_connection_sync_snapshot", "sourceInstances", "listSourceHealthRecords", "listSyncSnapshots"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset graph must expose Data Connection SourceInstance, source health, and SyncSnapshot nodes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/asset_graph.ts") {
    for (const token of ["PlatformAssetGraphService", "assetGraph.schema", "assetGraph.materialize", "assetGraph.latestSnapshot", "assetGraph.validate", "assetGraph.query"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset Graph route must be a thin HTTP adapter over PlatformAssetGraphService (${token})`);
      }
    }
    if (source.includes("../asset_graph/platform_asset_graph_service.js")) {
      errors.push(`${file}: Asset Graph route must consume the runtime service contract, not the concrete implementation`);
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph_service.ts") {
    for (const token of ["PlatformAssetGraphService", "PlatformRuntimeProvider", "createPlatformAssetGraphService", "materializePlatformAssetGraph", "loadPlatformAssetGraphForQuery"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset Graph service must implement the runtime facade over the graph kernels (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "readJsonBody", "sendRouteError", "../http", "../route_helpers"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Asset Graph service must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes('runtimeCapabilityService(runtime, "core.asset-graph", "assetGraph")')) {
      errors.push(`${file}: Asset Graph route contribution must resolve the first-class runtime service`);
    }
    if (source.includes("createPlatformAssetGraphService(runtime)")) {
      errors.push(`${file}: Asset Graph route contribution must not create concrete services in the route registry`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of ["PlatformAssetGraphService", "PlatformAssetGraphServiceRequest", "PlatformAssetGraphSnapshotResult", "assetGraph?: PlatformAssetGraphService"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform runtime services must expose Asset Graph as a first-class SDK facade (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"core.asset-graph"', 'service: "assetGraph"', '"/api/assets/graph/snapshots/latest"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Asset Graph through the assetGraph service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/platform_core_runtime_services.ts") {
    for (const token of ["../asset_graph/platform_asset_graph_service.js", "assetGraph: createPlatformAssetGraphService", "options.runtime"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform core runtime must compose Asset Graph as a runtime service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_ontology_schema.ts") {
    for (const token of ["data_connection_source_instance", "data_connection_source_health_record", "data_connection_sync_snapshot", "Data connection source health record", "Data connection sync snapshot"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset ontology must describe Data Connection SourceInstance, source health, and SyncSnapshot kinds (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx") {
    for (const token of [
      "function sourceFields",
      "function previewRows",
      "apiGet",
      "apiPost",
      "/api/data-connection/operations",
      "DataConnectionOperationResponse",
      "DataConnectionOperationsResponse",
      "window.localStorage"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection app shell must delegate source preview, operation audit, API, and local preference logic to shared controllers (${token})`);
      }
    }
    for (const token of [
      "source.health.configured ? \"completed\"",
      "agent.status === \"blocked\" ? \"blocked\"",
      "webhook.status === \"planned\" ? \"queued\"",
      "const validation = dataConnection.configuration.validation"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection UI must not fabricate operation success or validation status in the browser (${token})`);
      }
    }
    for (const token of ["operationLogForSource(operationLog", "operationLog={liveSourceOperationLog}"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object-level source pages must receive explicitly scoped operation history (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts") {
    for (const token of [
      "#shared/data-connection",
      "DataConnectionSourceSchemaResponse",
      "DataConnectionSourcePreviewResponse",
      "/schema",
      "/preview",
      "DataConnectionOperationResponse",
      "DataConnectionOperationsResponse",
      "/api/data-connection/operations",
      "DataConnectionSyncRunResponse",
      "/api/data-connection/syncs/run",
      "/api/data-connection/sources/",
      'mirrorHistory: "retained"',
      'syncConfigurations: "archived" | "failed"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection API client must consume shared source schema/preview, operation audit, and sync contracts from backend APIs (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionOperationsModel.ts") {
    for (const token of [
      "operationFromBackend",
      "DataConnectionOperationRecord",
      "operationHistoryRecords",
      "operationFromRun",
      "operationLogForSource",
      "operationLogForSync",
      "connectorSyncId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation UI model must map backend-owned operation audit and sync run records (${token})`);
      }
    }
    if (source.includes("fallbackBlockedOperationPayload")) {
      errors.push(`${file}: Data Connection UI must not synthesize fallback operation audit records`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionOperationsController.ts") {
    for (const token of [
      "loadDataConnectionOperationHistory",
      "requestDataConnectionOperation",
      "requestDataConnectionSyncRun",
      "operationFromBackend",
      "operationError",
      "reportOperationError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operations controller must call backend-owned operation and sync APIs through the shared client (${token})`);
      }
    }
    if (source.includes("fallbackBlockedOperationPayload")) {
      errors.push(`${file}: Data Connection request failures must use UI error state instead of fabricated operation records`);
    }
  }
}
