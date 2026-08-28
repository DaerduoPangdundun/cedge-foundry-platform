import {
  createFoundryConfigService,
  createMarketplaceService,
  rebuildMarketplaceCatalogProjection
} from "../../core/runtime/control_plane_services.js";
import type { FoundryConfigValidationContext } from "../../platform/foundry-config/foundry_config.js";
import { marketplaceProductPublicationPolicy } from "../../marketplace/stores/marketplace_store_settings.js";
import { MarketplaceInstallationReconciliationScheduler } from "../../marketplace/installation/marketplace_installation_reconciliation_scheduler.js";
import type { SimulationProjectScope } from "#shared/simulation";
import { createAipControlService, defaultAipControlSettings, resolveAipDefaultModelId } from "../../aip_control/aip_control.js";
import { createControlPanelService } from "../../control_panel/control_panel.js";
import { createDataConnectionRetentionRequestProvider } from "../../control_panel/data_connection_retention_requests.js";
import { createDataConnectionServiceFromConnectors } from "../../data_connection/connectors/service.js";
import { createDataConnectionStreamKernel } from "../../data_connection/streaming/stream_kernel.js";
import {
  configuredRedisStreamUrlResolver as environmentRedisStreamUrlResolver,
  createDataConnectionStreamWorkerRegistry
} from "../../data_connection/streaming/stream_worker_registry.js";
import {
  createConfiguredRedisStreamUrlResolver
} from "../../data_connection/streaming/configured_redis_stream_runtime.js";
import {
  createDataConnectionStreamAlertProjectionWorker
} from "../../data_connection/streaming/stream_alert_worker.js";
import {
  createDataConnectionStreamArchiveProjectionWorker
} from "../../data_connection/streaming/stream_archive_worker.js";
import {
  createDataConnectionActionSideEffectDispatcher,
  createLogicActionSideEffectFunctionResolver,
  createPlatformInboxActionNotificationSender
} from "../../actions/execution/action_side_effect_dispatcher.js";
import { actionRegistryForScopeWithOverlays } from "../../actions/registry/service.js";
import { createDataConnectionSyncScheduleScheduler } from "../../data_connection/sync/sync_schedule_scheduler.js";
import {
  createCodeService,
  createMemoryService,
  createProjectService,
  createWorkshopService
} from "../../core/runtime/platform_core_services.js";
import { convergeBuiltInProjectCatalog } from "../../platform/projects/platform_projects.js";
import { createPlatformAgentStudioService } from "../../platform/agents/platform_agents.js";
import { createPlatformAgentAwarenessProvider } from "../../platform/agents/platform_agent_awareness_context.js";
import {
  createPlatformAgentJobScheduler,
  createPlatformAgentPersistenceJobSchedulerFairnessStore
} from "../../platform/agents/platform_agent_job_scheduler.js";
import {
  createPlatformAgentSessionCleanupScheduler
} from "../../platform/agents/platform_agent_session_cleanup_scheduler.js";
import { createRedisPlatformAgentJobProgressBus } from "../../platform/agents/platform_agent_progress_redis.js";
import { createPlatformAnalysisService } from "../../platform/analysis/platform_analysis.js";
import { createPlatformApplicationWorkbenchService } from "../../platform/applications/platform_application_workbench.js";
import { createPlatformApplicationRegistryService } from "../../platform/applications/platform_applications.js";
import { createDeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import { createConfiguredPlatformIdentityService } from "../../platform/identity/platform_identity.js";
import { createStaticLogicService } from "../../platform/logic/platform_logic.js";
import { createLogicActionProposalPersistenceRuntime } from "../../platform/logic/platform_logic_action_proposal_persistence.js";
import {
  createHttpLogicFunctionDeploymentRuntimeFromEnvironment
} from "../../platform/logic/http_logic_function_deployment_runtime.js";
import { createPlatformLogicMonitorScheduler } from "../../platform/logic/platform_logic_monitor_scheduler.js";
import { createOtlpHttpLogicTelemetryExporterFromEnvironment } from "../../platform/logic/platform_logic_otlp_exporter.js";
import { createLogicFunctionMonitorScopeResolver } from "../../platform/logic/platform_logic_monitor_scopes.js";
import { createPlatformModelStudioService } from "../../platform/models/platform_model_studio.js";
import { createPlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import { createPlatformMcpSurfaceService } from "../../platform/mcp/platform_mcp_projection.js";
import { createPlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import { createPlatformSimulationService } from "../../platform/simulation/platform_simulation.js";
import { createConfiguredPostgresSimulationServiceFromPersistence } from "../../platform/simulation/postgres_simulation_runtime.js";
import { createPlatformDefaultSimulationProfileRuntime } from "../simulation/platform_default_simulation_profiles.js";
import {
  createMemorySimulationStore,
  type SimulationStore
} from "../../platform/simulation/simulation_store.js";
import { createPostgresSimulationStore } from "../../platform/simulation/postgres_simulation_store.js";
import { createMemorySimulationWorkerStores } from "../../platform/simulation/memory_simulation_worker_store.js";
import {
  createMemorySimulationWorkerOutputReplaySource
} from "../../platform/simulation/memory_simulation_worker_output_replay_source.js";
import {
  createPostgresSimulationWorkerStores
} from "../../platform/simulation/postgres_simulation_worker_store.js";
import type { SimulationWorkerStores } from "../../platform/simulation/simulation_worker_store.js";
import {
  createMemorySimulationWorkerPendingRecoveryRetryStateProvider,
  type SimulationWorkerPendingRecoveryRetryStateProvider
} from "../../platform/simulation/simulation_worker_pending_commit_retry_state.js";
import {
  createPostgresSimulationWorkerPendingRecoveryRetryStateProvider
} from "../../platform/simulation/postgres_simulation_retry_state_provider.js";
import {
  createPostgresSimulationWorkerOutputReplaySource
} from "../../platform/simulation/postgres_simulation_output_replay_source.js";
import {
  createSimulationWorkerCallbackRuntimeHandler
} from "../../platform/simulation/simulation_worker_callback_runtime_handler.js";
import {
  createSimulationWorkerClaimRuntimeHandler
} from "../../platform/simulation/simulation_worker_claim_runtime_handler.js";
import { createSimulationWorkerOperationsService } from "../../platform/simulation/simulation_worker_operations_service.js";
import { createSimulationWorkerTelemetryService } from "../../platform/simulation/simulation_worker_telemetry_service.js";
import { createSimulationWorkerFleetSamplerCoordinationService } from "../../platform/simulation/simulation_worker_fleet_sampler_coordination_service.js";
import { createSimulationWorkerFleetScalingService } from "../../platform/simulation/simulation_worker_fleet_scaling_service.js";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "../../platform/simulation/simulation_worker_fleet_sampler_coordinator.js";
import { createPostgresSimulationWorkerFleetSamplerCoordinator } from "../../platform/simulation/postgres_simulation_worker_fleet_sampler_coordinator.js";
import {
  createSimulationWorkerJobEnqueueService
} from "../../platform/simulation/simulation_worker_job_enqueue_service.js";
import {
  createSimulationWorkerJobEnqueueRuntimeHandler
} from "../../platform/simulation/simulation_worker_job_enqueue_runtime_handler.js";
import {
  createSimulationWorkerJobQueryService
} from "../../platform/simulation/simulation_worker_job_query_service.js";
import {
  createSimulationWorkerJobQueryRuntimeHandler
} from "../../platform/simulation/simulation_worker_job_query_runtime_handler.js";
import {
  createSimulationWorkerResultQueryService
} from "../../platform/simulation/simulation_worker_result_query_service.js";
import {
  createSimulationWorkerResultQueryRuntimeHandler
} from "../../platform/simulation/simulation_worker_result_query_runtime_handler.js";
import {
  createSimulationWorkerOutputReplayQueryRuntimeHandler
} from "../../platform/simulation/simulation_worker_output_replay_query_runtime_handler.js";
import {
  createMemorySimulationWorkerPendingRecoverySchedulerStateStore,
  type SimulationWorkerPendingRecoverySchedulerStateStore
} from "../../platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state.js";
import {
  createPostgresSimulationPendingRecoverySchedulerStateStore
} from "../../platform/simulation/postgres_simulation_scheduler_state_store.js";
import {
  createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver
} from "../../platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.js";
import {
  createSimulationWorkerPendingRecoveryRuntimeFromEnv
} from "../../platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.js";
import type {
  SimulationWorkerOutputReplaySource
} from "../../platform/simulation/simulation_worker_output_replay_source.js";
import { DEFAULT_SIMULATION_LIMITS } from "../../platform/simulation/simulation_limits.js";
import { createPlatformCoreSimulationSnapshotMaterializer } from "./platform_core_simulation_snapshot_materializer.js";
import { createPlatformVectorStoreService } from "../../platform/vector-store/platform_vector_store.js";
import { createSqlStudioService } from "../../platform/sql-studio/platform_sql_studio.js";
import { createPipelineService } from "../../pipeline/core/service.js";
import { createPipelineEventReplayGovernanceScheduler } from "../../pipeline/scheduling/event_replay_governance_scheduler.js";
import { createPipelineBuildScheduleScheduler } from "../../pipeline/scheduling/build_schedule_scheduler.js";
import { persistPipelineBuildScheduleRuntime } from "../../pipeline/scheduling/schedule_runtime_persistence.js";
import { createPlatformAssetGraphService } from "../../asset_graph/platform_asset_graph_service.js";
import { createWorkflowLineageService } from "../../workflow_lineage/workflow_lineage_service.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { createPlatformCacheService } from "../../core/cache/platform_cache.js";
import { createPlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";
import {
  PostgresPlatformPersistenceService,
  requireConfiguredPlatformPersistence
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import {
  createPlatformProjectionWorkerService,
  requirePlatformProjectionWorkerPersistence
} from "../../core/persistence/platform_projection_workers.js";
import { createPlatformMaterializationWorkerScheduler } from "../../core/persistence/platform_materialization_worker_scheduler.js";
import { createGovernedExternalTaskService } from "../../platform/governed-tasks/governed_external_task_service.js";
import { validateSimulationWorkerFleetCapacityCompletion } from "../../platform/simulation/simulation_worker_fleet_capacity_provider.js";
import { SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID } from "#shared/simulation";
import {
  loadGovernedExternalTaskAlertThresholds,
  loadGovernedExternalTaskSchedulingPolicies
} from "../../platform/governed-tasks/governed_external_task_registry.js";
import { createPlatformProjectionScheduler } from "../../core/persistence/platform_projection_scheduler.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { createPlatformRedisService } from "../../core/redis/platform_redis.js";
import { createRuntimeOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import { createFoundryConfigOntologyOverlayStore } from "../../ontology/storage/platform_ontology_overlays.js";
import { createIndexedObjectService } from "../../platform/objects/platform_object_service.js";
import {
  readActiveOntologyObjectIndex,
  reconcileActiveOntologyObjectIndex
} from "../../platform/objects/platform_object_index_lifecycle.js";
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
import { createPlatformCoreSystemService } from "./platform_core_runtime_system.js";
import {
  createPlatformCoreObjectProviderRegistrySource,
  createPlatformCoreObjectRecordSource,
  createPlatformCoreOntologyService
} from "./platform_core_runtime_objects.js";
import { createPlatformCoreActionService } from "./platform_core_runtime_actions.js";
import { createPlatformCoreAssistantService } from "./platform_core_runtime_assistant.js";
import {
  attachPostgresPlatformCoreSimulationRuntime,
  attachSimulationWorkerRuntime,
  createPlatformCoreSimulationPendingRecoveryScheduler,
  platformSimulationPersistenceMode
} from "./platform_core_runtime_simulation.js";
import {
  loadPlatformPluginRegistrySnapshot
} from "../../core/runtime/platform_runtime_plugins.js";
import { buildRuntimePluginsResponse } from "../../core/runtime/platform_runtime_plugin_summary.js";
import { createFoundryConfigOntologyDefinitionProjectionWorker } from "../../platform/foundry-config/foundry_config_ontology_projection_runner.js";
import {
  platformAgentJobSchedulerConfig,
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
  platformPipelineEventReplayGovernanceSchedulerConfig,
  platformProjectionSchedulerConfig
} from "../../core/runtime/runtime_env.js";
import { createLongTurnMemoryIngestProjectionWorker } from "../../memory/memory.js";
import { createPlatformNotepadAiRuntimeJobWorker } from "../../notepad_ai/jobs/platform_notepad_ai_job_runtime.js";
import { createPlatformNotepadAiJobScheduler } from "../../notepad_ai/jobs/platform_notepad_ai_job_scheduler.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { createDataConnectionSourceMirrorProjectionWorker } from "../../data_connection/sync/source_mirror_worker.js";
import { createDataConnectionWriteBackProposalProjectionWorker } from "../../data_connection/writeback/writeback_proposal_projection_worker.js";
import { createPlatformWriteProposalServices } from "../../actions/proposals/write_proposal_service.js";
import { createDataConnectionOntologyEditExecutor } from "../../actions/execution/data_connection_ontology_edit_executor.js";
import { createInterfaceDataConnectionActionExecutor } from "../../actions/execution/interface_data_connection_action_executor.js";
import { createDataConnectionFunctionEditPlanApplier } from "../../actions/execution/data_connection_function_edit_plan_applier.js";
import { createProjectDatasetFunctionEditPlanApplier } from "../../actions/execution/project_dataset_function_edit_plan_applier.js";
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

export function createPlatformCoreRuntimeServices(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions = DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS
): PlatformRuntimeServices {
  const persistence = platformCorePersistence(appRoot);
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
  const ontologyProvider = createRuntimeOntologyRegistryProvider(
    (scope) => options.ontologyRegistry?.(scope) ?? createPlatformCoreOntologyRegistry(options, scope),
    ontologyOverlays
  );
  const ontologyService = createPlatformCoreOntologyService(ontologyProvider);
  const projectService = options.enableFoundryCoreServices
    ? createProjectService(appRoot, runtimeStorage, persistence)
    : undefined;
  const resourceManagementService = createPlatformResourceManagementService({
    storage: runtimeStorage,
    persistence
  });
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
  const objectService = createIndexedObjectService(
    objectRecords,
    runtimeStorage,
    persistence,
    objectProviderRegistry,
    {
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
    },
    cache,
    (scope) => ontologyProvider.registry(scope)
  );
  const aiService = createPlatformCoreAiService(appRoot, runtimeStorage, persistence, options);
  const analysisService = createPlatformAnalysisService({
    ontology: ontologyService,
    objects: objectService,
    ai: aiService
  });
  const simulationStore = createMemorySimulationStore();
  const simulationTenantScope = {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
  };
  const simulationWorkerStores = createMemorySimulationWorkerStores(simulationTenantScope);
  const outputReplaySource = createMemorySimulationWorkerOutputReplaySource(
    "memory-worker-output-replay",
    simulationTenantScope
  );
  const simulationProfiles = createPlatformDefaultSimulationProfileRuntime();
  const simulationService = createPlatformSimulationService({
    adapters: {
      snapshotMaterializer: createPlatformCoreSimulationSnapshotMaterializer({
        objects: objectService
      }),
      tickRunner: simulationProfiles.tickRunner
    },
    profileRegistry: simulationProfiles.registry,
    store: simulationStore,
    storePersistence: "memory"
  });
  let simulationPendingRecoveryScheduler: PlatformRuntimeServices["simulationPendingRecoveryScheduler"] =
    createPlatformCoreSimulationPendingRecoveryScheduler({
      runtimeId: options.runtimeId,
      retryStates: createMemorySimulationWorkerPendingRecoveryRetryStateProvider([], simulationTenantScope),
      scope: simulationTenantScope,
      simulationStore,
      sources: [],
      stateStore: createMemorySimulationWorkerPendingRecoverySchedulerStateStore(),
      workerStores: simulationWorkerStores
    });
  const sqlStudioService = createSqlStudioService({
    appRoot,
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
    storage: runtimeStorage,
    persistence,
    tools: toolService,
    objects: objectService,
    ontology: ontologyService,
    vectorStore: vectorStoreService,
    projects: projectService,
    modelResources: modelResourceService,
    version: options.logicVersion,
    functions: PLATFORM_CORE_LOGIC_FUNCTIONS,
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
        tools: toolService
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
      ...(projectionScheduler ? { projection: projectionScheduler.status() } : {}),
      ...(materializationWorkerScheduler ? { materializationWorker: materializationWorkerScheduler.status() } : {}),
      ...(dataConnectionSyncScheduleScheduler ? { dataConnectionSyncSchedule: dataConnectionSyncScheduleScheduler.status() } : {}),
      ...(logicMonitorScheduler ? { logicMonitor: logicMonitorScheduler.status() } : {}),
      ...(marketplaceInstallationReconciliationScheduler
        ? { marketplaceInstallationReconciliation: marketplaceInstallationReconciliationScheduler.status() }
        : {}),
      ...(agentJobScheduler ? { agentJob: agentJobScheduler.status() } : {}),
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
    code: () => codeService,
    controlPanel: controlPanelService,
    dataConnection: dataConnectionService,
    dataConnectionMirrorDataset: persistence?.dataConnectionMirrorDataset,
    foundryConfig: () => foundryConfigService,
    modelStudio: modelStudioService,
    objects: objectService,
    projects: projectService,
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
  const functionEditPlanApplier = projectService
    ? createRoutedFunctionEditPlanApplier({
        ontology: ontologyService,
        dataConnection: dataConnectionFunctionEditPlanApplier,
        projectDataset: createProjectDatasetFunctionEditPlanApplier({
          ontology: ontologyService,
          objects: objectService,
          projects: projectService
        })
      })
    : dataConnectionFunctionEditPlanApplier;
  const governedActionExecutor = createRoutedGovernedWriteExecutor([
    createDataConnectionOntologyEditExecutor(dataConnectionService),
    createInterfaceDataConnectionActionExecutor({
      ontology: ontologyService,
      dataConnection: dataConnectionService
    }),
    createLogicFunctionActionExecutor({
      logic: logicService,
      actionTypes: () => actionService.registry().actionTypes,
      applier: functionEditPlanApplier
    })
  ]);
  const actionSideEffectDispatcher = options.actionSideEffectDispatcher
    ?? createDataConnectionActionSideEffectDispatcher({
      dataConnection: dataConnectionService,
      schedules: options.actionScheduleService,
      functions: createLogicActionSideEffectFunctionResolver(logicService),
      notifications: createPlatformInboxActionNotificationSender({
        functions: createLogicActionSideEffectFunctionResolver(logicService)
      })
    });
  writeProposalServices = createPlatformWriteProposalServices({
    actionTypes: () => actionService.registry().actionTypes,
    persistence: persistence?.writeProposals,
    kernelPersistence: persistence,
    namespace: options.runtimeId,
    executor: governedActionExecutor,
    executorBindings: options.governedWriteExecutorBindings,
    objectWriteAuthorizer: createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => actionService.registry().actionTypes,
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
    analysis: analysisService,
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
      actions: actionService,
      logic: logicService,
      tools: toolService
    }),
    actions: actionService,
    actionTestRuns: actionTestRunService,
    ...(options.actionScheduleService ? { actionSchedules: options.actionScheduleService } : {}),
    ...(options.actionBranchService ? { actionBranches: options.actionBranchService } : {}),
    ...(actionAttachmentCleanupScheduler ? { actionAttachmentCleanupScheduler } : {}),
    logic: logicService,
    logicMonitorScheduler,
    resourceManagement: resourceManagementService,
    ...writeProposalServices
  };
  attachSimulationWorkerRuntime(services, {
    coordinator: createMemorySimulationWorkerFleetSamplerCoordinator(),
    ledger: simulationStore,
    outputReplaySource,
    profileRegistry: simulationProfiles.registry,
    workerStores: simulationWorkerStores
  });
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
  memoryService = createMemoryService(appRoot, runtimeStorage, foundryPersistence, vectorStoreService, modelResourceService);
  const projectionPersistence = requirePlatformProjectionWorkerPersistence(foundryPersistence);
  const projectionTenant = platformTenantScope({
    organizationId: options.organizationId,
    spaceId: options.defaultSpaceId
  });
  const projectionWorkers = createPlatformProjectionWorkerService([
    createFoundryConfigOntologyDefinitionProjectionWorker({
      persistence: projectionPersistence,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:foundry-config-ontology-definitions`,
      leaseMs: 30000,
      limit: 100,
      ...projectionTenant
    }),
    createLongTurnMemoryIngestProjectionWorker({
      appRoot,
      storage: runtimeStorage,
      persistence: foundryPersistence,
      vectorStore: vectorStoreService,
      modelResources: modelResourceService,
      workerId: `${options.runtimeId}:long-turn-memory-ingest-jobs`,
      limit: 10
    }),
    createDataConnectionSourceMirrorProjectionWorker({
      dataConnection: dataConnectionService,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:data-connection-source-mirror-checkpoints`,
      limit: 10,
      scope: projectionTenant
    }),
    ...(dataConnectionStreamWorkers
      ? [
          createDataConnectionStreamAlertProjectionWorker({
            streamWorkers: dataConnectionStreamWorkers,
            storage: runtimeStorage,
            workerId: `${options.runtimeId}:data-connection-stream-health-alerts`,
            scope: projectionTenant
          }),
          createDataConnectionStreamArchiveProjectionWorker({
            persistence: foundryPersistence,
            kernel: dataConnectionStreamKernel!,
            storage: runtimeStorage,
            workerId: `${options.runtimeId}:data-connection-stream-cold-storage`,
            scope: projectionTenant
          })
        ]
      : []),
    createDataConnectionWriteBackProposalProjectionWorker({
      dataConnection: dataConnectionService,
      persistence: projectionPersistence,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:data-connection-writeback-proposals`,
      limit: 10,
      scope: projectionTenant
    })
  ]);
  const projectionSchedulerConfig = platformProjectionSchedulerConfig();
  projectionScheduler = createPlatformProjectionScheduler({
    workers: projectionWorkers,
    intervalMs: projectionSchedulerConfig.intervalMs,
    maxBatchesPerWorker: projectionSchedulerConfig.maxBatchesPerWorker
  });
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
    dataConnection: dataConnectionService,
    scope: platformTenantScope({
      organizationId: options.organizationId,
      spaceId: options.defaultSpaceId
    }),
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
    modelResourceService
  );
  const agentProgressPubSubConfig = platformAgentProgressPubSubConfig();
  const agentProgressBus = agentProgressPubSubConfig.enabled
    ? createRedisPlatformAgentJobProgressBus(redis)
    : undefined;
  agentService = createPlatformAgentStudioService(runtimeStorage, foundryPersistence, {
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
    sessionFileTextExtractor: (input) => createStructuredDocumentTextExtraction(input.content, {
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
    intervalMs: agentJobSchedulerConfig.intervalMs,
    leaseMs: agentJobSchedulerConfig.leaseMs,
    maxJobsPerTick: agentJobSchedulerConfig.maxJobsPerTick,
    maxConcurrency: agentJobSchedulerConfig.maxConcurrency,
    filters: agentJobTenant,
    ...(agentJobSchedulerFairnessStore ? { fairnessStore: agentJobSchedulerFairnessStore } : {}),
    context: {
      objects: objectService,
      tools: toolService,
      actions: actionService,
      logic: logicService
    }
  });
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
    ontology: () => ontologyService.registry(),
    actions: () => actionService.registry(),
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
    logicService
  );
  developerApplicationService = createDeveloperApplicationService({
    appRoot,
    storage: runtimeStorage,
    persistence: foundryPersistence,
    ontology: ontologyService,
    actions: actionService,
    logic: logicService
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
      simulation: simulationService,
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
    projections: projectionWorkers,
    projectionScheduler,
    materializationWorkerScheduler,
    dataConnectionSyncScheduleScheduler,
    notepadAiJobScheduler,
    agentJobScheduler,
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
  return services;
}

export async function createPlatformCoreRuntimeServicesAsync(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions = DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS
): Promise<PlatformRuntimeServices> {
  const services = createPlatformCoreRuntimeServices(appRoot, options);
  if (services.projects && services.persistence) {
    await convergeBuiltInProjectCatalog(
      services.persistence,
      { namespace: options.runtimeId },
      platformTenantScope({
        organizationId: options.organizationId,
        spaceId: options.defaultSpaceId
      })
    );
  }
  if (services.objects && services.persistence) {
    await reconcileActiveOntologyObjectIndex(services.persistence, {
      namespace: options.runtimeId,
      tenant: platformTenantScope({
        organizationId: options.organizationId,
        spaceId: options.defaultSpaceId
      }),
      actor: `${options.runtimeId}:object-index-reconciler`
    });
  }
  if (services.persistence && services.foundryConfig) {
    try {
      await rebuildMarketplaceCatalogProjection(
        services.persistence,
        services.foundryConfig,
        options.runtimeId,
        platformTenantScope({
          organizationId: options.organizationId,
          spaceId: options.defaultSpaceId
        })
      );
    } catch {
      // Catalog reads remain on publication history until the projection can
      // be rebuilt successfully; startup must not hide the source data.
    }
  }
  if (platformSimulationPersistenceMode() === "postgres") {
    await attachPostgresPlatformCoreSimulationRuntime(services, options);
  }
  return services;
}

function platformCorePersistence(appRoot: string) {
  return process.env[PLATFORM_PERSISTENCE_MODE_ENV]?.trim().toLowerCase() === "memory"
    ? createMemoryPlatformPersistence()
    : requireConfiguredPlatformPersistence(appRoot);
}
