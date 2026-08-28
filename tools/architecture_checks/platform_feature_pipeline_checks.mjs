import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceWithoutComments
} from "./platform_feature_check_helpers.mjs";
import { checkPipelinePreviewModelBoundary } from "./platform_feature_pipeline_preview_model_checks.mjs";

export function checkPipelinePreviewBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (/^apps\/foundry-web\/src\/features\/pipeline\/[^/]+\.(?:ts|tsx|css)$/u.test(file)
    && !new Set([
      "apps/foundry-web/src/features/pipeline/PipelineBuilder.tsx",
      "apps/foundry-web/src/features/pipeline/PipelineBuilderRuntime.tsx"
    ]).has(file)) {
    errors.push(`${file}: Pipeline feature root is reserved for public runtime entrypoints; place implementation files in a domain directory`);
  }
  if (file === "packages/shared/src/pipeline.ts") {
    if (!source.includes('from "./pipeline_resource.js"')) {
      errors.push(`${file}: Pipeline protocol must re-export its lightweight resource identity boundary`);
    }
    if (!source.includes("security: DataConnectionSecurityMarkings")) {
      errors.push(`${file}: Pipeline preview and deployment provenance must carry data markings`);
    }
  }
  if (file === "packages/shared/src/pipeline_resource.ts") {
    for (const token of [
      "export const DATA_PIPELINE_RESOURCE_TYPE",
      "export type PipelineResourceType = typeof DATA_PIPELINE_RESOURCE_TYPE"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline resource identity boundary must own the project resource type (${token})`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file) && !source.includes("pipelineRoute")) {
    errors.push(`${file}: Pipeline graph/preview routes must be mounted through the platform route registry`);
  }
  if (file === "apps/api/src/routes/pipeline.ts") {
    requireProjectScopedRouteAccess(file, source, errors, "Pipeline", [
      "requirePipelineProjectAccess(request, url, context, \"write\")",
      "savedBy: requirePipelineActor(access)",
      "deployedBy: requirePipelineActor(access)"
    ]);
    for (const token of [
      "PlatformPipelineService",
      "projectContextFiltersFromUrl",
      "requireRouteProjectAccess",
      "context.pipeline.graph",
      "context.pipeline.preview",
      "context.pipeline.workspace",
      "context.pipeline.saveWorkspace",
      "context.pipeline.deployWorkspace",
      "pipelineGraphRequestBodySchema",
      "pipelinePreviewRequestBodySchema",
      "pipelineWorkspaceSaveRequestBodySchema",
      "pipelineWorkspaceDeployRequestBodySchema"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline route must be a thin HTTP adapter over PlatformPipelineService (${token})`);
      }
    }
    for (const token of [
      "../pipeline/graph.js",
      "../pipeline/preview.js",
      "../pipeline/workspace.js",
      "buildPipelineGraph",
      "buildPipelinePreview",
      "loadPipelineWorkspace",
      "savePipelineWorkspace",
      "deployPipelineWorkspace",
      "PlatformDataConnectionService"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline route must not import concrete pipeline domain services (${token})`);
      }
    }
  }
  if (file === "apps/api/src/pipeline/core/service.ts") {
    for (const token of [
      "#shared/pipeline",
      "PlatformPipelineService",
      "PlatformDataConnectionService",
      "PlatformProjectService",
      "createPipelineService",
      "buildPipelineGraph",
      "buildPipelinePreview",
      "loadPipelineWorkspace",
      "savePipelineWorkspace",
      "deployPipelineWorkspace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline service must compose graph, preview, and project-resource workspace kernels behind a runtime facade (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "readJsonBody", "sendRouteError", "../http", "../route_helpers"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline service must stay independent from HTTP route handling (${token})`);
      }
    }
    for (const token of ['pipelineDataAccessScope(filters, "read")', 'pipelineDataAccessScope(filters, "operate")']) {
      if (!source.includes(token)) errors.push(`${file}: Pipeline preview and deployment must request the correct Source access mode (${token})`);
    }
  }
  if (file === "apps/api/src/pipeline/preview/preview.ts" && !source.includes("mergePipelineSecurity")) {
    errors.push(`${file}: derived Pipeline previews must union upstream data markings`);
  }
  if (file === "apps/api/src/pipeline/core/workspace.ts") {
    for (const token of ["#shared/pipeline", "DATA_PIPELINE_RESOURCE_TYPE"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline workspace must use the shared pipeline resource type constant (${token})`);
      }
    }
    if (source.includes("const DATA_PIPELINE_RESOURCE_TYPE =")) {
      errors.push(`${file}: Pipeline workspace must not duplicate the data-pipeline resource type constant locally`);
    }
    for (const token of [
      "preparePipelineOntologyOutputs",
      "publishPipelineOntologyOutputs",
      "preparedOntologyOutputs",
      "ontologyPublication.artifacts",
      "ontologyPublication.linkPublications"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline deployment must publish Object and Link outputs through one atomic Ontology change set (${token})`);
      }
    }
    for (const legacy of [
      "preparePipelineObjectTypeOutputs",
      "publishPipelineObjectTypeOutputs",
      "preparePipelineLinkTypeOutputs",
      "publishPipelineLinkTypeOutputs"
    ]) {
      if (source.includes(legacy)) {
        errors.push(`${file}: Pipeline deployment must not restore per-output Foundry Config publication (${legacy})`);
      }
    }
  }
  if (new Set([
    "apps/api/src/pipeline/outputs/object_type_output.ts",
    "apps/api/src/pipeline/outputs/link_type_output.ts"
  ]).has(file)) {
    for (const token of ["createDraft(", "createObjectTypeDraft(", "publishDraft(", "Promise.all("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline output contracts must not own Foundry Config mutation or fanout (${token})`);
      }
    }
  }
  if (file === "apps/api/src/pipeline/outputs/ontology_output_publication.ts") {
    for (const token of [
      "preparePipelineOntologyOutputs",
      "publishPipelineOntologyOutputs",
      "PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES",
      'kind: "ontology"',
      "objectTypes:",
      "links:",
      "scoped.publishDraft"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: atomic Pipeline Ontology publication boundary is incomplete (${token})`);
      }
    }
    if (source.includes("Promise.all(")) {
      errors.push(`${file}: atomic Pipeline Ontology publication must not fan out per resource`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of [
      "PlatformPipelineService",
      "graph(request: PipelineGraphRequest",
      "preview(request: PipelinePreviewRequest",
      "filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope",
      "saveWorkspace(",
      "deployWorkspace(",
      "pipeline?: PlatformPipelineService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform runtime services must expose Pipeline as a first-class SDK facade (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"core.pipeline"', 'service: "pipeline"', '"/api/pipeline/workspace"', '"/api/pipeline/deploy"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Pipeline through the pipeline service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts") {
    for (const token of [
      "../../pipeline/core/service.js",
      "const dataConnectionService = createDataConnectionServiceFromConnectors",
      "const pipelineRuntimeService = createPipelineService",
      "pipeline: pipelineRuntimeService",
      "dataConnection: dataConnectionService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform core runtime must compose Pipeline from Data Connection and Projects as a runtime service (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/PipelineBuilderRuntime.tsx") {
    if (!source.includes("../../styles/pipeline-builder.css")) {
      errors.push(`${file}: lazy Foundry feature must import its own split stylesheet (../../styles/pipeline-builder.css)`);
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/view/PipelineBuilderAppView.tsx") {
    for (const token of [
      'import("../panels/PipelineHistoryPanel")',
      'import("../panels/PipelineProposalsPanel")',
      'import("../panels/PipelineOutputsPanel")',
      'layoutState.tab === "history"',
      "layoutState.pipelineStarted"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: secondary Pipeline surfaces must remain interaction-gated lazy chunks (${token})`);
      }
    }
    if (/import\s*\{\s*Pipeline(?:History|Proposals|Outputs)Panel\s*\}\s*from/u.test(source)) {
      errors.push(`${file}: secondary Pipeline panels must not return to eager value imports`);
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineBuilderRuntimeController.tsx") {
    const lineCount = text.split(/\r?\n/u).length;
    if (lineCount > 1_250) {
      errors.push(`${file}: Pipeline runtime composition controller must stay within 1250 lines (found ${lineCount})`);
    }
    for (const token of [
      "function buildPipelineGraph",
      "function nodeSourceId",
      "function previewRequestForJoinConfig",
      "matchesQuery",
      "Date.now",
      "const joinNodes",
      "const joinEdges",
      "pipeline.join.nodeLabel",
      "const previewColumns",
      "const rightJoinColumns",
      "const joinPreviewColumns",
      "const previewRows"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipeline graph, schema, and sample rows must come from backend pipeline APIs, not frontend inference (${token})`);
      }
    }
    if (!source.includes("./usePipelineBuilderGraphRuntime") || !source.includes("usePipelineBuilderGraphRuntime")) {
      errors.push(`${file}: Pipeline Builder must delegate graph view model, active node, and transform preview derivation to usePipelineGraphViewController`);
    }
    if (!source.includes("../graph/pipelineNodeDisplayModel") || !source.includes("pipelineNodeDisplayLabels")) {
      errors.push(`${file}: Pipeline Builder must delegate node meta text, icon, and CSS state derivation to pipelineNodeDisplayModel`);
    }
    if (!source.includes("./usePipelineBuilderGraphRuntime") || !source.includes("loadGraphWithJoins")) {
      errors.push(`${file}: Pipeline Builder must delegate remote Pipeline graph loading to usePipelineGraphController`);
    }
    if (!source.includes("./usePipelineJoinController") || !source.includes("usePipelineJoinController")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline join draft/config/apply orchestration to usePipelineJoinController`);
    }
    if (!source.includes("./usePipelineBuilderPreviewRuntime") || !source.includes("usePipelineBuilderPreviewRuntime")) {
      errors.push(`${file}: Pipeline Builder must delegate active node and join preview orchestration to usePipelinePreviewController`);
    }
    if (!source.includes("./usePipelineRunsController") || !source.includes("usePipelineRunsController")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline runs and sync execution orchestration to usePipelineRunsController`);
    }
    if (!source.includes("./usePipelineUploadController") || !source.includes("usePipelineUploadController")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline upload dialog and resource creation orchestration to usePipelineUploadController`);
    }
    if (!source.includes("./usePipelineOutputController") || !source.includes("usePipelineOutputController")) {
      errors.push(`${file}: Pipeline Builder must delegate local Pipeline output creation and dataset navigation to usePipelineOutputController`);
    }
    if (!source.includes("./usePipelineTransformController") || !source.includes("usePipelineTransformController")) {
      errors.push(`${file}: Pipeline Builder must delegate local Pipeline transform lifecycle orchestration to usePipelineTransformController`);
    }
    if (!source.includes("./usePipelineNodeInteractionController") || !source.includes("usePipelineNodeInteractionController")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline node selection, context menu, rename, remove, and RID interactions to usePipelineNodeInteractionController`);
    }
    if (!source.includes("./usePipelineBuilderToolRuntime") || !source.includes("usePipelineBuilderToolRuntime")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline tool, welcome, model-picker, output-menu, and deploy action orchestration to usePipelineToolActionController`);
    }
    if (!source.includes("./usePipelineBuilderWorkspaceRuntime") || !source.includes("usePipelineBuilderWorkspaceRuntime")) {
      errors.push(`${file}: Pipeline Builder must delegate Pipeline save/deploy orchestration to usePipelineDeploymentController`);
    }
    if (!source.includes("./usePipelineBuilderRuntimeState") || !source.includes("applyWorkspaceView")) {
      errors.push(`${file}: Pipeline Builder must delegate workspace view state ownership to usePipelineWorkspaceState`);
    }
    if (!source.includes("./usePipelineBuilderWorkspaceRuntime") || !source.includes("savePipelineWorkspace")) {
      errors.push(`${file}: Pipeline Builder must delegate remote workspace load/save/deploy to usePipelineWorkspaceRemote`);
    }
    for (const token of [
      "./usePipelineModelStudioBootstrap",
      "applyModelStudioBootstrapWorkspaceView",
      "readModelStudioPipelineBootstrap",
      "clearModelStudioPipelineBootstrap"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline Builder must hydrate Model Studio-created pipelines from the platform workspace API, not browser bootstrap storage (${token})`);
      }
    }
    if (!source.includes("./usePipelineGraphSelectionLifecycle") || !source.includes("usePipelineGraphSelectionLifecycle")) {
      errors.push(`${file}: Pipeline Builder must delegate active node, pending reveal, and graph-scoped UI pruning to usePipelineGraphSelectionLifecycle`);
    }
    for (const token of [
      "localUploadNodesFromRecords",
      "localTransformNodesFromRecords",
      "localJoinNodesFromTransforms",
      "localOutputNodesFromRecords",
      "localJoinEdgesFromTransforms",
      "localOutputEdgesFromRecords"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline Builder must not inline local graph model composition (${token})`);
      }
    }
    for (const token of [
      "storedLayout.previewTab ?? \"selection\"",
      "storedLayout.pipelineStarted ?? false",
      "nextLayout.previewTab ?? \"selection\"",
      "nextLayout.pipelineStarted ?? false",
      "layout.localDeploymentStatus ?? \"idle\"",
      "pipelineWorkspaceLayoutFromInput",
      "pipelineWorkspaceSnapshotFromInput",
      "writePipelineLocalUploads",
      "writePipelineLocalTransforms",
      "writePipelineLocalJoins",
      "writePipelineLocalOutputs",
      "writePipelineLayout",
      "suppressNextLocalUploadsWriteRef",
      "suppressNextLocalTransformsWriteRef",
      "suppressNextLocalJoinsWriteRef",
      "suppressNextLocalOutputsWriteRef",
      "suppressNextLayoutWriteRef",
      "setPipelineStarted(view.",
      "setPreviewCollapsed(view.",
      "setLocalUploads(view.",
      "setJoinTransforms(view.",
      "useState<PipelineLocalUploadRecord[]>(storedWorkspaceView.localUploads)",
      "useState<PreviewTab>(storedWorkspaceView.previewTab)",
      "loadPipelineWorkspace",
      "savePipelineWorkspaceState",
      "deployPipelineWorkspaceState",
      "pipelineWorkspaceCacheFromRemote",
      "response.projectBinding.projectId",
      "response.projectBinding.resourceId",
      "PipelinePreviewResponse",
      "previewRequestForNode",
      "loadPipelinePreview",
      "loadPipelineJoinPreview",
      "setPipelinePreview(",
      "setJoinEditorPreview",
      "DataConnectionSyncRunRecord",
      "loadPipelineRuns",
      "runPipelineSyncs",
      "useState<DataConnectionSyncRunRecord[]>",
      "const runnableSyncIds",
      "function runSelectedSyncs",
      "pipelineDeploymentStatusAfterLocalChange",
      "PipelineWorkspaceSaveState",
      "setDeployPanelLoading",
      "setDeployStarting",
      "setDeploymentRunningStage",
      "setWorkspaceSaveState",
      "persistPipelineDeployment",
      "const saveButtonIcon",
      "const saveButtonLabel",
      "readModelStudioPipelineBootstrap",
      "clearModelStudioPipelineBootstrap",
      "modelStudioPipelineBootstrapState",
      "readPipelineWorkspaceCache",
      "writePipelineWorkspaceCache",
      "pipelineBindingFromSelection",
      "pipelineLayoutStorageKey",
      "useState<PipelineResourceBinding",
      "pipelineWorkspaceCacheFromViewState",
      "pipelineWorkspaceViewStateFromCache",
      "pipelineWorkspaceSnapshotFromViewState",
      "resetDeploymentTransientStateRef.current?.",
      "resetPipelineUploadDialogRef.current?.",
      "setNodeContextMenu(null)",
      "setNodeRename(null)",
      "visibleNodeIds",
      "graphNodes.some((node) => node.id === activeNodeId)",
      "graphNodes.some((node) => node.id === pendingRevealNodeId)",
      "Object.entries(current).filter(([nodeId])",
      "buildPipelineGraphModel",
      "pipelinePreviewFromLocalNode",
      "const activeNode = activeNodeId",
      "const joinLeftNode = joinDraft",
      "const transformEditorSourceNode = transformEditorNode",
      "function nodeMetaText",
      "function nodeCanvasIcon",
      "function nodeHasBatchInferenceSchemaError",
      "modelBatchInferenceStep(node.localTransform?.steps)",
      "(node.payload as Source)",
      "(node.payload as Sync)",
      "node.localPreview?.kind === \"unstructured\" ? \"document\"",
      "PipelineGraphResponse",
      "loadPipelineGraph",
      "setPipelineGraph",
      "useState<PipelineGraphResponse",
      "PendingPipelineUploadFile",
      "fileToPendingPipelineUpload",
      "localUploadRecordFromResource",
      "pipelineUploadResourceName",
      "createPipelineUploadResource",
      "setPipelineUploadOpen",
      "setPipelineUploadDragActive",
      "setPendingPipelineUploadFiles",
      "setPipelineUploadReading",
      "setPipelineUploading",
      "handlePipelineUploadFilesSelected",
      "localOutputDefaultTargetName",
      "localOutputLayoutPlanForNode",
      "localOutputRecordFromNode",
      "nodePositionsWithLocalOutput",
      "renamedLocalOutputRecord",
      "pipelineOutputDatasetResource",
      "pipelinePreviewTableFromLocalPreview",
      "buildLocalJoinPreviewResponse",
      "graphJoinDraftFromConfig",
      "localJoinTransformFromConfig",
      "joinMatchesConfig",
      "joinPayload",
      "localTransformRecordFromCommit",
      "localTransformNodeId",
      "siblingOutputPositionAfterLocalTransformCommit",
      "renamedLocalTransformRecord",
      "isLocalTransformNodeId",
      "localUploadNodeParts",
      "pipelineLocalUploadsWithRenamedNode",
      "pipelineLocalUploadsWithoutNode",
      "pipelineSelectionFromNode",
      "pipelineNodeRid",
      "navigator.clipboard",
      "function handleNodeSelect",
      "function handleNodeClick",
      "function openNodeContextMenuFromButton",
      "function handleNodeRenameSubmit",
      "function copyNodeRid",
      "foundryTutorialUploadRecords",
      "pipelineToolActionResetPlan",
      "pipelineToolActionSteps",
      "function startPipelineFromWelcome",
      "function openOutputTypeMenuForNode",
      "function downstreamBatchInferenceNodeFor",
      "function selectBatchInferenceNodeFor",
      "function applyToolActionStep",
      "function handleToolAction"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline Builder must not inline workspace hydration defaults (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineResourceBindingController.ts") {
    for (const token of [
      "usePipelineResourceBindingController",
      "nextRetainedPipelineBinding",
      "pipelineResourceBindingControllerModel",
      "pipelineBindingFromSelection",
      "pipelineLayoutStorageKey",
      "PipelineResourceBindingController"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineResourceBindingController must own Pipeline project/resource binding retention, labels, and layout scope (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "localStorage", "readPipeline", "writePipeline", "savePipeline", "deployPipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineResourceBindingController must stay independent from API clients and workspace persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineWorkspaceLifecycleController.ts") {
    for (const token of [
      "usePipelineWorkspaceLifecycleController",
      "pipelineWorkspaceSnapshotForScope",
      "pipelineWorkspaceSnapshotFromViewState",
      "applyRemoteWorkspaceView",
      "applyLocalWorkspaceView",
      "resetWorkspaceTransientState",
      "currentPipelineWorkspace",
      "resetDeploymentTransientStateRef",
      "resetPipelineUploadDialogRef"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineWorkspaceLifecycleController must own Pipeline workspace apply/reset/snapshot lifecycle glue (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "localStorage", "readPipeline", "writePipeline", "savePipeline", "deployPipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineWorkspaceLifecycleController must stay independent from API clients and workspace persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineGraphSelectionLifecycle.ts") {
    for (const token of [
      "usePipelineGraphSelectionLifecycle",
      "visiblePipelineNodeIds",
      "nextPipelineActiveNodeId",
      "pipelineJoinDraftForVisibleNodes",
      "pipelineJoinConfigForVisibleNodes",
      "pipelineTransformEditorNodeForVisibleNodes",
      "pendingRevealNodeId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineGraphSelectionLifecycle must own active node, pending reveal, and graph-scoped UI pruning (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "localStorage", "readPipeline", "writePipeline", "savePipeline", "deployPipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineGraphSelectionLifecycle must stay independent from API clients and workspace persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineGraphViewController.ts") {
    for (const token of [
      "usePipelineGraphViewController",
      "pipelineGraphViewControllerModel",
      "pipelineTransformEditorPreview",
      "buildPipelineGraphModel",
      "pipelinePreviewFromLocalNode",
      "activeNodePreviewUnavailable",
      "transformEditorSourceNode",
      "joinConfigLeftNode",
      "activeOutputNode"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineGraphViewController must own Pipeline graph view model and active-node derived state (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "localStorage", "readPipeline", "writePipeline", "savePipeline", "deployPipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineGraphViewController must stay independent from API clients and workspace persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/graph/pipelineNodeDisplayModel.ts") {
    for (const token of [
      "pipelineNodeMetaText",
      "pipelineNodeCanvasIcon",
      "pipelineNodeClassName",
      "pipelineNodeHasBatchInferenceSchemaError",
      "pipelineNodeIsBatchInference",
      "modelBatchInferenceStep",
      "nodeIcon",
      "PipelineNodeDisplayLabels"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineNodeDisplayModel must own Pipeline node meta text, icon, and CSS state derivation (${token})`);
      }
    }
    for (const token of ["from \"react\"", "useState", "useEffect", "fetch(", "/api/", "localStorage", "readPipeline", "writePipeline", "savePipeline", "deployPipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineNodeDisplayModel must stay pure and independent from React hooks, API clients, and workspace persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/domain/pipelineTransforms.ts") {
    for (const token of [
      "applyPipelineTransformSteps",
      "./pipelineTransformJsonModel",
      "./pipelineTransformValueModel",
      "parsePipelineJsonRecords",
      "inferPipelineFlattenFields",
      "pipelineCastCell",
      "pipelineNumericCell",
      "uniquePipelineColumnKey"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineTransforms must own transform step dispatch while delegating JSON and value helpers to split models (${token})`);
      }
    }
    for (const token of ["function castCell", "function parseJsonObject", "function parseJsonRecords", "function normalizeFieldKey", "function uniqueColumnKey", "function numericCell"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineTransforms must not inline low-level JSON or value transform helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/domain/pipelineTransformJsonModel.ts") {
    for (const token of [
      "parsePipelineJsonObject",
      "parsePipelineJsonRecords",
      "normalizePipelineFieldKey",
      "inferPipelineFieldType",
      "stringifyPipelineFlattenedValue",
      "uniquePipelineColumnKey",
      "inferPipelineFlattenFields"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineTransformJsonModel must own JSON parsing, flatten field inference, and generated column keys (${token})`);
      }
    }
    for (const token of ["from \"react\"", "useState", "useEffect", "applyPipelineTransformSteps", "fetch(", "/api/", "localStorage"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineTransformJsonModel must stay pure and independent from React, API, storage, and step dispatch (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/domain/pipelineTransformValueModel.ts") {
    for (const token of [
      "pipelineCastCell",
      "pipelineNumericCell",
      "formatPipelineNumericCell",
      "pipelineGroupKeyForRow"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineTransformValueModel must own scalar cast, numeric, and group-key helpers (${token})`);
      }
    }
    for (const token of ["from \"react\"", "useState", "useEffect", "applyPipelineTransformSteps", "JSON.parse", "fetch(", "/api/", "localStorage"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineTransformValueModel must stay pure and independent from React, API, storage, JSON parsing, and step dispatch (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/integrations/pipelineModelStudioBootstrap.ts") {
    for (const token of [
      "./pipelineModelStudioBootstrapTypes",
      "./pipelineModelStudioBootstrapState",
      "modelStudioPipelineBootstrapState",
      "modelStudioPipelineWorkspaceState",
      "PipelineWorkspaceState"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrap must expose platform workspace construction over split Model Studio bootstrap modules (${token})`);
      }
    }
    for (const token of [
      "MODEL_STUDIO_PIPELINE_BOOTSTRAP_STORAGE_KEY",
      "readStorageItem",
      "localStorage",
      "readModelStudioPipelineBootstrap",
      "clearModelStudioPipelineBootstrap",
      "normalizePipelineDatasetReference",
      "function normalizeModelStudioPipelineBootstrap",
      "cropInferenceRows",
      "cropModelOutputRows",
      "localUploadNodeId",
      "localTransformNodeId",
      "function modelStudioPipelineBootstrapState"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrap must not inline storage, normalization, demo rows, or state projection (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/integrations/pipelineModelStudioBootstrapTypes.ts") {
    for (const token of [
      "export type ModelStudioPipelineBootstrap",
      "export type ModelStudioPipelineBootstrapState",
      "PipelineTransformStep",
      "PipelineDatasetReference"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapTypes must own shared Model Studio bootstrap types (${token})`);
      }
    }
    for (const token of ["function ", "const ", "readStorageItem", "localStorage", "JSON.parse", "Array.from"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapTypes must stay type-only and free of runtime bootstrap logic (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/integrations/pipelineModelStudioBootstrapDemoData.ts") {
    for (const token of [
      "cropInferenceColumns",
      "cropInferenceRows",
      "cropModelOutputColumns",
      "cropModelOutputRows",
      "modelMissingParameterIds"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapDemoData must own Model Studio bootstrap demo tables (${token})`);
      }
    }
    for (const token of [
      "readStorageItem",
      "localStorage",
      "normalizeModelStudioPipelineBootstrap",
      "modelStudioPipelineBootstrapState",
      "localUploadNodeId",
      "localTransformNodeId"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapDemoData must not reach into storage, normalization, or workspace projection (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/integrations/pipelineModelStudioBootstrapState.ts") {
    for (const token of [
      "modelStudioPipelineBootstrapState",
      "localUploadNodeId",
      "localTransformNodeId",
      "cropInferenceRows",
      "cropModelOutputRows",
      "PipelineTransformStep"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapState must own bootstrap-to-workspace projection and local node materialization (${token})`);
      }
    }
    for (const token of [
      "MODEL_STUDIO_PIPELINE_BOOTSTRAP_STORAGE_KEY",
      "readStorageItem",
      "localStorage",
      "normalizePipelineDatasetReference",
      "normalizeModelStudioPipelineBootstrap",
      "modelResourceFromUnknown",
      "modelSchemaFromUnknown",
      "legacyDatasetReferenceFromUnknown"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineModelStudioBootstrapState must not read storage or own raw bootstrap normalization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalUploads.ts") {
    for (const token of [
      "./pipelineLocalUploadPreview",
      "./pipelineUploadFileReader",
      "./pipelineLocalUploadModel",
      "./pipelineLocalUploadGraphAdapter",
      "./pipelineLocalUploadPreviewAdapter"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploads must stay a compatibility barrel over split upload modules (${token})`);
      }
    }
    for (const token of [
      "function ",
      "new FileReader",
      "readStorageItem",
      "writeStorageItem",
      "SharedDataConnectionSource",
      "PipelinePreviewResponse",
      "normalizePipelineLocalFilePreview",
      "parseDelimitedText"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploads must not inline upload file reading, storage, graph, preview, or parsing logic (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalUploadPreview.ts") {
    for (const token of [
      "formatFileSize",
      "pipelineLocalUploadPreviewFromText",
      "isDelimitedPipelineUploadFile",
      "parseDelimitedText",
      "csvPreviewFromText",
      "unstructuredPreviewFromFile"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadPreview must own upload preview parsing and formatting (${token})`);
      }
    }
    for (const token of ["FileReader", "readStorageItem", "writeStorageItem", "SharedDataConnectionSource", "PipelinePreviewResponse", "PipelineNode"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadPreview must not own File API, storage, graph nodes, or preview response adapters (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineUploadFileReader.ts") {
    for (const token of ["fileToPendingPipelineUpload", "readFileAsBase64", "FileReader", "pipelineLocalUploadPreviewFromText"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineUploadFileReader must own browser File API conversion into pending uploads (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "SharedDataConnectionSource", "PipelinePreviewResponse", "PipelineNode", "localUploadNodesFromRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineUploadFileReader must not own storage, graph nodes, or preview response adapters (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalUploadModel.ts") {
    for (const token of [
      "pipelineUploadResourceName",
      "localUploadRecordFromResource",
      "nodePositionsWithoutLocalUploadNodes",
      "localUploadNodeId",
      "localUploadNodeParts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadModel must own pure local upload identifiers and record helpers (${token})`);
      }
    }
    for (const token of ["FileReader", "readStorageItem", "writeStorageItem", "SharedDataConnectionSource", "PipelinePreviewResponse", "localUploadNodesFromRecords", "pipelinePreviewFromLocalNode"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadModel must not own File API, storage, graph node materialization, or preview response adapters (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalUploadGraphAdapter.ts") {
    for (const token of ["localUploadNodesFromRecords", "SharedDataConnectionSource", "localUploadNodeId", "PipelineNode"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadGraphAdapter must own local upload record to graph node materialization (${token})`);
      }
    }
    for (const token of ["FileReader", "readStorageItem", "writeStorageItem", "PipelinePreviewResponse", "pipelinePreviewFromLocalNode", "normalizePipelineLocalFilePreview"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadGraphAdapter must not own File API, storage, preview response adapters, or storage normalization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalUploadPreviewAdapter.ts") {
    for (const token of ["pipelinePreviewFromLocalNode", "PipelinePreviewResponse", "PipelineNode", "actionable_snapshot"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadPreviewAdapter must own local node to preview response projection (${token})`);
      }
    }
    for (const token of ["FileReader", "readStorageItem", "writeStorageItem", "SharedDataConnectionSource", "localUploadNodesFromRecords", "normalizePipelineLocalFilePreview"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalUploadPreviewAdapter must not own File API, storage, graph node materialization, or storage normalization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalTransforms.ts") {
    for (const token of [
      "./pipelineLocalTransformModel",
      "./pipelineLocalTransformGraphAdapter",
      "localTransformNodesFromRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransforms must stay a compatibility barrel over split transform modules (${token})`);
      }
    }
    for (const token of [
      "function ",
      "readStorageItem",
      "writeStorageItem",
      "normalizePipelineLocalFilePreview",
      "normalizePipelineDatasetReference",
      "SharedDataConnectionSync",
      "nodeWidthPct",
      "normalizeTransformStep"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransforms must not inline transform storage, normalization, graph, or model logic (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalTransformModel.ts") {
    for (const token of [
      "PipelineLocalTransformCommitInput",
      "localTransformNodeId",
      "isLocalTransformNodeId",
      "modelBatchInferenceStep",
      "localTransformRecordFromCommit",
      "renamedLocalTransformRecord",
      "siblingOutputPositionAfterLocalTransformCommit"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransformModel must own pure transform ids, record helpers, and batch-step lookup (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "normalizePipelineLocalFilePreview", "SharedDataConnectionSync", "nodeWidthPct", "localTransformNodesFromRecords", "localTransformEdgesFromRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransformModel must not own storage normalization or graph node/edge materialization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalTransformGraphAdapter.ts") {
    for (const token of [
      "localTransformNodesFromRecords",
      "localTransformEdgesFromRecords",
      "SharedDataConnectionSync",
      "nodeWidthPct",
      "modelBatchInferenceStep"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransformGraphAdapter must own transform record to graph node/edge materialization (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "normalizePipelineLocalFilePreview", "normalizePipelineDatasetReference", "normalizeTransformStep"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalTransformGraphAdapter must not own transform storage or normalization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalOutputs.ts") {
    for (const token of [
      "./pipelineLocalOutputModel",
      "./pipelineLocalOutputGraphAdapter",
      "localOutputNodesFromRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputs must stay a compatibility barrel over split output modules (${token})`);
      }
    }
    for (const token of [
      "function ",
      "readStorageItem",
      "writeStorageItem",
      "normalizePipelineLocalFilePreview",
      "localOutputSubtitle",
      "PipelineEdge",
      "nodeWidthPct"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputs must not inline output storage, normalization, graph, or model logic (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalOutputModel.ts") {
    for (const token of [
      "LocalOutputLayoutPlan",
      "localOutputNodeId",
      "localOutputDefaultTargetName",
      "localOutputRecordFromNode",
      "localOutputLayoutPlanForNode",
      "nodePositionsWithLocalOutput",
      "renamedLocalOutputRecord"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputModel must own pure output ids, layout planning, and record helpers (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "normalizePipelineLocalFilePreview", "PipelineEdge", "localOutputNodesFromRecords", "localOutputEdgesFromRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputModel must not own storage normalization or graph node/edge materialization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalOutputGraphAdapter.ts") {
    for (const token of [
      "localOutputNodesFromRecords",
      "localOutputEdgesFromRecords",
      "localOutputSubtitle",
      "PipelineEdge",
      "nodeWidthPct"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputGraphAdapter must own output record to graph node/edge materialization (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "normalizePipelineLocalFilePreview", "normalizeLocalOutputPreview"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalOutputGraphAdapter must not own output storage or normalization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalJoins.ts") {
    for (const token of [
      "./pipelineLocalJoinModel",
      "./pipelineLocalJoinPreview",
      "./pipelineLocalJoinGraphAdapter",
      "localJoinNodesFromTransforms"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoins must stay a compatibility barrel over split join modules (${token})`);
      }
    }
    for (const token of [
      "function ",
      "readStorageItem",
      "writeStorageItem",
      "selectedRightColumnKeys",
      "pipelineTransformFileName",
      "function buildLocalJoinPreviewFile",
      "nodeWidthPct",
      "new Map<string"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoins must not inline join storage, model, preview, or graph logic (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalJoinModel.ts") {
    for (const token of [
      "localJoinId",
      "fallbackJoinPosition",
      "localJoinTransformFromConfig",
      "graphJoinDraftFromConfig",
      "selectedRightColumnKeys",
      "nodeWidthPct"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinModel must own pure join ids, positioning, transform, and draft projection (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "PipelinePreviewResponse", "pipelineTransformFileName", "localJoinNodesFromTransforms", "localJoinEdgesFromTransforms"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinModel must not own storage, preview response/file construction, or graph node/edge materialization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalJoinPreview.ts") {
    for (const token of [
      "buildLocalJoinPreviewFile",
      "buildLocalJoinPreviewResponse",
      "previewForLocalJoinNode",
      "prefixedJoinColumn",
      "selectedRightColumnKeys",
      "pipelineTransformFileName",
      "derived_join_preview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinPreview must own join preview file and preview response projection (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "nodeWidthPct", "localJoinTransformFromConfig", "localJoinNodesFromTransforms", "localJoinEdgesFromTransforms"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinPreview must not own storage, positioning/model projection, or graph node/edge materialization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/local/pipelineLocalJoinGraphAdapter.ts") {
    for (const token of [
      "localJoinNodesFromTransforms",
      "localJoinEdgesFromTransforms",
      "buildLocalJoinPreviewFile",
      "local_pipeline_join"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinGraphAdapter must own join transform to graph node/edge materialization (${token})`);
      }
    }
    for (const token of ["readStorageItem", "writeStorageItem", "nodeWidthPct", "PipelinePreviewResponse", "localJoinTransformFromConfig", "graphJoinDraftFromConfig"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineLocalJoinGraphAdapter must not own storage, positioning/model projection, or preview responses (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineUploadController.ts") {
    for (const token of [
      "../clients/pipelineProjectResourceClient",
      "createPipelineUploadResource",
      "fileToPendingPipelineUpload",
      "localUploadRecordFromResource",
      "pipelineUploadResourceName",
      "pipelineUploadCanAcceptFiles",
      "pendingPipelineUploadFilesWithoutIndex",
      "usePipelineUploadController",
      "setPipelineUploadOpen",
      "setPipelineUploadDragActive",
      "setPendingPipelineUploadFiles",
      "setPipelineUploadReading",
      "setPipelineUploading"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineUploadController must own Pipeline upload dialog, file read, and resource creation orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineOutputController.ts") {
    for (const token of [
      "localOutputDefaultTargetName",
      "localOutputLayoutPlanForNode",
      "localOutputRecordFromNode",
      "nodePositionsWithLocalOutput",
      "renamedLocalOutputRecord",
      "pipelineOutputDatasetResource",
      "pipelinePreviewTableFromLocalPreview",
      "pipelineOutputControllerCanOpenNode",
      "pipelineOutputRecordForNode",
      "usePipelineOutputController"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineOutputController must own local Pipeline output creation and dataset navigation orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineTransformController.ts") {
    for (const token of [
      "pipelineTransformNextPathName",
      "pipelineTransformsWithCommittedRecord",
      "pipelineTransformsWithConfiguredBatchInference",
      "usePipelineTransformController",
      "localTransformRecordFromCommit",
      "siblingOutputPositionAfterLocalTransformCommit",
      "renamedLocalTransformRecord",
      "isLocalTransformNodeId",
      "localOutputNodeId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineTransformController must own local Pipeline transform commit, rename, remove, and batch-inference lifecycle (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "withProjectResourceQuery", "window.", "document.", "localStorage", "onNavigate"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineTransformController must stay local and independent from API, DOM, and navigation orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineNodeInteractionController.ts") {
    for (const token of [
      "pipelineSelectionFromNode",
      "pipelineNodeRid",
      "pipelineLocalUploadsWithRenamedNode",
      "pipelineLocalUploadsWithoutNode",
      "usePipelineNodeInteractionController",
      "handleNodeSelect",
      "handleNodeClick",
      "openNodeContextMenuFromButton",
      "handleNodeRenameSubmit",
      "copyNodeRid",
      "localUploadNodeParts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineNodeInteractionController must own Pipeline node selection, context menu, rename, remove, and RID interactions (${token})`);
      }
    }
    for (const token of ["fetch(", "/api/", "withProjectResourceQuery", "localStorage", "loadPipeline", "savePipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineNodeInteractionController must stay independent from API clients and persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineToolActionController.ts") {
    for (const token of [
      "usePipelineToolActionController",
      "pipelineCanOpenOutputTypeMenu",
      "pipelineDownstreamBatchInferenceNode",
      "pipelineBatchInferenceTargetNode",
      "pipelineToolActionPlan",
      "PipelineToolActionEffect",
      "applyToolActionEffect",
      "usePipelineToolActionEffectHandler",
      "pipelineObjectTypeOutputs",
      "startPipelineFromWelcome",
      "handleToolAction",
      "openDeployPanel",
      "deployPipeline"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineToolActionController must own Pipeline tool, welcome, model-picker, output-menu, and deploy action orchestration (${token})`);
      }
    }
    for (const token of ["pipelineToolActionResetPlan", "pipelineToolActionSteps", "fetch(", "/api/", "withProjectResourceQuery", "localStorage", "readPipeline", "writePipeline"]) {
      if (source.includes(token)) {
        errors.push(`${file}: usePipelineToolActionController must stay independent from API clients and persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/domain/pipelineToolActions.ts") {
    for (const token of [
      "pipelineToolActionResetPlan",
      "pipelineToolActionEffectsFromResetPlan",
      "pipelineToolActionSteps",
      "pipelineToolActionPlan",
      "PipelineToolActionEffect",
      "PipelineToolActionPlanInput"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline tool action model must own pure toolbar action planning before React adapters run (${token})`);
      }
    }
    for (const token of ["from \"react\"", "from 'react'", "useState", "useEffect", "@blueprintjs", "fetch(", "/api/", "window.", "document.", "Dispatch", "SetStateAction"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline tool action model must stay pure and independent from React, UI libraries, DOM, and API clients (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineJoinController.ts") {
    for (const token of [
      "joinPayload",
      "graphJoinDraftFromConfig",
      "pipelineJoinDefaultLabel",
      "pipelineJoinConfigFromNodes",
      "pipelineJoinConfigFromTransform",
      "pipelineJoinTransformsWithAppliedTransform",
      "swappedPipelineJoinConfig",
      "usePipelineJoinApplyController",
      "usePipelineJoinDraftActions",
      "usePipelineJoinController",
      "beginJoinDraftFromNode",
      "applyJoinConfig"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineJoinController must own Pipeline join draft/config/apply orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineGraphController.ts") {
    for (const token of [
      "#shared/pipeline",
      "PipelineGraphRequest",
      "PipelineGraphResponse",
      "../clients/pipelineGraphClient",
      "loadPipelineGraph",
      "pipelineGraphRequest",
      "usePipelineGraphController",
      "loadGraphWithJoins",
      "setGraphState"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineGraphController must own remote Pipeline graph API orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineDeploymentController.ts") {
    for (const token of [
      "#shared/pipeline",
      "PipelineWorkspaceState",
      "PipelineWorkspaceDeployResponse",
      "pipelineDeploymentStatusAfterLocalChange",
      "PipelineWorkspaceSaveState",
      "PipelineDeploymentRunningStage",
      "pipelineDeploymentSaveButtonState",
      "usePipelineDeploymentController",
      "deployRemoteWorkspace",
      "saveRemoteWorkspace",
      "setDeployPanelLoading",
      "setDeployStarting",
      "setDeploymentRunningStage",
      "setWorkspaceSaveState"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineDeploymentController must own Pipeline save/deploy state orchestration (${token})`);
      }
    }
    for (const forbidden of ["persistPipelineDeployment", "7000", "successTimer"]) {
      if (source.includes(forbidden)) {
        errors.push(`${file}: Pipeline deployment success must come from the backend execution response, not a simulated timer (${forbidden})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineRunsController.ts") {
    for (const token of [
      "DataConnectionSyncRunRecord",
      "../clients/pipelineDataConnectionClient",
      "loadPipelineRuns",
      "runPipelineSyncs",
      "runnablePipelineSyncIds",
      "pipelineRunSyncSelection",
      "usePipelineRunsController",
      "setRuns",
      "setRunning"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineRunsController must own Pipeline runs history and sync execution orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelinePreviewController.ts") {
    for (const token of [
      "#shared/pipeline",
      "PipelinePreviewResponse",
      "../clients/pipelineGraphClient",
      "loadPipelinePreview",
      "loadPipelineJoinPreview",
      "previewRequestForNode",
      "pipelinePreviewFromLocalNode",
      "buildLocalJoinPreviewResponse",
      "repairedJoinConfigForPreview",
      "usePipelinePreviewController"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelinePreviewController must own Pipeline active-node and join preview orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineWorkspaceLocalCache.ts") {
    for (const token of [
      "readPipelineWorkspaceCache",
      "writePipelineWorkspaceCache",
      "pipelineWorkspaceCacheFromViewState",
      "pipelineWorkspaceViewStateFromCache",
      "pipelineWorkspaceLocalProjection",
      "usePipelineWorkspaceLocalCache",
      "suppressNextWorkspaceCacheWriteRef",
      "pipelineLocalWorkspaceHydrationKey"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineWorkspaceLocalCache must own local workspace cache read/write and suppress refs (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/graph/pipelineGraphModel.ts") {
    for (const token of [
      "export function buildPipelineGraphModel",
      "localUploadNodesFromRecords",
      "localTransformNodesFromRecords",
      "localJoinNodesFromTransforms",
      "localOutputNodesFromRecords",
      "visibleRemoteEdges"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineGraphModel must own local/remote Pipeline graph composition (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineWorkspaceRemote.ts") {
    for (const token of [
      "loadPipelineWorkspace",
      "savePipelineWorkspaceState",
      "deployPipelineWorkspaceState",
      "pipelineWorkspaceResponseMatchesBinding",
      "pipelineRemoteWorkspaceProjection",
      "pipelineWorkspaceCacheFromRemote",
      "writePipelineWorkspaceCache",
      "usePipelineWorkspaceRemote"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineWorkspaceRemote must own remote workspace load/save/deploy orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelineWorkspaceState.ts") {
    for (const token of [
      "PipelineWorkspaceViewState",
      "export interface PipelineWorkspaceStateController",
      "export function usePipelineWorkspaceState",
      "applyWorkspaceView",
      "currentWorkspaceView",
      "useState<PipelineLocalUploadRecord[]>",
      "useState<JoinTransform[]>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: usePipelineWorkspaceState must own Pipeline workspace view state and hydrate/apply helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/workspace/pipelineWorkspaceViewModel.ts") {
    for (const token of [
      "PipelineWorkspaceCache",
      "export interface PipelineWorkspaceViewState",
      "export function pipelineWorkspaceViewStateFromCache",
      "export function pipelineWorkspaceLayoutFromViewState",
      "export function pipelineWorkspaceCacheFromViewState",
      "export function pipelineWorkspaceSnapshotFromViewState",
      "pipelineWorkspaceLayoutFromInput",
      "pipelineWorkspaceSnapshotFromInput",
      "layout.localDeploymentStatus ?? defaults.localDeploymentStatus ?? \"idle\"",
      "layout.previewTab ?? defaults.previewTab ?? \"selection\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineWorkspaceViewModel must own workspace cache hydration defaults (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/clients/pipelineService.ts") {
    for (const token of [
      "./pipelineDataConnectionClient",
      "./pipelineGraphClient",
      "./pipelineProjectResourceClient",
      "./pipelineWorkspaceClient",
      "export type { ScopedPipelineUrl }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline service barrel must re-export split pipeline clients (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/clients/pipelineGraphClient.ts") {
    for (const token of [
      "#shared/pipeline",
      "PipelineGraphRequest",
      "PipelineGraphResponse",
      "PipelinePreviewRequest",
      "PipelinePreviewResponse",
      "/api/pipeline/graph",
      "/api/pipeline/preview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline graph client must own graph and preview API calls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/clients/pipelineWorkspaceClient.ts") {
    for (const token of [
      "#shared/pipeline",
      "PipelineWorkspaceSaveRequest",
      "PipelineWorkspaceDeployResponse",
      "/api/pipeline/workspace",
      "/api/pipeline/deploy"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline workspace client must own workspace save/deploy API calls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/clients/pipelineDataConnectionClient.ts") {
    for (const token of [
      "/api/data-connection/runs",
      "/api/data-connection/syncs/run",
      "DataConnectionSyncRunsResponse",
      "DataConnectionSyncRunResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline Data Connection client must own sync run API calls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/clients/pipelineProjectResourceClient.ts") {
    for (const token of [
      "DATA_PIPELINE_RESOURCE_TYPE",
      "PendingPipelineUploadFile",
      "/api/projects/",
      "pipeline-builder-upload",
      "model-studio"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline project resource client must own project resource creation API calls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/shared/project-resource-types.ts") {
    if (!source.includes("#shared/projects")) {
      errors.push(`${file}: foundry-web project resource type constants must use the lightweight Projects resource identity entrypoint`);
    }
    for (const forbiddenEntrypoint of ["#shared/pipeline", "#shared/machinery", "#shared/models"]) {
      if (source.includes(forbiddenEntrypoint)) {
        errors.push(`${file}: application shell resource identity must not import feature protocol ${forbiddenEntrypoint}`);
      }
    }
    if (/from\s+["']#shared["']/u.test(source)) {
      errors.push(`${file}: foundry-web project resource type constants must not import the shared root barrel`);
    }
    for (const token of ['= "data-pipeline"', '= "model"', '= "model-training-job"', '= "code-repository"']) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry-web must not duplicate project resource type constants locally (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/preview/pipelinePreviewTableUtils.ts") {
    for (const token of [
      "PreviewFilter",
      "PreviewSort",
      "isBlankCell",
      "previewColumnIndex",
      "profileRows",
      "sortRows",
      "valueFrequencies",
      "lengthBuckets"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline preview table utilities must own pure filtering, sorting, and profiling helpers (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "fetch(", "apiGet", "apiPost"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline preview table utilities must stay pure; keep React, Blueprint, and HTTP calls in components/hooks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/preview/pipelinePreviewProfileModel.ts") {
    for (const token of [
      "buildPipelinePreviewProfileModel",
      "PipelinePreviewProfileQuality",
      "PipelinePreviewProfileModel",
      "previewColumnIndex",
      "valueFrequencies",
      "lengthBuckets",
      "nonBlankCount",
      "needsTrimCount"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelinePreviewProfileModel must own reusable preview profile quality and distribution projection (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "navigator.clipboard", "window.", "useMemo", "useState", "useEffect"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelinePreviewProfileModel must stay pure and independent from UI/runtime effects (${token})`);
      }
    }
  }
  checkPipelinePreviewModelBoundary(file, source, errors);
}
