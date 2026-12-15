import { platformBuiltInContent } from "../../core/runtime/platform_builtin_content.js";
import { createAgentSupervisionScheduler } from "../../platform/agent-supervision/platform_agent_supervision.js";
import { createOperationalApplicationMonitorReader } from "../../platform/applications/operational/platform_operational_application_monitor_reader.js";
import {createPlatformActionReminderPersistence} from "../../core/persistence/platform_action_reminder_persistence.js";
import {createOntologyNativeObjectSourceScope, withOntologyNativeObjectSourceService} from "../../ontology/sources/ontology_native_object_source_service.js";
import {hasOntologyNativeObjectSourceProvider, ontologyNativeObjectSourceProvider} from "../../ontology/sources/ontology_native_object_source_provider.js";
import {createPlatformCoreProjectionRuntime} from './platform_core_runtime_projection_workers.js';
import {ActionReminderService} from "../../actions/notifications/action_reminder_service.js";
import {PlatformAgentJobReviewService} from "../../platform/agents/jobs/platform_agent_job_review.js";
import {PostgresPlatformResourceKernelPersistence} from "../../core/persistence/postgres/domains/platform_persistence_postgres_resource_kernel.js";
import {PostgresPlatformActionReminderPersistence} from "../../core/persistence/postgres/domains/platform_persistence_postgres_action_reminders.js";
import {ActionPrincipalAssignmentService} from "../../actions/validation/action_principal_assignment_service.js";
﻿import {
  createFoundryConfigService,
  createMarketplaceService
} from "../../core/runtime/services/control_plane_services.js";
import type { FoundryConfigValidationContext } from "../../platform/foundry-config/foundry_config.js";
import { marketplaceProductPublicationPolicy } from "../../marketplace/stores/marketplace_store_settings.js";
import { MarketplaceInstallationReconciliationScheduler } from "../../marketplace/installation/marketplace_installation_reconciliation_scheduler.js";
import { createAipControlService, defaultAipControlSettings, resolveAipDefaultModelId } from "../../aip_control/aip_control.js";
import { createControlPanelService } from "../../control_panel/control_panel.js";
import { createDataConnectionRetentionRequestProvider } from "../../control_panel/data_connection_retention_requests.js";
import { createDataConnectionServiceFromConnectors } from "../../data_connection/connectors/service.js";
import { createDataConnectionBackgroundScheduleReader } from "../../data_connection/sync/background_schedule_reader.js";
import { createDataConnectionStreamKernel } from "../../data_connection/streaming/stream_kernel.js";
import {
  configuredRedisStreamUrlResolver as environmentRedisStreamUrlResolver,
  createDataConnectionStreamWorkerRegistry
} from "../../data_connection/streaming/stream_worker_registry.js";
import {
  createConfiguredRedisStreamUrlResolver
} from "../../data_connection/streaming/configured_redis_stream_runtime.js";
import {
  createDataConnectionActionSideEffectDispatcher,
  createLogicActionSideEffectFunctionResolver,
  createPlatformInboxActionNotificationSender
} from "../../actions/execution/action_side_effect_dispatcher.js";
import { actionDefinitionRegistryForAuthoring, actionRegistryForScopeWithOverlays, actionTypeForScopeWithOverlays } from "../../actions/registry/service.js";
import type { ProposalActionDefinitionLookup } from "../../actions/registry/action_runtime_authority.js";
import { requiredActionWriteTenantScope } from "../../actions/proposals/write_proposal_lifecycle.js";
import { createDataConnectionSyncScheduleScheduler } from "../../data_connection/sync/sync_schedule_scheduler.js";
import { dataConnectionBackgroundScopeReader } from "../../data_connection/sync/background_scope_batches.js";
import {
  createCodeService,
  createMemoryService,
  createProjectService,
  createWorkshopService
} from "../../core/runtime/services/platform_core_services.js";
import { createPlatformAgentStudioService } from "../../platform/agents/platform_agents.js";
import {createActionResponsePreparationPort} from "../../actions/proposals/action_response_preparation.js";
import {createSituationImpactReadPort} from "../../platform/agent-supervision/platform_agent_supervision.js";
import {createCadSituationSource} from "../../platform/cad/cad_situation_source.js";
import {createCadInventorySituationSource} from "../../platform/cad/cad_inventory_situation_source.js";
import {agentMemorySourceAuthority} from "../../platform/agents/access/platform_agent_memory_access.js";
import { createPlatformAgentAwarenessProvider } from "../../platform/agents/awareness/platform_agent_awareness_context.js";
import {
  createPlatformAgentJobScheduler,
  createPlatformAgentPersistenceJobSchedulerFairnessStore
} from "../../platform/agents/jobs/platform_agent_job_scheduler.js";
import {
  createPlatformAgentSessionCleanupScheduler
} from "../../platform/agents/sessions/platform_agent_session_cleanup_scheduler.js";
import { createRedisPlatformAgentJobProgressBus } from "../../platform/agents/jobs/platform_agent_progress_redis.js";
import {createPlatformCoreProjectReadServices} from "./platform_core_runtime_project_read_services.js";
import { createPlatformApplicationWorkbenchService } from "../../platform/applications/workbench/platform_application_workbench.js";
import { createPlatformApplicationRegistryService } from "../../platform/applications/platform_applications.js";
import { createDeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import { createDeveloperApplicationOperationResolver } from "../../platform/developer-applications/developer_application_operation_authority.js";
import { createConfiguredPlatformIdentityService } from "../../platform/identity/platform_identity.js";
import { createStaticLogicService } from "../../platform/logic/platform_logic.js";
import { createLogicActionProposalPersistenceRuntime } from "../../platform/logic/support/platform_logic_action_proposal_persistence.js";
import {
  createHttpLogicFunctionDeploymentRuntimeFromEnvironment
} from "../../platform/logic/workers/http_logic_function_deployment_runtime.js";
import { createPlatformLogicMonitorScheduler } from "../../platform/logic/monitoring/platform_logic_monitor_scheduler.js";
import { createOtlpHttpLogicTelemetryExporterFromEnvironment } from "../../platform/logic/monitoring/platform_logic_otlp_exporter.js";
import { createLogicFunctionMonitorScopeResolver } from "../../platform/logic/monitoring/platform_logic_monitor_scopes.js";
import { createPlatformModelStudioService } from "../../platform/models/platform_model_studio.js";
import { createPlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import { createPlatformMcpSurfaceService } from "../../platform/mcp/platform_mcp_projection.js";
import { createPlatformVectorStoreService } from "../../platform/vector-store/platform_vector_store.js";
import { createSqlStudioService } from "../../platform/sql-studio/platform_sql_studio.js";
import { platformRuntimeModelCredentialResolver, platformRuntimeModelPrincipalResolver } from "../../core/runtime/security/platform_runtime_model_authority.js";
import { createPipelineService } from "../../pipeline/core/service.js";
import { createPipelineEventReplayGovernanceScheduler } from "../../pipeline/scheduling/event_replay_governance_scheduler.js";
import { createPipelineBuildScheduleScheduler } from "../../pipeline/scheduling/build_schedule_scheduler.js";
import { persistPipelineBuildScheduleRuntime } from "../../pipeline/scheduling/schedule_runtime_persistence.js";
import { createPlatformAssetGraphService } from "../../asset_graph/platform_asset_graph_service.js";
import { createWorkflowLineageService } from "../../workflow_lineage/workflow_lineage_service.js";
import {createCodeBuildDependencyResolver} from "../../code/build/code_build_dependency_resolver.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { createPlatformCacheService } from "../../core/cache/platform_cache.js";
import { createPlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";
import {
  PostgresPlatformPersistenceService,
  requireConfiguredPlatformPersistence
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import { createPlatformMaterializationWorkerScheduler } from "../../core/persistence/platform_materialization_worker_scheduler.js";
import { createGovernedExternalTaskService } from "../../platform/governed-tasks/governed_external_task_service.js";
import { validateSimulationWorkerFleetCapacityCompletion } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_capacity_provider.js";
import { SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID } from "#shared/simulation";
import {
  loadGovernedExternalTaskAlertThresholds,
  loadGovernedExternalTaskSchedulingPolicies
} from "../../platform/governed-tasks/governed_external_task_registry.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { PostgresWorkflowCatalog } from "../../workflow_orchestration/workflow_catalog_persistence.js";
import { WorkflowCatalogService } from "../../workflow_orchestration/workflow_catalog_service.js";
import { attachPlatformCoreWorkflowRuntime } from "./platform_core_runtime_workflow_operations.js";
import { createPlatformRedisService } from "../../core/redis/platform_redis.js";
import { createRuntimeOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import { createTenantOntologyRegistryProvider } from "../../ontology/registry/platform_tenant_ontology_registry.js";
import { createFoundryConfigOntologyOverlayStore } from "../../ontology/storage/platform_ontology_overlays.js";
import { createIndexedObjectService } from "../../platform/objects/platform_object_service.js";
import { withSourceEvidenceObjectService } from "../../platform/objects/evidence/platform_object_source_evidence_service.js";
import { readActiveOntologyObjectIndex } from "../../platform/objects/index/platform_object_index_lifecycle.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
  type PlatformCoreRuntimeServiceOptions
} from "./platform_core_runtime_model.js";
import {
  PLATFORM_CORE_LOGIC_EVAL_SUITES,
  PLATFORM_CORE_LOGIC_FUNCTIONS,
  PLATFORM_MARKETPLACE_CATALOG
} from "./platform_core_runtime_seed.js";
import { platformCoreDataConnectionConnectorAdapters } from "./platform_core_runtime_data_connections.js";
import { createPlatformCoreMaterializationWorkerService } from "./platform_core_runtime_materialization.js";
import { createPlatformCoreOntologyRegistry } from "./platform_core_runtime_registry.js";
import { createPlatformCoreAiService } from "./platform_core_runtime_ai.js";
import { createPlatformCoreToolService } from "./platform_core_runtime_tools.js";
import { createStructuredDocumentTextExtraction } from "./platform_core_runtime_project_resource_tools.js";
import { extractSessionCad } from "./platform_core_runtime_session_cad.js";
import { createPlatformCoreSystemService } from "./platform_core_runtime_system.js";
import {
  createPlatformCoreObjectProviderRegistrySource,
  createPlatformCoreObjectRecordSource,
  createPlatformCoreOntologyService
} from "./platform_core_runtime_objects.js";
import { createPlatformCoreActionService } from "./platform_core_runtime_actions.js";
import { createPlatformCoreAssistantService } from "./platform_core_runtime_assistant.js";
import {
  attachSimulationWorkerRuntime,
  createMemoryPlatformCoreSimulationRuntime
} from "./platform_core_runtime_simulation.js";
import {
  loadPlatformPluginRegistrySnapshot
} from "../../core/runtime/plugins/platform_runtime_plugins.js";
import { buildRuntimePluginsResponse } from "../../core/runtime/plugins/platform_runtime_plugin_summary.js";
import {
  platformAgentJobSchedulerConfig,
  platformAgentSupervisionConfig,
  platformAgentSessionCleanupSchedulerConfig,
  platformActionAttachmentCleanupSchedulerConfig,
  platformAgentProgressPubSubConfig,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig,
  platformDataConnectionSyncSchedulerConfig,
  platformLogicMonitorSchedulerConfig,
  platformMarketplaceReconciliationSchedulerConfig,
  platformMaterializationWorkerSchedulerConfig,
  platformNotepadAiJobSchedulerConfig,
  platformPipelineBuildSchedulerConfig,
  platformPipelineEventReplayGovernanceSchedulerConfig
} from "../../core/runtime/runtime_env.js";
import { createPlatformNotepadAiRuntimeJobWorker } from "../../notepad_ai/jobs/platform_notepad_ai_job_runtime.js";
import { createPlatformNotepadAiJobScheduler } from "../../notepad_ai/jobs/platform_notepad_ai_job_scheduler.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { createPlatformWriteProposalServices } from "../../actions/proposals/write_proposal_service.js";
import {createActionNativeSourceAuthority} from "../../actions/authority/action_native_source_authority.js";
import { createActionLogicEvidenceVerifier } from "../../actions/evidence/action_logic_evidence.js";
import { publishedAutomaticIntakePolicy } from "../../actions/proposals/automatic_intake_policy.js";
import { createDataConnectionOntologyEditExecutor } from "../../actions/execution/data_connection_ontology_edit_executor.js";
import { createInterfaceDataConnectionActionExecutor } from "../../actions/execution/interface_data_connection_action_executor.js";
import { createDataConnectionFunctionEditPlanApplier } from "../../actions/execution/data_connection_function_edit_plan_applier.js";
import { createProjectDatasetFunctionEditPlanApplier } from "../../actions/execution/project_dataset_function_edit_plan_applier.js";
import { createProjectDatasetIndexRefresh } from "../../actions/execution/project_dataset_index_refresh.js";
import { createProjectDatasetObjectCreateExecutor, createProjectDatasetObjectUpdateExecutor } from "../../actions/execution/project_dataset_object_create_executor.js";
import { createRoutedFunctionEditPlanApplier } from "../../actions/execution/routed_function_edit_plan_applier.js";
import { createPlatformActionObjectWriteAuthorizer } from "../../actions/execution/platform_action_object_write_authorizer.js";
import { createLogicFunctionActionExecutor } from "../../actions/execution/logic_function_action_executor.js";
import { createActionTestRunService } from "../../actions/test-run/action_test_run_service.js";
import { createActionTestRunWritebackExecutor } from "../../actions/test-run/action_test_run_writeback.js";
import { createPersistenceActionTestRunEvidenceRepository } from "../../actions/test-run/action_test_run_evidence_repository.js";
import { createRoutedGovernedWriteExecutor } from "../../actions/execution/routed_governed_write_executor.js";
import { createPlatformOutcomeEvidenceVerifier } from "../../actions/evidence/outcome_evidence_resolver.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { ActionAttachmentService } from "../../actions/attachments/action_attachment_service.js";
import { ActionAttachmentCleanupScheduler } from "../../actions/attachments/action_attachment_cleanup_scheduler.js";
import { ActionMediaService } from "../../actions/attachments/action_media_service.js";
import { createActionPayloadCommitter } from "../../actions/execution/action_payload_committer.js";

export type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";

export const PLATFORM_AGENT_STUDIO_DEFAULT_TOOL_NAMES: string[] = [];
export const PLATFORM_PERSISTENCE_MODE_ENV = "PLATFORM_PERSISTENCE_MODE";
export {
  PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV,
  platformSimulationPersistenceMode
} from "./platform_core_runtime_simulation.js";
export type { PlatformSimulationPersistenceMode } from "./platform_core_runtime_simulation.js";
import { attachPlatformCoreApplicationOperations } from "./platform_core_runtime_applications.js";
import { attachPlatformCorePublishedOperations } from "./platform_core_runtime_published_operations.js";
import { attachPlatformCoreFoundationOperations } from "./platform_core_runtime_foundation_operations.js";
import { attachPlatformCoreExecutionOperations } from "./platform_core_runtime_execution_operations.js";
import { pipelineBuildWorkerTenants } from "../../core/runtime/config/pipeline_build_worker_config.js";
import {nativeApplicationWorkerTenants} from "../../core/runtime/config/native_application_worker_config.js";
import { initializePlatformCoreRuntimeServices } from "./platform_core_runtime_initialization.js";
import { initializeCoreRuntimeWithReadyPersistence } from "./platform_core_runtime_persistence_startup.js";
import { attachPlatformCoreRuntimePluginOperations } from "./platform_core_runtime_plugin_operations.js";
import { runtimePluginOperationLifecycle } from "../../core/runtime/plugins/platform_runtime_plugin_operations.js";

export function createPlatformCoreRuntimeServices(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions = DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS
): PlatformRuntimeServices {
  return createPlatformCoreRuntimeServicesWithPersistence(appRoot, options, platformCorePersistence(appRoot));
}

function createPlatformCoreRuntimeServicesWithPersistence(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions,
  persistence: ReturnType<typeof platformCorePersistence>
): PlatformRuntimeServices {
  const redis = createPlatformRedisService({ namespace: options.runtimeId });
  const cache = createPlatformCacheService(redis);
  const rateLimits = createPlatformRateLimitService(redis);
  const blobBackend = platformBlobBackendConfig();
  const runtimeStorage: PlatformStorageOptions = {
    blobBackend,
    blobObjectStore: platformBlobObjectStoreConfig(blobBackend),
    namespace: options.runtimeId
  };
  const ontologyOverlays = options.enableFoundryCoreServices
    ? createFoundryConfigOntologyOverlayStore(appRoot, runtimeStorage, persistence, {
        ...(options.organizationId ? { organizationId: options.organizationId } : {}),
        ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
      })
    : undefined;
  const defaultOntologyProvider = createRuntimeOntologyRegistryProvider(
    (scope) => options.ontologyRegistry?.(scope) ?? createPlatformCoreOntologyRegistry(options, scope),
    ontologyOverlays
  );
  const ontologyProvider = createTenantOntologyRegistryProvider({
    defaultTenant: platformTenantScope({ organizationId: options.organizationId, spaceId: options.defaultSpaceId }),
    defaultProvider: defaultOntologyProvider,
    createProvider: (tenant) => createRuntimeOntologyRegistryProvider(
      (scope) => options.ontologyRegistry?.(scope) ?? createPlatformCoreOntologyRegistry(options, scope),
      options.enableFoundryCoreServices
        ? createFoundryConfigOntologyOverlayStore(appRoot, runtimeStorage, persistence, tenant)
        : undefined
    )
  });
  let ontologyObjectOwner: PlatformRuntimeServices["objects"] | undefined;
  const ontologyService = createPlatformCoreOntologyService(ontologyProvider, type => {
    if (!ontologyObjectOwner) return undefined;
    if (!hasOntologyNativeObjectSourceProvider(ontologyObjectOwner, type.id)) return false;
    try {return Boolean(ontologyNativeObjectSourceProvider(ontologyObjectOwner, type));}
    catch (error) {
      // A same-ID contract that differs from its native owner is unresolved,
      // never a disposable placeholder or authority for another type.
      if ((error as {status?: number}).status === 404) return undefined;
      throw error;
    }
  },{projects:()=>projectService,objects:()=>ontologyObjectOwner});
  const projectService = options.enableFoundryCoreServices
    ? createProjectService(appRoot, runtimeStorage, persistence)
    : undefined;
  const modelResourceService = createPlatformModelResourceRegistryService({
    appRoot,
    storage: runtimeStorage,
    persistence,
    tenant: platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    }),
    seedSettings: () => defaultAipControlSettings()
  });
  const vectorStoreService = createPlatformVectorStoreService({
    modelResources: modelResourceService
  });
  const dataConnectionService = createDataConnectionServiceFromConnectors({
    appRoot,
    resolveSourceRuntimeAuthority: options.dataConnectionSourceRuntimeAuthority,
    storage: runtimeStorage,
    adapters: platformCoreDataConnectionConnectorAdapters(appRoot, options),
    version: `${options.runtimeId}-data-connection-v1`,
    persistence,
    rateLimits,
    registryCoordination: redis,
    projects: projectService
  });
  const dataConnectionStreamKernel = persistence?.dataConnectionStream && persistence.projectResources
    ? createDataConnectionStreamKernel({
        persistence,
        namespace: options.runtimeId,
        blobStore: createPlatformBlobStore(appRoot, runtimeStorage)
      })
    : undefined;
  const projectRedisStreamUrlResolver = persistence?.secrets
    ? createConfiguredRedisStreamUrlResolver({
        persistence,
        secrets: createPlatformSecretStore(appRoot, runtimeStorage, persistence),
        namespace: options.runtimeId
      })
    : undefined;
  const dataConnectionStreamWorkers = dataConnectionStreamKernel
    ? createDataConnectionStreamWorkerRegistry({
        persistence: persistence!,
        kernel: dataConnectionStreamKernel,
        namespace: options.runtimeId,
        redisUrlResolver: async (definition, scope) =>
          (projectRedisStreamUrlResolver
            ? await projectRedisStreamUrlResolver(definition, scope)
            : undefined)
          ?? environmentRedisStreamUrlResolver(definition)
      })
    : undefined;
  const objectRecords = createPlatformCoreObjectRecordSource(
    ontologyProvider,
    options,
    projectService,
    modelResourceService,
    dataConnectionService,
    runtimeStorage,
    persistence
  );
  const objectProviderRegistry = createPlatformCoreObjectProviderRegistrySource(ontologyProvider, options);
  const nativeObjectSourceScope = createOntologyNativeObjectSourceScope();
  const indexedObjectService = createIndexedObjectService(
    objectRecords,
    runtimeStorage,
    persistence,
    objectProviderRegistry,
    {
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
    },
    cache,
    (scope) => nativeObjectSourceScope.registry(ontologyService.registry(scope))
  );
  const sourceEvidenceObjects = withSourceEvidenceObjectService(indexedObjectService, { projects: projectService, ontology: ontologyService });
  const objectService = withOntologyNativeObjectSourceService(sourceEvidenceObjects, ontologyService, nativeObjectSourceScope,
    (options.ontologyObjectSourceProviders ?? []).map(factory => factory({dataConnection: dataConnectionService, projects: projectService})));
  ontologyObjectOwner = objectService;
  const aiService = createPlatformCoreAiService(appRoot, runtimeStorage, persistence, options);
  const {analysis: analysisService, resourceManagement: resourceManagementService, documentContent: documentContentService} = createPlatformCoreProjectReadServices({
    storage: runtimeStorage,
    persistence,
    ontology: ontologyService,
    objects: objectService,
    ai: aiService,
    projects: projectService
  });
  const simulationRuntime = createMemoryPlatformCoreSimulationRuntime(options, {
    appRoot, namespace: runtimeStorage.namespace,
    projects: () => projectService, objects: () => objectService, ontology: () => ontologyService
  });
  const simulationService = simulationRuntime.simulation;
  let simulationPendingRecoveryScheduler: PlatformRuntimeServices["simulationPendingRecoveryScheduler"] = simulationRuntime.pendingRecoveryScheduler;
  const sqlStudioService = createSqlStudioService({
    appRoot,
    dataConnection: () => services.dataConnection,
    resolveModelPrincipal: platformRuntimeModelPrincipalResolver(projectService),
    modelResources: modelResourceService,
    objects: objectService,
    ontology: ontologyService,
    projects: projectService,
    storage: runtimeStorage,
    persistence,
    logic: () => logicService
  });
  const actionService = createPlatformCoreActionService(options);
  let agentService: PlatformRuntimeServices["agents"];
  let logicService: PlatformRuntimeServices["logic"];
  let memoryService: PlatformRuntimeServices["memory"];
  let systemService: PlatformRuntimeServices["system"];
  let workflowLineageService: PlatformRuntimeServices["workflowLineage"];
  let developerApplicationService: PlatformRuntimeServices["developerApplications"];
  let mcpService: PlatformRuntimeServices["mcp"];
  let assetGraphService: PlatformRuntimeServices["assetGraph"];
  let pipelineService: PlatformRuntimeServices["pipeline"];
  let foundryConfigService: PlatformRuntimeServices["foundryConfig"];
  const writeActionScope = (scope: { projectId?: string; organizationId?: string; spaceId?: string; actor?: string; requestedBy?: string }) => ({
    ...requiredActionWriteTenantScope(scope),
    actor: scope.actor ?? scope.requestedBy,
    scope: scope.projectId ? "project" as const : "global" as const
  });
  const publishedWriteActions = async (scope?: Parameters<typeof writeActionScope>[0]) => {
    if (!scope) return actionService.registry().actionTypes;
    const { registry } = await actionRegistryForScopeWithOverlays(
      { actions: actionService, foundryConfig: foundryConfigService },
      writeActionScope(scope)
    );
    return registry.actionTypes;
  };
  const publishedWriteAction: NonNullable<ProposalActionDefinitionLookup["currentActionType"]> = (id, scope) =>
    actionTypeForScopeWithOverlays({ actions: actionService, foundryConfig: foundryConfigService }, id, writeActionScope(scope));
  let writeProposalServices: ReturnType<typeof createPlatformWriteProposalServices> | undefined;
  let codeService: PlatformRuntimeServices["code"];
  let applicationService: PlatformRuntimeServices["applications"];
  let modelStudioService: PlatformRuntimeServices["modelStudio"];
  let workshopService: PlatformRuntimeServices["workshop"];
  let projectionScheduler: PlatformRuntimeServices["projectionScheduler"];
  let materializationWorkerScheduler: PlatformRuntimeServices["materializationWorkerScheduler"];
  let dataConnectionSyncScheduleScheduler: PlatformRuntimeServices["dataConnectionSyncScheduleScheduler"];
  let logicMonitorScheduler: PlatformRuntimeServices["logicMonitorScheduler"];
  let notepadAiJobScheduler: PlatformRuntimeServices["notepadAiJobScheduler"];
  let agentSupervisionScheduler: PlatformRuntimeServices["agentSupervisionScheduler"];
  let agentJobScheduler: PlatformRuntimeServices["agentJobScheduler"];
  let agentSessionCleanupScheduler: PlatformRuntimeServices["agentSessionCleanupScheduler"];
  let pipelineEventReplayGovernanceScheduler: PlatformRuntimeServices["pipelineEventReplayGovernanceScheduler"];
  let pipelineBuildScheduleScheduler: PlatformRuntimeServices["pipelineBuildScheduleScheduler"];
  let marketplaceInstallationReconciliationScheduler:
    PlatformRuntimeServices["marketplaceInstallationReconciliationScheduler"];
  const foundryCodeOperations = (tenant?: PlatformTenantScope) => codeService?.forTenant(tenant ?? {}).foundry;
  const toolService = createPlatformCoreToolService(appRoot, options, runtimeStorage, persistence, {
    actions: () => actionService,
    agents: () => agentService,
    analysis: () => analysisService,
    applications: () => applicationService,
    assetGraph: () => assetGraphService,
    code: foundryCodeOperations,
    dataConnection: () => dataConnectionService,
    foundryConfig: () => foundryConfigService,
    logic: () => logicService,
    mcp: () => mcpService,
    memory: () => memoryService,
    modelStudio: () => modelStudioService,
    modelResources: () => modelResourceService,
    objects: objectService,
    pipeline: () => pipelineService,
    projects: () => projectService,
    resourceManagement: () => resourceManagementService,
    sqlStudio: () => sqlStudioService,
    system: () => systemService,
    workshop: () => workshopService,
    workflowLineage: () => workflowLineageService
  });
  const aipControlService = createAipControlService(appRoot, runtimeStorage, persistence, modelResourceService);
  const functionDeploymentRuntime =
    createHttpLogicFunctionDeploymentRuntimeFromEnvironment();
  logicService = createStaticLogicService({
    appRoot,
    resolveModelPrincipal: platformRuntimeModelPrincipalResolver(projectService),
    storage: runtimeStorage,
    persistence,
    tools: toolService,
    objects: objectService,
    ontology: ontologyService,
    vectorStore: vectorStoreService,
    projects: projectService,
    code: () => codeService,
    modelResources: modelResourceService,
    version: options.logicVersion,
    functions: [...(platformBuiltInContent().logicFunctions ?? []), ...PLATFORM_CORE_LOGIC_FUNCTIONS],
    evalSuites: PLATFORM_CORE_LOGIC_EVAL_SUITES,
    dynamicFunctions: async (filters) => {
      const [agentRegistry, modelFunctions] = await Promise.all([
        agentService?.listPublishedFunctions?.(500, filters),
        modelStudioService?.publishedFunctions?.(filters) ?? Promise.resolve([])
      ]);
      return [...(agentRegistry?.functions ?? []), ...modelFunctions];
    },
    updateDynamicFunctionPublicationSurfaces: async (functionId, surfaces, updateOptions) => {
      if (!agentService?.updatePublishedFunctionPublicationSurfaces) {
        throw new Error("published agent function publication update is not attached");
      }
      return agentService.updatePublishedFunctionPublicationSurfaces(functionId, surfaces, updateOptions);
    },
    runDynamicFunction: async (request, definition, runOptions) => {
      if (definition.tags.includes("model-deployment-function")) {
        if (!modelStudioService?.runPublishedFunction) {
          throw new Error("published model Function runtime is not attached");
        }
        return modelStudioService.runPublishedFunction({
          ...request,
          dryRun: runOptions.preview ? true : request.dryRun
        }, definition, request);
      }
      if (!agentService?.runPublishedFunction) {
        throw new Error("published agent function runtime is not attached");
      }
      return (await agentService.runPublishedFunction(definition.id, {
        ...request,
        dryRun: runOptions.preview ? true : request.dryRun
      }, {
        objects: runOptions.objects ?? objectService,
        tools: toolService,
        objectAccess: runOptions.objectAccess,
        modelAccess: runOptions.modelAccess,
        modelPrincipal: runOptions.modelAccess?.principal
          ?? (runOptions.objectAccess?.principal && runOptions.objectAccess.principal.id === request.actor ? runOptions.objectAccess.principal : null)
      })).run;
    },
    isolatedArtifactExecutor: (tenant) => codeService?.forTenant(tenant).builds,
    deploymentRuntime: functionDeploymentRuntime,
    telemetryExporter: createOtlpHttpLogicTelemetryExporterFromEnvironment(),
    actionProposals: createLogicActionProposalPersistenceRuntime({
      actions: actionService,
      objects: objectService,
      ontology: ontologyService,
      persistence,
      projects: projectService,
      foundryConfig: () => foundryConfigService,
      writeProposals: () => writeProposalServices?.writeProposals
    }),
    resolveMonitorScope: (scope, tenant) => createLogicFunctionMonitorScopeResolver({
      actions: actionService,
      developerApplications: developerApplicationService,
      workshop: workshopService,
      workflowLineage: workflowLineageService,
      actor: `${options.runtimeId}:logic-function-monitor-scheduler`
    })(scope, tenant),
    gaps: [
      "Authored Logic definition persistence is available for drafts; publishing into the runtime registry is not attached yet.",
      "LLM blocks require a stored AIP Control model credential before they can execute."
    ],
    nextActions: [
      "Attach draft publish flow to the source-neutral Logic registry.",
      "Configure a real OpenAI-compatible Logic model provider for LLM blocks."
    ]
  });
  const logicMonitorSchedulerConfig = platformLogicMonitorSchedulerConfig();
  logicMonitorScheduler = createPlatformLogicMonitorScheduler({
    logic: logicService,
    tenant: platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    }),
    intervalMs: logicMonitorSchedulerConfig.intervalMs,
    limit: logicMonitorSchedulerConfig.limit
  });
  modelStudioService = createPlatformModelStudioService({
    storage: runtimeStorage,
    persistence,
    projects: projectService
  });
  systemService = createPlatformCoreSystemService(appRoot, options, runtimeStorage, persistence, {
    dataConnection: dataConnectionService,
    ...(dataConnectionStreamKernel ? { dataConnectionStreamKernel } : {}),
    ...(dataConnectionStreamWorkers ? { dataConnectionStreamWorkers } : {}),
    dataConnectionMirrorDataset: persistence?.dataConnectionMirrorDataset,
    logic: logicService,
    ontology: ontologyService,
    projects: projectService,
    redis,
    schedulerStatus: () => ({
      ...(services.nativeApplicationJobScheduler ? {nativeApplications:services.nativeApplicationJobScheduler.status()} : {}),
      ...(services.pipelineBuildWorkerScheduler ? { pipelineBuildWorker: services.pipelineBuildWorkerScheduler.status() } : {}),
      ...(projectionScheduler ? { projection: projectionScheduler.status() } : {}),
      ...(materializationWorkerScheduler ? { materializationWorker: materializationWorkerScheduler.status() } : {}),
      ...(dataConnectionSyncScheduleScheduler ? { dataConnectionSyncSchedule: dataConnectionSyncScheduleScheduler.status() } : {}),
      ...(logicMonitorScheduler ? { logicMonitor: logicMonitorScheduler.status() } : {}),
      ...(marketplaceInstallationReconciliationScheduler
        ? { marketplaceInstallationReconciliation: marketplaceInstallationReconciliationScheduler.status() }
        : {}),
      ...(agentJobScheduler ? { agentJob: agentJobScheduler.status() } : {}),
      ...(agentSupervisionScheduler ? { agentSupervision: agentSupervisionScheduler.status() } : {}),
      ...(agentSessionCleanupScheduler ? { agentSessionCleanup: agentSessionCleanupScheduler.status() } : {}),
      ...(simulationPendingRecoveryScheduler
        ? { simulationPendingRecovery: simulationPendingRecoveryScheduler.status() }
        : {}),
      ...(pipelineBuildScheduleScheduler
        ? { pipelineBuildSchedule: pipelineBuildScheduleScheduler.status() }
        : {}),
      ...(pipelineEventReplayGovernanceScheduler ? { pipelineEventReplayGovernance: pipelineEventReplayGovernanceScheduler.status() } : {})
    }),
    tools: toolService
  });
  const controlPanelService = createControlPanelService({
      aipControl: aipControlService,
      persistence,
      ...(persistence ? {
        dataConnectionRetention: createDataConnectionRetentionRequestProvider(appRoot, persistence)
      } : {}),
      pluginRegistry: options.runtime
        ? async () => {
          const runtime = options.runtime?.();
          if (!runtime) {
            throw new Error("Control Panel plugin registry requires an attached runtime.");
          }
          return buildRuntimePluginsResponse({
            runtime,
            ...(await loadPlatformPluginRegistrySnapshot(appRoot))
          });
        }
        : undefined,
      system: systemService,
      pipelineEventReplayGovernanceScheduler: () => pipelineEventReplayGovernanceScheduler?.summary() ?? Promise.resolve({
        scheduler: { started: false, running: false, intervalMs: platformPipelineEventReplayGovernanceSchedulerConfig().intervalMs, ticks: 0, completedTicks: 0, skippedTicks: 0, failedTicks: 0 },
        recentRuns: [],
        recentAlerts: []
      })
    });
  const pipelineRuntimeService = createPipelineService({
    ontology: ontologyService,
    code: () => codeService,
    controlPanel: controlPanelService,
    dataConnection: dataConnectionService,
    dataConnectionMirrorDataset: persistence?.dataConnectionMirrorDataset,
    foundryConfig: () => foundryConfigService,
    modelStudio: modelStudioService,
    objects: objectService,
    projects: projectService,
    resourceQueues: resourceManagementService,
    persistence,
    storage: runtimeStorage
  });
  if (projectService) {
    if (!persistence?.pipelineEventReplayGovernance || !persistence.withAdvisoryLock) {
      throw new Error("Pipeline event replay governance requires PostgreSQL evidence persistence and advisory locks.");
    }
    pipelineEventReplayGovernanceScheduler = createPipelineEventReplayGovernanceScheduler({
      projects: projectService,
      pipeline: {
        eventReplaySourceGovernance: (filters) => pipelineRuntimeService.eventReplaySourceGovernance!(filters)
      },
      evidence: persistence.pipelineEventReplayGovernance,
      runExclusive: (task) => persistence.withAdvisoryLock!(
        "pipeline-event-replay-governance-sweep",
        task,
        { timeoutMs: 0 }
      ),
      intervalMs: platformPipelineEventReplayGovernanceSchedulerConfig().intervalMs
    });
    const pipelineSchedulerTenant = platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    });
    const pipelineBuildSchedulerConfig = platformPipelineBuildSchedulerConfig();
    pipelineBuildScheduleScheduler = createPipelineBuildScheduleScheduler({
      projects: projectService,
      pipeline: pipelineRuntimeService,
      dataConnection: dataConnectionService,
      tenant: pipelineSchedulerTenant,
      intervalMs: pipelineBuildSchedulerConfig.intervalMs,
      limit: pipelineBuildSchedulerConfig.limit,
      persistRuntime: (scope, expectedScheduleUpdatedAt, schedule, actor) =>
        persistPipelineBuildScheduleRuntime(
          projectService,
          scope,
          expectedScheduleUpdatedAt,
          schedule,
          actor
        ),
      runExclusive: (task) => persistence.withAdvisoryLock!(
        `pipeline-build-scheduler:${pipelineSchedulerTenant.organizationId}:${pipelineSchedulerTenant.spaceId}`,
        task,
        { timeoutMs: 1_000 }
      )
    });
  }
  const actionBlobStore = persistence
    ? createPlatformBlobStore(appRoot, runtimeStorage)
    : undefined;
  const actionAttachments = persistence && actionBlobStore
    ? new ActionAttachmentService(actionBlobStore, persistence, options.runtimeId)
    : undefined;
  const actionMedia = persistence && actionBlobStore
    ? new ActionMediaService(actionBlobStore, persistence, options.runtimeId)
    : undefined;
  const actionAttachmentCleanupConfig = platformActionAttachmentCleanupSchedulerConfig();
  const actionAttachmentCleanupScheduler = actionAttachments
    ? new ActionAttachmentCleanupScheduler(actionAttachments, objectService, {
        intervalMs: actionAttachmentCleanupConfig.intervalMs,
        limit: actionAttachmentCleanupConfig.limit
      })
    : undefined;
  const dataConnectionFunctionEditPlanApplier = createDataConnectionFunctionEditPlanApplier({
    ontology: ontologyService,
    objects: objectService,
    dataConnection: dataConnectionService
  });
  const projectDatasetEditPlanApplier = projectService
    ? createProjectDatasetFunctionEditPlanApplier({ ontology: ontologyService, objects: objectService, projects: projectService,
        afterWrite: (context, transactionId) => createProjectDatasetIndexRefresh(foundryPersistence.materializations, options.runtimeId)(context, transactionId) })
    : undefined;
  const functionEditPlanApplier = projectDatasetEditPlanApplier
    ? createRoutedFunctionEditPlanApplier({
        ontology: ontologyService,
        dataConnection: dataConnectionFunctionEditPlanApplier,
        projectDataset: projectDatasetEditPlanApplier
      })
    : dataConnectionFunctionEditPlanApplier;
  const actionPrincipals = new ActionPrincipalAssignmentService(publishedWriteActions, objectService);
  const governedActionExecutor = createRoutedGovernedWriteExecutor([
    ...(projectDatasetEditPlanApplier ? [createProjectDatasetObjectCreateExecutor({
      ontology: ontologyService,
      actionTypes: publishedWriteActions,
      applier: projectDatasetEditPlanApplier,
      validateCurrentPlan: context => actionPrincipals.validatePlan(context)
    }), createProjectDatasetObjectUpdateExecutor({
      ontology: ontologyService,
      actionTypes: publishedWriteActions,
      applier: projectDatasetEditPlanApplier,
      validateCurrentPlan: context => actionPrincipals.validatePlan(context)
    })] : []),
    createDataConnectionOntologyEditExecutor(dataConnectionService),
    createInterfaceDataConnectionActionExecutor({
      ontology: ontologyService,
      dataConnection: dataConnectionService
    }),
    createLogicFunctionActionExecutor({
      logic: logicService,
      actionTypes: async (proposal) => {
        const action = await publishedWriteAction(proposal.actionTypeId ?? proposal.operation, proposal);
        return action ? [action] : [];
      },
      applier: functionEditPlanApplier
    })
  ]);
  const reminderPersistence = persistence instanceof PostgresPlatformPersistenceService
    ? new PostgresPlatformActionReminderPersistence(persistence.postgresPoolForInternalAdapters(),() => persistence.ready(),
      (key,task) => persistence.withAdvisoryLock(key,task)) : persistence;
  const actionReminders = reminderPersistence ? new ActionReminderService(createPlatformActionReminderPersistence(reminderPersistence), objectService, options.runtimeId) : undefined;
  const agentJobReviews = persistence instanceof PostgresPlatformPersistenceService
    ? new PlatformAgentJobReviewService(new PostgresPlatformResourceKernelPersistence(persistence.postgresPoolForInternalAdapters(),()=>persistence.ready()),
      (key,task)=>persistence.withAdvisoryLock(key,task),options.runtimeId) : undefined;
  const actionSideEffectDispatcher = options.actionSideEffectDispatcher
    ?? createDataConnectionActionSideEffectDispatcher({
      dataConnection: dataConnectionService,
      schedules: options.actionScheduleService,
      functions: createLogicActionSideEffectFunctionResolver(logicService),
      notifications: createPlatformInboxActionNotificationSender({
        reminders: actionReminders,
        functions: createLogicActionSideEffectFunctionResolver(logicService)
      })
    });
  const actionNativeSourceAuthority=createActionNativeSourceAuthority({appRoot,namespace:options.runtimeId,auth:()=>({resolveModelAuthorityCredential:async reference=>{const credential=await platformRuntimeModelCredentialResolver(projectService)(reference);if(!credential)throw new Error("Original Action credential is unavailable");return credential;}}),objects:objectService,ontology:ontologyService});
  writeProposalServices = createPlatformWriteProposalServices({
    nativeSourceAuthority:actionNativeSourceAuthority,
    evidenceOriginAuthority:{authorizeResponseIntent:async(reference,record)=>{
      const authority=agentService?.supervision?.actionEvidenceOrigin;
      if(!authority?.authorizeResponseIntent)throw Object.assign(new Error("Situation response intent authority is unavailable"),{status:503});
      await authority.authorizeResponseIntent(reference,record);
    },authorize:async(reference,access,mode)=>{
      const authority=agentService?.supervision?.actionEvidenceOrigin;
      if(!authority)throw Object.assign(new Error("Situation Action evidence authority is unavailable"),{status:503});
      await authority.authorize(reference,access,mode);
    }},
    actionRuntimeAuthority: options.actionRuntimeAuthority,
    logicEvidenceVerifier: createActionLogicEvidenceVerifier({logic: logicService, projects: projectService}),
    actionTypes: publishedWriteActions,
    currentActionType: publishedWriteAction,
    resolveAutomaticIntakePolicy: async (policyId, scope) => {
      const matches = (await publishedWriteActions(scope)).filter(action => action.automaticIntakePolicy?.policyId === policyId);
      return matches.length === 1 ? publishedAutomaticIntakePolicy(matches[0]!, scope) : null;
    },
    persistence: persistence?.writeProposals,
    kernelPersistence: persistence,
    namespace: options.runtimeId,
    executor: governedActionExecutor,
    executorBindings: options.governedWriteExecutorBindings,
    objectWriteAuthorizer: createPlatformActionObjectWriteAuthorizer({
      nativeSourceAuthority:actionNativeSourceAuthority,
      actionTypes: publishedWriteActions,
      ontology: ontologyService,
      objects: objectService,
      projects: projectService
    }),
    sideEffectDispatcher: actionSideEffectDispatcher,
    ...(actionAttachments && actionMedia
      ? { payloadCommitter: createActionPayloadCommitter(actionAttachments, actionMedia) }
      : {}),
    outcomeEvidenceVerifier: createPlatformOutcomeEvidenceVerifier({
      objects: objectService,
      projects: projectService
    })
  });
  const actionTestRunService = createActionTestRunService(
    governedActionExecutor,
    persistence
      ? createPersistenceActionTestRunEvidenceRepository(persistence, options.runtimeId)
      : undefined,
    createActionTestRunWritebackExecutor(actionSideEffectDispatcher)
  );
  const workflowCatalog = persistence instanceof PostgresPlatformPersistenceService ? new WorkflowCatalogService(
    new PostgresWorkflowCatalog(persistence.postgresPoolForInternalAdapters(), undefined, () => persistence.ready()), persistenceNamespace(options.runtimeId)
  ) : undefined;
  const services: PlatformRuntimeServices = {
    system: systemService,
    redis,
    cache,
    rateLimits,
    controlPanel: controlPanelService,
    ...(persistence ? {
      governedTasks: createGovernedExternalTaskService({
        appRoot,
        persistence,
        namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform",
        schedulingPolicies: loadGovernedExternalTaskSchedulingPolicies(appRoot),
        alertThresholds: loadGovernedExternalTaskAlertThresholds(appRoot),
        completionValidators: {
          [SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID]: validateSimulationWorkerFleetCapacityCompletion
        }
      })
    } : {}),
    aipControl: aipControlService,
    identity: createConfiguredPlatformIdentityService({ runtimeId: options.runtimeId }),
    ontology: ontologyService,
    objects: objectService,
    modelStudio: modelStudioService,
    modelResources: modelResourceService,
    vectorStore: vectorStoreService,
    sqlStudio: sqlStudioService,
    pipeline: pipelineRuntimeService,
    ...(pipelineBuildScheduleScheduler ? { pipelineBuildScheduleScheduler } : {}),
    ...(pipelineEventReplayGovernanceScheduler ? { pipelineEventReplayGovernanceScheduler } : {}),
    ...(options.runtime ? { assetGraph: createPlatformAssetGraphService(options.runtime) } : {}),
    ...(options.runtime ? { workflowLineage: createWorkflowLineageService(options.runtime, persistence) } : {}),
    ...(workflowCatalog ? { workflowCatalog } : {}),
    analysis: analysisService,
    documentContent: documentContentService,
    simulation: simulationService,
    get simulationPendingRecoveryScheduler() {
      return simulationPendingRecoveryScheduler;
    },
    set simulationPendingRecoveryScheduler(service) {
      simulationPendingRecoveryScheduler = service;
    },
    dataConnection: dataConnectionService,
    ...(dataConnectionStreamKernel ? { dataConnectionStreamKernel } : {}),
    ...(dataConnectionStreamWorkers ? { dataConnectionStreamWorkers } : {}),
    ai: aiService,
    tools: toolService,
    mcp: createPlatformMcpSurfaceService({
      ontology: ontologyService,
      objects: objectService,
      projects: projectService,
      actions: actionService,
      logic: logicService,
      tools: toolService
    }),
    actions: actionService,
    actionTestRuns: actionTestRunService,
    actionPrincipals,
    actionReminders,
    agentJobReviews,
    ...(options.actionScheduleService ? { actionSchedules: options.actionScheduleService } : {}),
    ...(options.actionBranchService ? { actionBranches: options.actionBranchService } : {}),
    ...(actionAttachmentCleanupScheduler ? { actionAttachmentCleanupScheduler } : {}),
    logic: logicService,
    logicMonitorScheduler,
    resourceManagement: resourceManagementService,
    ...writeProposalServices
  };
  attachSimulationWorkerRuntime(services, simulationRuntime.workerRuntime);
  workflowLineageService = services.workflowLineage;
  mcpService = services.mcp;
  assetGraphService = services.assetGraph;
  pipelineService = services.pipeline;
  if (!options.enableFoundryCoreServices) {
    return services;
  }
  if (!persistence) {
    throw new Error("PostgreSQL persistence is required before composing Foundry core services.");
  }
  const foundryPersistence = persistence;
  const memoryRuntimeAuthority = {
    projects: () => projectService,
    resolveCredential: platformRuntimeModelCredentialResolver(projectService),
    ...agentMemorySourceAuthority(() => agentService)
  };
  memoryService = createMemoryService(appRoot, runtimeStorage, foundryPersistence, vectorStoreService, modelResourceService, memoryRuntimeAuthority);
  const projectionTenant = platformTenantScope({
    organizationId: options.organizationId,
    spaceId: options.defaultSpaceId
  });
  const projectionRuntime = createPlatformCoreProjectionRuntime({
    appRoot, runtimeId: options.runtimeId, runtimeStorage, foundryPersistence,
    projectionTenant, vectorStoreService, modelResourceService, memoryRuntimeAuthority,
    dataConnectionService, dataConnectionStreamWorkers, dataConnectionStreamKernel
  });
  projectionScheduler = projectionRuntime.scheduler;
  const materializationWorkerSchedulerConfig = platformMaterializationWorkerSchedulerConfig();
  const materializationWorker = createPlatformCoreMaterializationWorkerService({
    appRoot,
    persistence: foundryPersistence,
    services: {
      aipControl: aipControlService,
      dataConnection: dataConnectionService,
      logic: logicService,
      objects: objectService,
      ontology: ontologyService,
      projects: projectService,
      resourceManagement: resourceManagementService,
      tools: toolService,
      workflowLineage: workflowLineageService
    }
  });
  materializationWorkerScheduler = createPlatformMaterializationWorkerScheduler({
    worker: materializationWorker,
    runOptions: {
      namespace: options.runtimeId,
      workerId: `${options.runtimeId}:materialization-worker`,
      ...projectionTenant,
      // Full tenant projections can spend several minutes in synchronous
      // canonicalization and serialization. Keep the claim valid across that
      // bounded work even when the event loop cannot run lease heartbeats.
      leaseMs: 15 * 60 * 1000
    },
    intervalMs: materializationWorkerSchedulerConfig.intervalMs
  });
  const dataConnectionSyncSchedulerConfig = platformDataConnectionSyncSchedulerConfig();
  dataConnectionSyncScheduleScheduler = createDataConnectionSyncScheduleScheduler({
    dataConnection: {
      drainSyncSchedules: (request, scope) => dataConnectionService.drainSyncSchedules!(
        request, scope, platformRuntimeModelPrincipalResolver(projectService)
      ),
      listSyncSchedules: createDataConnectionBackgroundScheduleReader({
        storage: runtimeStorage,
        persistence,
        registry: dataConnectionService.registry,
        resolveSourceRuntimeAuthority: options.dataConnectionSourceRuntimeAuthority
      }),
      reconcileSyncScheduleHealth: dataConnectionService.reconcileSyncScheduleHealth!
    },
    scope: projectionTenant,
    listBackgroundScopes: dataConnectionBackgroundScopeReader(foundryPersistence.dataConnectionAudit, runtimeStorage.namespace, "sync-schedules"),
    intervalMs: dataConnectionSyncSchedulerConfig.intervalMs,
    limit: dataConnectionSyncSchedulerConfig.limit,
    requestedBy: `${options.runtimeId}:data-connection-sync-scheduler`
  });
  const notepadAiJobSchedulerConfig = platformNotepadAiJobSchedulerConfig();
  if (projectService && foundryPersistence.notepadAiJobs) {
    const tenant = platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    });
    notepadAiJobScheduler = createPlatformNotepadAiJobScheduler({
      worker: createPlatformNotepadAiRuntimeJobWorker({
        appRoot,
        persistence: foundryPersistence,
        storage: runtimeStorage,
        projects: projectService,
        vectorStore: vectorStoreService,
        operations: () => toolService?.operations,
        resolveObjectSecurityPrincipal: async (actor, tenant) => await platformRuntimeModelPrincipalResolver(projectService)(actor, tenant) ?? null,
        resolveModelAuthorityCredential: async reference => {
          const value = await platformRuntimeModelCredentialResolver(projectService)(reference);
          if (!value) throw new Error("Original Notepad credential is unavailable");
          return value;
        },
        tenant
      }),
      scope: { namespace: options.runtimeId, ...tenant },
      workerId: `${options.runtimeId}:notepad-ai-jobs`,
      intervalMs: notepadAiJobSchedulerConfig.intervalMs,
      leaseMs: notepadAiJobSchedulerConfig.leaseMs
    });
  }
  workshopService = createWorkshopService(
    appRoot,
    runtimeStorage,
    foundryPersistence,
    projectService,
    vectorStoreService,
    modelResourceService,
    platformRuntimeModelPrincipalResolver(projectService)
  );
  const agentProgressPubSubConfig = platformAgentProgressPubSubConfig();
  const agentProgressBus = agentProgressPubSubConfig.enabled
    ? createRedisPlatformAgentJobProgressBus(redis)
    : undefined;
  const agentSupervisionConfig = platformAgentSupervisionConfig();
  agentService = createPlatformAgentStudioService(runtimeStorage, foundryPersistence, {
    supervisionEnabled: agentSupervisionConfig.enabled,
    cadSituationSource: createCadSituationSource(() => services.cad),
    situationEvidenceSources: [createCadInventorySituationSource(() => services.cad)],
    situationImpactReader:createSituationImpactReadPort({tools:()=>toolService}),
    situationResponsePreparation:createActionResponsePreparationPort({actions:()=>actionService,projects:()=>projectService,objects:()=>objectService,ontology:()=>ontologyService,
      foundryConfig:()=>foundryConfigService,proposals:()=>writeProposalServices?.writeProposals,dryRuns:()=>writeProposalServices?.writeDryRuns,executions:()=>writeProposalServices?.writeExecutions,persistence:()=>persistence}),
    resolveModelAuthorityCredential: platformRuntimeModelCredentialResolver(projectService),
    readBusinessSituation: createOperationalApplicationMonitorReader({ applications: () => applicationService,
      objects: objectService, ontology: ontologyService, foundryConfig: () => foundryConfigService, persistence: foundryPersistence }),
    runtimeId: options.runtimeId,
    appRoot,
    defaultProjectId: `project-${options.runtimeId}-workspace`,
    defaultModel: "runtime-default",
    resolveDefaultModel: (tenant) => resolveAipDefaultModelId(appRoot, runtimeStorage, foundryPersistence, modelResourceService, tenant),
    toolNames: PLATFORM_AGENT_STUDIO_DEFAULT_TOOL_NAMES,
    objects: objectService,
    tools: toolService,
    actions: actionService,
    logic: logicService,
    memory: memoryService,
    projects: projectService,
    dataConnectionStreamKernel,
    sessionFileTextExtractor: (input) => /\.(dwg|dxf)$/i.test(input.fileName) ? extractSessionCad(input) : createStructuredDocumentTextExtraction(input.content, {
      fileName: input.fileName,
      ...(input.mimeType ? { mimeType: input.mimeType } : {})
    }, input.maxBytes),
    awareness: createPlatformAgentAwarenessProvider({
      runtimeId: options.runtimeId,
      projects: projectService,
      analysis: analysisService,
      sqlStudio: sqlStudioService,
      modelStudio: () => modelStudioService,
      workshop: () => workshopService,
      applications: () => applicationService,
      assetGraph: services.assetGraph,
      code: foundryCodeOperations,
      pipeline: services.pipeline,
      foundryConfig: () => foundryConfigService,
      actions: actionService,
      dataConnection: dataConnectionService,
      objects: objectService,
      logic: logicService,
      mcp: services.mcp,
      system: systemService,
      memory: memoryService,
      modelResources: modelResourceService,
      resourceManagement: resourceManagementService,
      agentOperations: () => agentService,
      ...(services.workflowLineage ? { workflowLineage: services.workflowLineage } : {})
    }),
    ...(agentProgressBus
      ? {
          jobProgressPublisher: agentProgressBus,
          jobProgressSubscriber: agentProgressBus
        }
      : {})
  });
  const agentJobSchedulerConfig = platformAgentJobSchedulerConfig();
  const agentJobTenant = platformTenantScope({
    organizationId: options.organizationId,
    spaceId: options.defaultSpaceId
  });
  const agentJobSchedulerFairnessPersistence = foundryPersistence.agents;
  const agentJobSchedulerFairnessStore =
    agentJobSchedulerFairnessPersistence?.loadAgentJobSchedulerFairnessState &&
    agentJobSchedulerFairnessPersistence.saveAgentJobSchedulerFairnessState
      ? createPlatformAgentPersistenceJobSchedulerFairnessStore(
          {
            loadAgentJobSchedulerFairnessState:
              agentJobSchedulerFairnessPersistence.loadAgentJobSchedulerFairnessState.bind(
                agentJobSchedulerFairnessPersistence
              ),
            saveAgentJobSchedulerFairnessState:
              agentJobSchedulerFairnessPersistence.saveAgentJobSchedulerFairnessState.bind(
                agentJobSchedulerFairnessPersistence
              )
          },
          persistenceNamespace(runtimeStorage.namespace),
          undefined,
          agentJobTenant
        )
      : undefined;
  agentJobScheduler = createPlatformAgentJobScheduler({
    agents: agentService,
    workerId: `${options.runtimeId}:agent-jobs`,
    supervisionAdditionalProjectIds: agentSupervisionConfig.additionalProjectIds,
    intervalMs: agentJobSchedulerConfig.intervalMs,
    leaseMs: agentJobSchedulerConfig.leaseMs,
    maxJobsPerTick: agentJobSchedulerConfig.maxJobsPerTick,
    maxConcurrency: agentJobSchedulerConfig.maxConcurrency,
    filters: { ...agentJobTenant, ...(agentJobSchedulerConfig.projectId
      ? { projectId: agentJobSchedulerConfig.projectId } : {}) },
    ...(agentJobSchedulerFairnessStore ? { fairnessStore: agentJobSchedulerFairnessStore } : {}),
    context: {
      objects: objectService,
      tools: toolService,
      actions: actionService,
      logic: logicService
    }
  });
  if (agentService.supervision && agentSupervisionConfig.enabled) {
    agentSupervisionScheduler = createAgentSupervisionScheduler({
      supervision: agentService.supervision,
      jobs: agentJobScheduler,
      additionalProjectIds: agentSupervisionConfig.additionalProjectIds,
      filters: { ...agentJobTenant, ...(agentJobSchedulerConfig.projectId
        ? { projectId: agentJobSchedulerConfig.projectId } : {}) },
      intervalMs: agentSupervisionConfig.intervalMs
    });
  }
  const agentSessionCleanupSchedulerConfig = platformAgentSessionCleanupSchedulerConfig();
  agentSessionCleanupScheduler = createPlatformAgentSessionCleanupScheduler({
    agents: {
      cleanupSessions: agentService.cleanupSessions?.bind(agentService) ?? (async () => {
        throw new Error("agent session cleanup is not attached");
      })
    },
    intervalMs: agentSessionCleanupSchedulerConfig.intervalMs,
    limit: agentSessionCleanupSchedulerConfig.limit,
    request: {
      actor: `${options.runtimeId}:agent-session-cleanup`,
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
    }
  });
  const foundryConfigContext: FoundryConfigValidationContext = {
    tenant: {
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
    },
    ontology: (scope) => ontologyService.registryForAuthoring ? ontologyService.registryForAuthoring(scope) : ontologyService.registry(scope),
    ...(ontologyProvider.readRegistryForAuthoring ? { readOntologyForAuthoring: ontologyProvider.readRegistryForAuthoring.bind(ontologyProvider) } : {}),
    actions: () => actionService.registry(),
    readActionsForAuthoring: (scope) => actionDefinitionRegistryForAuthoring(
      { actions: actionService, foundryConfig: foundryConfigService }, scope
    ),
    actionTestRunEvidence: (query) => actionTestRunService.listEvidence(query),
    projects: projectService,
    ontologyOverlays: ontologyProvider,
    objectIndex: {
      read: (readOptions = {}) => readActiveOntologyObjectIndex(foundryPersistence, {
        namespace: runtimeStorage.namespace ?? options.runtimeId,
        options: readOptions
      })
    }
  };
  foundryConfigService = createFoundryConfigService(appRoot, runtimeStorage, foundryPersistence, foundryConfigContext);
  codeService = createCodeService(
    appRoot,
    runtimeStorage,
    foundryPersistence,
    projectService,
    platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    }),
    () => ontologyService.registry(),
    dataConnectionService,
    modelResourceService,
    objectService,
    logicService,
    createCodeBuildDependencyResolver({projects: () => projectService, ontology: () => ontologyService,
      dataConnection: () => dataConnectionService, logic: () => logicService, code: () => codeService})
  );
  developerApplicationService = createDeveloperApplicationService({
    appRoot,
    storage: runtimeStorage,
    persistence: foundryPersistence,
    ontology: ontologyService,
    actions: actionService,
    agents: agentService,
    logic: logicService,
    resolveOperationBinding: createDeveloperApplicationOperationResolver({ tools: toolService, projects: projectService, agents: agentService })
  });
  const applicationWorkbenchService = createPlatformApplicationWorkbenchService(
    appRoot,
    runtimeStorage,
    foundryPersistence,
    foundryConfigContext.tenant
  );
  const marketplaceService = createMarketplaceService(
    appRoot,
    options.marketplaceCatalog ?? PLATFORM_MARKETPLACE_CATALOG,
    runtimeStorage,
    foundryPersistence,
    {
      ...foundryConfigContext,
      foundryConfig: foundryConfigService,
      workshop: workshopService,
      workshopProjects: projectService,
      dataConnection: dataConnectionService,
      dataConnectionProjects: projectService,
      get simulation() { return services.simulation; },
      scenarioProjects: projectService,
      projectResources: projectService,
      pipelineBuilds: pipelineRuntimeService,
      vertexProjects: projectService,
      vertexObjects: objectService,
      code: codeService,
      aipControl: aipControlService,
      modelResources: modelResourceService,
      agents: agentService,
      agentProjects: projectService,
      logic: logicService,
      logicProjects: projectService,
      tools: toolService,
      developerApplications: developerApplicationService,
      runtimePluginOperations: () => runtimePluginOperationLifecycle(toolService),
      productTransferSigningKey: process.env.FOUNDRY_MARKETPLACE_TRANSFER_SIGNING_KEY,
      productTransferSigningKeyId:
        process.env.FOUNDRY_MARKETPLACE_TRANSFER_SIGNING_KEY_ID,
      productTransferTrustedKeys:
        process.env.FOUNDRY_MARKETPLACE_TRANSFER_TRUSTED_KEYS,
      foundryProductStatusReporter: options.marketplaceFoundryProductStatusReporter,
      connectedHubClient: options.marketplaceConnectedHubClient,
      connectedHubSecrets: createPlatformSecretStore(appRoot, runtimeStorage, foundryPersistence),
      installationSchedulerStatus: () => marketplaceInstallationReconciliationScheduler
        ? {
            ...marketplaceInstallationReconciliationScheduler.status(),
            started: marketplaceInstallationReconciliationScheduler.started(),
          }
        : undefined,
      actionRegistryForScope: async (scope) => (
        await actionRegistryForScopeWithOverlays(
          {
            actions: actionService,
            foundryConfig: foundryConfigService
          },
          scope
        )
      ).registry,
      ontologyRegistryForScope: async (scope) => ontologyService.registry({
        projectId: scope.projectId,
        scope: "project"
      })
    }
  );
  foundryConfigContext.marketplaceProductPublicationPolicy = async (
    { storeId, projectId },
    tenant
  ) => {
    const store = (await marketplaceService.stores({ ...tenant, projectId }))
      .find((candidate) => candidate.storeId === storeId);
    if (!store || store.kind !== "local" || store.projectId !== projectId) {
      return undefined;
    }
    return marketplaceProductPublicationPolicy(store);
  };
  const marketplaceReconciliationConfig =
    platformMarketplaceReconciliationSchedulerConfig();
  marketplaceInstallationReconciliationScheduler =
    marketplaceService.reconcileInstallation
      ? new MarketplaceInstallationReconciliationScheduler(
          marketplaceService as Required<
            Pick<typeof marketplaceService, "installations" | "reconcileInstallation">
          > & Pick<
            typeof marketplaceService,
            "resumeInstallationBatches" | "resumeInstallations" | "resumeUninstalls"
            | "runAutoUpgrades" | "reportFoundryProductStatuses" | "publishConnectedHubReleases"
          >,
          platformTenantScope({
            organizationId: options.organizationId,
            spaceId: options.defaultSpaceId
          }),
          `${options.runtimeId}:marketplace-installation-reconciler`,
          {
            intervalMs: marketplaceReconciliationConfig.intervalMs,
            limit: marketplaceReconciliationConfig.limit
          }
        )
      : undefined;
  Object.assign(services, {
    persistence: foundryPersistence,
    projections: projectionRuntime.workers,
    projectionScheduler,
    materializationWorkerScheduler,
    dataConnectionSyncScheduleScheduler,
    notepadAiJobScheduler,
    agentJobScheduler,
    agentSupervisionScheduler,
    agentSessionCleanupScheduler,
    marketplaceInstallationReconciliationScheduler,
    foundryConfig: foundryConfigService,
    marketplace: marketplaceService,
    projects: projectService,
    resourceManagement: resourceManagementService,
    code: codeService,
    memory: memoryService,
    workshop: workshopService,
    applications: applicationService = createPlatformApplicationRegistryService({
      workshop: workshopService,
      agents: agentService,
      workbench: applicationWorkbenchService
    }),
    developerApplications: developerApplicationService,
    assistant: createPlatformCoreAssistantService(options, {
      appRoot,
      storage: runtimeStorage,
      persistence,
      tools: toolService
    }),
    agents: agentService
  });
  attachPlatformCoreApplicationOperations(services, {appRoot, persistenceNamespace: persistenceNamespace(runtimeStorage.namespace)});
  attachPlatformCoreExecutionOperations(services, undefined, { appRoot, storage: runtimeStorage, namespace: persistenceNamespace(runtimeStorage.namespace),
    nativeApplicationTenants: nativeApplicationWorkerTenants(platformTenantScope({organizationId:options.organizationId,spaceId:options.defaultSpaceId})),
    tenants: pipelineBuildWorkerTenants(platformTenantScope({ organizationId: options.organizationId, spaceId: options.defaultSpaceId })) });
  attachPlatformCorePublishedOperations(services);
  attachPlatformCoreFoundationOperations(services);
  attachPlatformCoreRuntimePluginOperations(services, { appRoot, persistence: foundryPersistence, namespace: persistenceNamespace(runtimeStorage.namespace) });
  attachPlatformCoreWorkflowRuntime(services, options, {appRoot, namespace:persistenceNamespace(runtimeStorage.namespace)});
  return services;
}

export async function createPlatformCoreRuntimeServicesAsync(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions = DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS
): Promise<PlatformRuntimeServices> {
  return initializeCoreRuntimeWithReadyPersistence(
    () => platformCorePersistence(appRoot),
    persistence => createPlatformCoreRuntimeServicesWithPersistence(appRoot, options, persistence),
    services => initializePlatformCoreRuntimeServices(services, options, appRoot)
  );
}

function platformCorePersistence(appRoot: string) {
  return process.env[PLATFORM_PERSISTENCE_MODE_ENV]?.trim().toLowerCase() === "memory"
    ? createMemoryPlatformPersistence()
    : requireConfiguredPlatformPersistence(appRoot);
}
