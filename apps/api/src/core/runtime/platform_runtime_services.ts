import type { AgentSupervisionScheduler } from "../../platform/agent-supervision/platform_agent_supervision.js";
import type { PlatformMaterializationJobCompleteOperation } from "../persistence/platform_materialization_persistence.js";
import type {LogicDraftResourcePreparation} from "../../platform/logic/drafts/platform_logic_draft_resource_preparation.js";
import type {LogicDraftWriteConditions} from "../../platform/logic/drafts/platform_logic_draft_cas.js";
import type { LogicDraftListFilters } from "../../platform/logic/drafts/platform_logic_drafts.js";
import type {PlatformSimulationService} from "../../platform/simulation/simulation_service_contract.js";
export type {PlatformSimulationService, SimulationProjectContext} from "../../platform/simulation/simulation_service_contract.js";
import type {PlatformDocumentContentService} from "../../platform/document-content/document_content_contract.js";
export type {PlatformDocumentContentService} from "../../platform/document-content/document_content_contract.js";
import type {PlatformAnalysisService} from "../../platform/analysis/analysis_read_contract.js";
export type {PlatformAnalysisService, PlatformAnalysisWorkspaceOptions} from "../../platform/analysis/analysis_read_contract.js";
﻿import type { IncomingMessage } from "node:http";
import type {
  HealthResponse,
  PlatformRuntimeLifecycleEventsResponse,
  PlatformRuntimeDiagnosticsResponse,
  PlatformRuntimeDiagnosticAlertEventsResponse,
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyMonitorStatusResponse,
  PlatformRuntimeDependencyAlertEventsResponse,
  PlatformSearchDiagnosticsResponse,
  PlatformSearchKind,
  PlatformSearchResponse,
  PlatformSystemSummaryResponse
} from "#shared/runtime";
import type {
  AgentSessionRecord,
  AskResponse,
  RegisteredToolDescriptor,
  ToolboxDescriptor,
  ToolboxId,
  ToolCallRecord,
  ToolResultRecord,
  ToolRunResponse
} from "#shared";
import type {
  AiDesignResponse,
  AiScenario,
  AiScenarioRunRecord,
  AiScenarioRunRequest,
  AiScenarioRunResponse
} from "#shared/ai";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type { PipelineEventReplayGovernanceScheduler } from "../../pipeline/scheduling/event_replay_governance_scheduler.js";
import type { PipelineBuildScheduleScheduler } from "../../pipeline/scheduling/build_schedule_scheduler.js";
import type { DataConnectionSyncScheduleScheduler } from "../../data_connection/sync/sync_schedule_scheduler.js";
import type { PlatformMemoryService } from "../../memory/platform_memory_service_contract.js";
export type { PlatformMemoryService, PlatformLongTurnSourceMediaResponse } from "../../memory/platform_memory_service_contract.js";
export type {AssetGraphProjectionRequest, AssetGraphProjectProjection} from "../../asset_graph/platform_asset_graph_read_contract.js";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformOperationInvocation, PlatformOperationRegistry } from "../../platform/operations/platform_operation_registry.js";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse,
  ActionNotificationInboxResponse,
  WriteDryRunResponse,
  WriteExecutionOutboxDrainRequest,
  WriteExecutionOutboxDrainResponse,
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxRetryRequest,
  WriteExecutionOutboxRetryResponse,
  WriteExecutionRevertRequest,
  WriteExecutionRevertResponse,
  WriteExecutionRequest,
  WriteExecutionResponse,
  WriteExecutionOutboxRecord,
  WriteDecisionReviewRequest,
  WriteDecisionReviewResponse,
  WriteOutcomeObservationRequest,
  WriteOutcomeObservationResponse,
  WriteProposalApprovalRequest,
  WriteProposalObjectFocus,
  WriteProposalRecord,
  WriteProposalRejectRequest,
  WriteProposalWithdrawRequest,
  WriteProposalRequest,
  WriteProposalResponse,
  WriteShadowExecutionRequest,
  WriteShadowExecutionResponse
} from "#shared/actions";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type {
  AipControlEffectiveSettings,
  AipControlSettings,
  AipControlSettingsUpdateRequest,
  AipLlmConnectionTestRequest,
  AipLlmConnectionTestResponse,
  AipModelCredentialUpdateRequest,
  AipProviderConnection,
  AipRegisteredModel,
  PlatformSecretMetadata,
  PlatformSecretRef
} from "#shared/aip-control";
import type {
  PlatformApplicationProducer,
  PlatformApplicationResponse,
  PlatformApplicationsResponse
} from "#shared/applications";
import type {
  PlatformDatasetKernelActiveView,
  PlatformExecutionHistoryDatasetKernelReadDiagnostic,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformControlPanelService } from "../../control_panel/platform_control_panel_contract.js";
export type {
  PlatformControlPanelApprovalConsumptionPlan,
  PlatformControlPanelIdentityAccessProvider,
  PlatformControlPanelReadContext,
  PlatformControlPanelRetentionApprovalRequest,
  PlatformControlPanelService
} from "../../control_panel/platform_control_panel_contract.js";
import type { PlatformPersistenceWriteOperation } from "../persistence/platform_persistence_service.js";
import type {
  FoundryConfigActionPublicationLookup,
  FoundryConfigOverlayApprovalListOptions
} from "../../platform/foundry-config/persistence/foundry_config_persistence.js";
import type {
  LogicDraftRecord,
  LogicDraftDeleteResponse,
  LogicDraftResponse,
  LogicDraftUpsertRequest,
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentSaveRequest,
  LogicFunctionId,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionAlertNotificationRecord,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionAlertSubscriptionUpsertRequest,
  LogicFunctionMonitorUpsertRequest,
  LogicFunctionVersionRecord,
  LogicPublicationSurface,
  LogicEvalRunRecord,
  LogicEvalRunComparisonRequest,
  LogicEvalRunComparisonResponse,
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteRunResponse,
  LogicFunctionPreviewRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicFunctionRuntimeConfiguration,
  LogicFunctionRollbackRequest,
  LogicRegistryResponse
} from "#shared/logic";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigDraftStatus,
  FoundryConfigDraftValidationResponse,
  FoundryConfigObjectTypeDeletePreflightResponse,
  FoundryConfigObjectTypesDeleteRequest,
  FoundryConfigObjectTypesDeletePreflightResponse,
  FoundryConfigOntologyResourcesDeleteRequest,
  FoundryConfigOntologyResourcesDeletePreflightResponse,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportRequest,
  FoundryConfigOntologyOverlayImportResult,
  FoundryConfigOntologyProjectionRebuildResult,
  FoundryConfigTransitionRequest,
  FoundryConfigWorkspaceOptions,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest,
  PlatformObjectSecurityReferenceValidationResponse
} from "#shared/identity";
import type {
  MarketplaceCatalogResponse,
  MarketplaceCatalogOptions,
  MarketplaceAutoUpgradePolicyDraftResponse,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceProductDeprecationDraftResponse,
  MarketplaceProductDeprecationRequest,
  MarketplaceRemoteStoreGovernanceResponse,
  MarketplaceRemoteStorePolicyDraftResponse,
  MarketplaceRemoteStorePolicyRequest,
  MarketplaceUninstallDraftRequest,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallPreviewResponse,
  MarketplaceInstallation,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationBatchRequest,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationDraftsResponse,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceFoundryProductInstallationsResponse,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplaceFoundryProductReportRunResult,
  MarketplaceConnectedHub,
  MarketplaceConnectedHubsResponse,
  MarketplaceConnectedHubUpsertRequest,
  MarketplaceConnectedHubPublishRunResult,
  MarketplaceInstallationsResponse,
  MarketplaceLinkedInstallationCandidatesResponse,
  MarketplaceInstallRequest,
  MarketplaceProjectUnlockRequest,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockResponse,
  MarketplacePlaceholderInputsRequest,
  MarketplacePlaceholderInputsResponse,
  MarketplaceProduct,
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDraftResponse,
  MarketplaceProductDraftGroup,
  MarketplaceProductDraftGroupDraftResponse,
  MarketplaceProductDraftGroupPreviewResponse,
  MarketplaceProductDraftGroupPublishRequest,
  MarketplaceProductDraftGroupPublishResponse,
  MarketplaceProductDraftGroupRequest,
  MarketplaceProductDraftGroupsResponse,
  MarketplaceProductExportResponse,
  MarketplaceProductImportDraftResponse,
  MarketplaceProductImportPreviewResponse,
  MarketplaceProductImportRequest,
  MarketplaceStoreContentExportRequest,
  MarketplaceStoreContentImportDraftResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreContentImportRequest,
  MarketplaceReleaseReadinessResponse,
  MarketplaceProductTransferReadinessResponse,
  MarketplaceProductVersionRecallDraftResponse,
  MarketplaceProductVersionRecallRequest,
  MarketplaceStoreAuthoringRequest,
  MarketplaceStoreDraftResponse,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreSettingsDraftResponse,
  MarketplaceStore
} from "#shared/marketplace";
import type { MarketplaceAutoUpgradeRunResult } from "../../marketplace/products/marketplace_auto_upgrade_policy.js";
import type {
  CodeBranch,
  CodeBranchComparison,
  CodeBranchMergeResult,
  CodeBuildCreateRequest,
  CodeBuildExecuteRequest,
  CodeBuildExecutionResponse,
  CodeBuildRecord,
  CodeBuildResponse,
  CodeChangeSummary,
  CodeCheck,
  CodeChecksRunRequest,
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeFile,
  CodeFileSaveRequest,
  CodeFileSaveResult,
  CodeLineage,
  CodeNpmDependenciesResponse,
  CodeNpmDependencyInstallRequest,
  CodeNpmDependencyInstallResponse,
  CodePreview,
  CodePreviewRequest,
  CodeProjectContext,
  CodeProposalCreateRequest,
  CodeProposalCommentRequest,
  CodeProposalMergeRequest,
  CodeProposalMergeResponse,
  CodeProposalRecord,
  CodeProposalResponse,
  CodeProposalReviewRequest,
  CodeRepository,
  CodeRepositorySettings,
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest,
  CodeRunChecksResponse,
  CodeTypescriptV2MigrationPreview,
  CodeTreeResponse,
  FoundryCodeWorkspaceResponse
} from "#shared/code";
import type {
  PlatformIdentityStatusResponse,
  PlatformPrincipal,
  PlatformPrincipalResolutionInput,
  PlatformPrincipalResponse,
  PlatformPrincipalSource
} from "#shared/identity";
import type {
  ModelStudioDirectDeploymentResponse,
  ModelStudioDirectDeploymentStartRequest,
  ModelStudioFunctionPublishRequest,
  ModelStudioFunctionPublishResponse,
  ModelStudioTrainingJobCreateRequest,
  ModelStudioTrainingJobCreateResponse,
  ModelStudioModelVersionPromoteRequest,
  ModelStudioModelVersionPromoteResponse,
  ModelStudioRuntimeDescriptor,
  ModelStudioWorkspaceResponse
} from "#shared";
import type {
  PlatformModelResourceRegistryResponse
} from "#shared/model-resources";
import type {
  PlatformVectorStoreDeleteRequest,
  PlatformVectorStoreDeleteResponse,
  PlatformVectorStoreSearchRequest,
  PlatformVectorStoreSearchResponse,
  PlatformVectorStoreStatusResponse,
  PlatformVectorStoreUpsertRequest,
  PlatformVectorStoreUpsertResponse
} from "#shared/vector-store";
import type {
  SqlStudioAiSuggestionRequest,
  SqlStudioAiSuggestionResponse,
  SqlStudioExecuteRequest,
  SqlStudioExecuteResponse,
  SqlStudioWorksheetDraftStageRequest,
  SqlStudioWorksheetDraftStageResponse,
  SqlStudioOntologyFunctionPublishRequest,
  SqlStudioOntologyFunctionPublishResponse,
  SqlStudioWorksheetSaveRequest,
  SqlStudioWorksheetSaveResponse,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleMutationResponse,
  PipelineBuildSchedulesResponse,
  PipelineEventReplaySourceApprovalRequest,
  PipelineEventReplaySourceApprovalResponse,
  PipelineEventReplaySourceGovernanceResponse,
  PipelineEventReplaySourceOnboardRequest,
  PipelineEventReplaySourceOnboardResponse,
  PipelineGraphRequest,
  PipelineGraphResponse,
  PipelineMappingBlueprintMaterializeRequest,
  PipelinePreviewRequest,
  PipelinePreviewResponse,
  PipelineVersionControlMutationRequest,
  PipelineVersionControlMutationResponse,
  PipelineVersionControlResponse,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceSaveRequest
} from "#shared/pipeline";
import type {
  PlatformAssetGraphLineageRequest,
  PlatformAssetGraphLineageResponse,
  PlatformAssetGraphQueryRequest,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSchemaResponse,
  PlatformAssetGraphValidationResult,
  PlatformAssetGraphVisibilityRequest,
  PlatformAssetImpactRequest,
  PlatformAssetImpactResponse
} from "#shared/asset-graph";
import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipHistoryResponse,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipsResponse,
  WorkflowLineageResponse,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageSecurityAnalysisResponse,
  WorkflowLineageSecurityPrincipal,
  WorkflowLineageSettingsResponse,
  WorkflowLineageSettingsSaveRequest
} from "#shared/workflow-lineage";
import type { PlatformActorLike } from "../../platform/identity/access/platform_principal.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectHistoryReadOptions,
  PlatformObjectHistoryResponse,
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetIndexRebuildPreflightReadOptions,
  PlatformObjectSetIndexRebuildPreflightResponse,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyRegistryResponse,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetPrincipal,
  PlatformObjectSetQueryResponse,
  PlatformObjectSetSaveRequest,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetDeleteResponse,
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  OntologyOverlayRefreshResult,
  OntologyRegistryResponse,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStateConflictResolutionRequest,
  OntologySchemaMigrationPlanRequest,
  OntologyWorkingStateResourceReviewBatchRequest,
  OntologyWorkingStateResourceReviewRequest,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import type { RepositoryProvider } from "../../code/repositories/repository_provider.js";
import type { CodeBuildFunctionRuntimeOptions } from "../../code/runtime/code_build_container_runtime.js";
import type { PlatformCacheService } from "../cache/platform_cache.js";
import type { PlatformRateLimitService } from "../limits/platform_rate_limit.js";
import type { PlatformPersistenceService } from "../persistence/platform_persistence_service.js";
import type { GovernedExternalTaskService } from "../../platform/governed-tasks/governed_external_task_service.js";
import type { PlatformMaterializationWorkerScheduler } from "../persistence/platform_materialization_worker_scheduler.js";
import type { PlatformNotepadAiJobScheduler } from "../../notepad_ai/jobs/platform_notepad_ai_job_scheduler.js";
import type { PlatformProjectionScheduler } from "../persistence/platform_projection_scheduler.js";
import type { PlatformProjectionWorkerService } from "../persistence/platform_projection_workers.js";
import type { PlatformAgentJobScheduler } from "../../platform/agents/jobs/platform_agent_job_scheduler.js";
import type { PlatformAgentSessionCleanupScheduler } from "../../platform/agents/sessions/platform_agent_session_cleanup_scheduler.js";
import type { PlatformLogicMonitorScheduler } from "../../platform/logic/monitoring/platform_logic_monitor_scheduler.js";
import type { SimulationWorkerPendingRecoverySchedulerRuntimeService } from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_recovery_scheduler_runtime_service.js";
import type { PlatformRedisService } from "../redis/platform_redis.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import type { PlatformActionRegistryValidationResult } from "../../actions/validation/platform_action_registry_validation.js";
import type { ActionTypeValidationServiceResult } from "../../actions/validation/action_validation_service.js";
import type { PlatformActionTestRunService } from "../../actions/test-run/action_test_run_service.js";
import type { SavedObjectSetTargetPolicy } from "./runtime_env.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type {
  PlatformLogicFunctionExecutionOptions,
  PlatformLogicHistoryAccessFilters,
  PlatformLogicOntologyExecutionOptions,
  PlatformLogicPreviewExecutionOptions,
  PlatformLogicRunHistoryFilters
} from "./services/platform_runtime_logic_service_options.js";
import type {
  WorkshopDocumentSearchRequest,
  WorkshopDocumentSearchResponse
} from "#shared/workshop";
import type {
  WorkshopDraftPublishRequest,
  WorkshopDraftRecord,
  WorkshopDraftSaveRequest,
  WorkshopPublishedAppRollbackRequest,
  WorkshopPublishedAppRecord,
  WorkshopSharePolicyUpdateRequest
} from "../../workshop/workshop.js";
import type {
  PlatformDataConnectionObjectRecordExtension,
  PlatformDataConnectionObjectRecordExtensionContext,
  PlatformObjectIndexCompactionOptions,
  PlatformObjectIndexCompactionResult,
  PlatformObjectIndexProjectRebuildOptions,
  PlatformObjectIndexRebuildOptions,
  PlatformObjectIndexRebuildResult,
  PlatformObjectOntologyValidationField,
  PlatformObjectOntologyValidationIssue,
  PlatformObjectOntologyValidationResult,
  PlatformObjectProviderRegistryExtension,
  PlatformObjectProviderRegistryScope,
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipExpression,
  PlatformObjectSavedSetMembershipQueryRequest,
  PlatformObjectSavedSetMembershipRetention,
  PlatformObjectSavedSetMembershipScope,
  PlatformObjectSavedSetMembershipTraversal,
  PlatformObjectService,
  PlatformSavedObjectSetReadOptions,
} from "./services/platform_runtime_object_services.js";
import type { SimulationWorkerCallbackRuntimeHandler } from "../../platform/simulation/workers/process/simulation_worker_callback_runtime_handler.js";
import type { SimulationWorkerClaimRuntimeHandler } from "../../platform/simulation/workers/process/simulation_worker_claim_runtime_handler.js";
import type { SimulationWorkerTelemetryService } from "../../platform/simulation/workers/services/simulation_worker_telemetry_service.js";
import type { SimulationWorkerFleetSamplerCoordinationService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_sampler_coordination_service.js";
import type { SimulationWorkerFleetScalingService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_scaling_service.js";
import type { SimulationWorkerJobEnqueueRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_job_enqueue_runtime_handler.js";
import type { SimulationWorkerJobQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_job_query_runtime_handler.js";
import type { SimulationWorkerOutputReplayQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_output_replay_query_runtime_handler.js";
import type { SimulationWorkerResultQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_result_query_runtime_handler.js";
export interface PlatformAipControlService {
  readSettings(tenant: PlatformTenantScope): Promise<AipControlSettings>;
  writeSettings(request: AipControlSettingsUpdateRequest, tenant: PlatformTenantScope): Promise<AipControlSettings>;
  writeModelCredential(
    modelId: string,
    request: AipModelCredentialUpdateRequest,
    actor?: { userId?: string; username?: string; displayName?: string } & PlatformTenantScope
  ): Promise<{ settings: AipControlSettings; model: AipRegisteredModel; credentialRef: PlatformSecretRef }>;
  writeProviderCredential(
    providerConnectionId: string,
    request: AipModelCredentialUpdateRequest,
    actor?: ({ userId?: string; username?: string; displayName?: string } & PlatformTenantScope),
    options?: { allowProviderConfiguration?: boolean }
  ): Promise<{ settings: AipControlSettings; providerConnection: AipProviderConnection; credentialRef: PlatformSecretRef }>;
  deleteModelCredential(
    credentialRef: string,
    actor?: { userId?: string; username?: string; displayName?: string } & PlatformTenantScope
  ): Promise<{ settings: AipControlSettings; credentialRef: PlatformSecretMetadata }>;
  listModelCredentials(
    actor?: ({ userId?: string; username?: string; displayName?: string } & PlatformTenantScope),
    options?: { includeAll?: boolean; includePlatform?: boolean }
  ): Promise<PlatformSecretMetadata[]>;
  effectiveSettings(settings: AipControlSettings): AipControlEffectiveSettings;
  testLlmConnection(
    request: AipLlmConnectionTestRequest,
    actor?: { userId?: string; username?: string; displayName?: string } & PlatformTenantScope,
    modelAccess?: import("../../aip_control/aip_model_access.js").AipModelAccessContext
  ): Promise<AipLlmConnectionTestResponse>;
}
export interface PlatformSystemService {
  health(): HealthResponse | Promise<HealthResponse>;
  runtimeLifecycleEvents?(limit: number): Promise<PlatformRuntimeLifecycleEventsResponse>;
  runtimeDiagnostics?(limit: number): PlatformRuntimeDiagnosticsResponse | Promise<PlatformRuntimeDiagnosticsResponse>;
  runtimeDiagnosticAlerts?(limit: number): Promise<PlatformRuntimeDiagnosticAlertEventsResponse>;
  runtimeDependencyHealth?(): Promise<PlatformRuntimeDependencyHealthResponse>;
  runtimeDependencyMonitorStatus?(): PlatformRuntimeDependencyMonitorStatusResponse;
  runtimeDependencyAlerts?(limit: number): Promise<PlatformRuntimeDependencyAlertEventsResponse>;
  summary(): PlatformSystemSummaryResponse | Promise<PlatformSystemSummaryResponse>;
  search(
    query: string,
    limit: number,
    kind?: PlatformSearchKind,
    scope?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): PlatformSearchResponse | Promise<PlatformSearchResponse>;
  searchDiagnostics(
    query: string,
    limit: number,
    kind?: PlatformSearchKind,
    scope?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): PlatformSearchDiagnosticsResponse | Promise<PlatformSearchDiagnosticsResponse>;
  listSessions(limit: number): Promise<AgentSessionRecord[]>;
}

export interface PlatformOntologyService {
  registryForCodeDependencies?(selection:import("../../ontology/registry/ontology_code_dependencies.js").OntologyCodeDependencySelection,access:PlatformObjectSetAccessRequest):Promise<OntologyRegistryResponse>;
  /** Server-only authoring snapshot; semantic errors retained for candidate repair. */
  registryForAuthoring?(scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse;
  readRegistryForAuthoring?(scope?: PlatformObjectProviderRegistryScope): Promise<OntologyRegistryResponse>;
  registry(scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse;
  readRegistry?(scope?: PlatformObjectProviderRegistryScope, options?: { fresh?: boolean }): Promise<OntologyRegistryResponse>;
  withRegistry?<T>(scope: PlatformObjectProviderRegistryScope | undefined, operation: () => Promise<T>): Promise<T>;
  refresh?(): Promise<OntologyOverlayRefreshResult>;
}

export interface PlatformIdentityService {
  status(): PlatformIdentityStatusResponse;
  resolvePrincipal(input: PlatformPrincipalResolutionInput): PlatformPrincipalResponse;
  resolveRequestPrincipal(request: IncomingMessage, url: URL, actor?: PlatformActorLike): PlatformPrincipalResponse;
}

export type {
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

export type {
  PlatformIdentityCredentialSource,
  PlatformIdentityProviderMode,
  PlatformIdentitySessionDescriptor,
  PlatformIdentitySessionTokenFormat,
  PlatformIdentityStatusResponse,
  PlatformPrincipal,
  PlatformPrincipalResolutionInput,
  PlatformPrincipalResponse,
  PlatformPrincipalSource
} from "#shared/identity";

export type {
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectProviderLineage,
  PlatformObjectProviderLinkMetadata,
  PlatformObjectProviderMetadata,
  PlatformObjectProviderMode,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectProperties,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessMode,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetLineage,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPolicyRegistryResponse,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetPolicyStatus,
  PlatformObjectSetPrincipal,
  PlatformObjectSetQueryResponse,
  PlatformObjectSetSaveRequest,
  PlatformObjectSourceReference,
  PlatformObjectTraversalDirection,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetDeleteResponse,
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
export type PlatformDataConnectionService = DataConnectionService;
export type {
  PlatformDataConnectionObjectRecordExtension,
  PlatformDataConnectionObjectRecordExtensionContext,
  PlatformObjectIndexCompactionOptions,
  PlatformObjectIndexCompactionResult,
  PlatformObjectIndexProjectRebuildOptions,
  PlatformObjectIndexRebuildOptions,
  PlatformObjectIndexRebuildResult,
  PlatformObjectOntologyValidationField,
  PlatformObjectOntologyValidationIssue,
  PlatformObjectOntologyValidationResult,
  PlatformObjectProviderRegistryExtension,
  PlatformObjectProviderRegistryScope,
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipExpression,
  PlatformObjectSavedSetMembershipQueryRequest,
  PlatformObjectSavedSetMembershipRetention,
  PlatformObjectSavedSetMembershipScope,
  PlatformObjectSavedSetMembershipTraversal,
  PlatformObjectService,
  PlatformSavedObjectSetReadOptions,
} from "./services/platform_runtime_object_services.js";

export interface PlatformModelStudioService {
  workspace(filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<ModelStudioWorkspaceResponse>;
  /** Stored records only: does not poll a worker, publish outputs or write resources. */
  snapshot?(filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<Pick<ModelStudioWorkspaceResponse, "models" | "trainingJobs">>;
  runtime(): Promise<ModelStudioRuntimeDescriptor>;
  createTrainingJob(
    request: ModelStudioTrainingJobCreateRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<ModelStudioTrainingJobCreateResponse>;
  promoteModelVersion(
    modelId: string,
    versionId: string,
    request: ModelStudioModelVersionPromoteRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<ModelStudioModelVersionPromoteResponse>;
  startDirectDeployment?(
    modelId: string,
    versionId: string,
    request: ModelStudioDirectDeploymentStartRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<ModelStudioDirectDeploymentResponse>;
  publishDeploymentFunction?(
    modelId: string,
    deploymentId: string,
    request: ModelStudioFunctionPublishRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<ModelStudioFunctionPublishResponse>;
  publishedFunctions?(
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<LogicFunctionDefinition[]>;
  runPublishedFunction?(
    request: LogicFunctionRunRequest,
    definition: LogicFunctionDefinition,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<LogicFunctionRunRecord>;
}

export interface PlatformModelResourceRegistryService {
  registry(tenant?: PlatformTenantScope): Promise<PlatformModelResourceRegistryResponse>;
  objectRecords(tenant?: PlatformTenantScope): Promise<PlatformObjectRecord[]>;
}

export interface PlatformVectorStoreService {
  status(): Promise<PlatformVectorStoreStatusResponse>;
  upsert(request: PlatformVectorStoreUpsertRequest): Promise<PlatformVectorStoreUpsertResponse>;
  search(request: PlatformVectorStoreSearchRequest): Promise<PlatformVectorStoreSearchResponse>;
  delete?(request: PlatformVectorStoreDeleteRequest): Promise<PlatformVectorStoreDeleteResponse>;
}

export type PlatformSqlStudioAccessOptions =
  PlatformProjectContextFilters
  & PlatformProjectAccessOptions
  & PlatformTenantScope
  & { principal?: import("#shared/objects").PlatformObjectSetPrincipal; modelAccess?: import("../../aip_control/aip_model_access.js").AipModelAccessContext };

export interface PlatformSqlStudioService {
  readSnapshot?(filters?: PlatformSqlStudioAccessOptions, request?: import("../../platform/sql-studio/read/platform_sql_studio_read_contract.js").SqlStudioReadRequest): Promise<import("../../platform/sql-studio/read/platform_sql_studio_read_contract.js").SqlStudioReadSnapshot>;
  queryReadOnly?(request: import("../../platform/sql-studio/read/platform_sql_studio_read_contract.js").SqlStudioReadQueryRequest, filters?: PlatformSqlStudioAccessOptions): Promise<import("../../platform/sql-studio/read/platform_sql_studio_read_contract.js").SqlStudioReadQueryResponse>;
  workspace(filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioWorkspaceResponse>;
  execute(request: SqlStudioExecuteRequest, filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioExecuteResponse>;
  saveWorksheet(request: SqlStudioWorksheetSaveRequest, filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioWorksheetSaveResponse>;
  stageWorksheetDraft(request: SqlStudioWorksheetDraftStageRequest, filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioWorksheetDraftStageResponse>;
  publishOntologyFunction(request: SqlStudioOntologyFunctionPublishRequest, filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioOntologyFunctionPublishResponse>;
  aiSuggestion(request: SqlStudioAiSuggestionRequest, filters?: PlatformSqlStudioAccessOptions): Promise<SqlStudioAiSuggestionResponse>;
}

export interface PlatformPipelineService {
  graph(request: PipelineGraphRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<PipelineGraphResponse>;
  preview(request: PipelinePreviewRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<PipelinePreviewResponse>;
  workspace(filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<PipelineWorkspaceResponse>;
  saveWorkspace(
    request: PipelineWorkspaceSaveRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineWorkspaceResponse>;
  schedules(
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineBuildSchedulesResponse>;
  mutateSchedule(
    request: PipelineBuildScheduleMutationRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineBuildScheduleMutationResponse>;
  versionControl(
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineVersionControlResponse>;
  mutateVersionControl(
    request: PipelineVersionControlMutationRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineVersionControlMutationResponse>;
  requestEventReplaySourceApproval?(
    request: PipelineEventReplaySourceApprovalRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineEventReplaySourceApprovalResponse>;
  eventReplaySourceGovernance?(
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineEventReplaySourceGovernanceResponse>;
  onboardEventReplaySource(
    request: PipelineEventReplaySourceOnboardRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineEventReplaySourceOnboardResponse>;
  materializeMappingBlueprint(
    request: PipelineMappingBlueprintMaterializeRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<PipelineWorkspaceResponse>;
  deployWorkspace(request: PipelineWorkspaceDeployRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    ontologyAuthorization?: PlatformPipelineOntologyAuthorization,
    internalExecution?: PlatformPipelineInternalExecution): Promise<PipelineWorkspaceDeployResponse>;
}
/** Trusted server-side identity; deliberately absent from the HTTP contract. */
export interface PlatformPipelineInternalExecution {
  executionId: string;
  /** Trusted domain snapshot fence, absent from public request JSON. */
  expectedWorkspaceSha256?: string;
  beforeMaterialize?: () => Promise<void>;
  /** The native worker polls frequently enough to maintain a waiting reservation. */
  waitInResourceQueue?: boolean;
}
export interface PlatformOntologyAuthorization {
  principalId: string;
  source: "verified_session" | "api_key";
  capabilities: {
    edit: boolean;
    review: boolean;
    publish: boolean;
  };
}
export type PlatformPipelineOntologyAuthorization = PlatformOntologyAuthorization;

export interface PlatformAssetGraphServiceRequest {
  locale?: string;
  limit?: number;
  persist?: boolean;
  projectScope?: PlatformProjectContextFilters & PlatformTenantScope;
  visibility?: PlatformAssetGraphVisibilityRequest;
}

export interface PlatformAssetGraphValidationServiceRequest extends PlatformAssetGraphServiceRequest {
  scope?: PlatformAssetGraphQueryRequest["scope"];
}

export type PlatformAssetGraphScopedQueryRequest = PlatformAssetGraphQueryRequest & Pick<PlatformAssetGraphServiceRequest, "projectScope">;
export type PlatformAssetGraphScopedLineageRequest = PlatformAssetGraphLineageRequest & Pick<PlatformAssetGraphServiceRequest, "projectScope">;
export type PlatformAssetGraphScopedImpactRequest = PlatformAssetImpactRequest & Pick<PlatformAssetGraphServiceRequest, "projectScope">;

export type PlatformAssetGraphSnapshotResponse = {
  ok: true;
  kind: "platform_asset_graph_snapshot";
  generatedAt: string;
  snapshotId: string;
  persistedAt: string;
  runtimeId: string;
  nodes: number;
  edges: number;
  graph: PlatformAssetGraphResponse;
};

export type PlatformAssetGraphSnapshotResult =
  | { ok: true; status: 200; body: PlatformAssetGraphSnapshotResponse }
  | { ok: false; status: 404; body: { error: string } };

export interface PlatformAssetGraphService {
  readProjection?(request: import("../../asset_graph/platform_asset_graph_read_contract.js").AssetGraphProjectionRequest): Promise<import("../../asset_graph/platform_asset_graph_read_contract.js").AssetGraphProjectProjection>;
  hasPersistedAssetGraph(): boolean;
  schema(): PlatformAssetGraphSchemaResponse;
  materialize(request: PlatformAssetGraphServiceRequest): Promise<PlatformAssetGraphResponse>;
  latestSnapshot(request: Pick<PlatformAssetGraphServiceRequest, "projectScope" | "visibility">): Promise<PlatformAssetGraphSnapshotResult>;
  validate(request: PlatformAssetGraphValidationServiceRequest): Promise<PlatformAssetGraphValidationResult>;
  query(request: PlatformAssetGraphScopedQueryRequest, locale?: string): Promise<PlatformAssetGraphQueryResponse>;
  lineage(request: PlatformAssetGraphScopedLineageRequest, locale?: string): Promise<PlatformAssetGraphLineageResponse>;
  impact(request: PlatformAssetGraphScopedImpactRequest, locale?: string): Promise<PlatformAssetImpactResponse>;
}

export interface PlatformWorkflowLineageUser {
  userId: string;
  username: string;
  displayName?: string;
  roles?: string[];
  permissions: string[];
}

export interface PlatformWorkflowLineageMutationContext {
  locale: string;
  scope?: PlatformProjectContextFilters & PlatformTenantScope;
  actor?: string;
  user?: PlatformWorkflowLineageUser;
}

export interface PlatformWorkflowLineageProjectionRebuildResult {
  ok: true;
  kind: "workflow_lineage_projection_rebuild";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
  relationshipCount: number;
  removedEdgeCount: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformWorkflowLineageProjectionCompactResult {
  ok: true;
  kind: "workflow_lineage_projection_compaction";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  relationshipRowsDeleted: number;
  removedEdgeRowsDeleted: number;
  updatedAtThrough: string;
}

export interface PlatformWorkflowLineageProjectionRebuildOptions {
  actor?: string;
  prepareCompletion?: (result: Omit<PlatformWorkflowLineageProjectionRebuildResult, "publishReceipt" | "activeView">) =>
    PlatformMaterializationJobCompleteOperation;
}

export interface PlatformWorkflowLineageProjectionCompactOptions {
  actor?: string;
  limit?: number;
  prepareCompletion?: (result: PlatformWorkflowLineageProjectionCompactResult) => PlatformMaterializationJobCompleteOperation;
}

export type PlatformWorkflowLineageReadScope = PlatformProjectContextFilters & PlatformTenantScope & {
  actor?: string;
  canViewActionType?: (actionTypeId: string) => boolean;
};

export interface PlatformWorkflowLineageService {
  lineage(locale: string, scope?: PlatformWorkflowLineageReadScope, artifactResourceId?: string): Promise<WorkflowLineageResponse>;
  runHistory?(
    query?: WorkflowLineageRunHistoryQuery,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRunHistoryResponse>;
  settings?(
    locale: string,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageSettingsResponse>;
  securityAnalysis?(
    locale: string,
    principal: WorkflowLineageSecurityPrincipal,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageSecurityAnalysisResponse>;
  relationshipHistory(
    relationshipId: string,
    limit?: number,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRelationshipHistoryResponse>;
  relationships(
    query?: WorkflowLineageRelationshipQuery,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRelationshipsResponse>;
  saveSettings(
    request: WorkflowLineageSettingsSaveRequest,
    user?: PlatformWorkflowLineageUser,
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    locale?: string
  ): Promise<WorkflowLineageSettingsResponse>;
  upsertRelationship(
    request: WorkflowLineageRelationshipMutation,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse>;
  deleteRelationship(
    relationshipId: string,
    request: WorkflowLineageRelationshipDeleteRequest,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse>;
  rebuildProjection?(
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: PlatformWorkflowLineageProjectionRebuildOptions
  ): Promise<PlatformWorkflowLineageProjectionRebuildResult>;
  compactProjection?(
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: PlatformWorkflowLineageProjectionCompactOptions
  ): Promise<PlatformWorkflowLineageProjectionCompactResult>;
}

export interface PlatformAiService {
  design(filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<AiDesignResponse>;
  scenarios(filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<Pick<AiDesignResponse, "ok" | "generatedAt" | "designVersion" | "scenarios">>;
  scenario(
    scenarioId: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<{
    ok: true;
    generatedAt: string;
    designVersion: string;
    scenario: AiScenario;
  } | null>;
  listRuns(limit: number, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<AiScenarioRunRecord[]>;
  getRun(runId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<AiScenarioRunRecord>;
  runScenario(
    request: AiScenarioRunRequest & PlatformProjectContextFilters & PlatformTenantScope & { requestedBy?: string }
  ): Promise<AiScenarioRunResponse>;
}

export interface PlatformAssistantService {
  answer(
    question: string,
    options: {
      useLlm: boolean;
      limit: number;
      scope?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;
    }
  ): Promise<AskResponse>;
}

export interface PlatformToolRun {
  result: unknown;
  call: ToolCallRecord;
  tool: RegisteredToolDescriptor;
}

export interface PlatformToolboxTools {
  toolbox?: ToolboxDescriptor;
  tools: RegisteredToolDescriptor[];
}

export interface PlatformToolService {
  /** Server-owned registration and lifecycle; never accepted from a transport payload. */
  operations?: PlatformOperationRegistry;
  /** Server initialization attaches the existing identity service after it is ready. Never exposed through the tool/iframe API. */
  attachIdentityResolver?(resolver:()=>Pick<import("../../platform/identity/platform_auth.js").PlatformAuthService,"resolveObjectSecurityPrincipal">|undefined):void;
  listToolboxes(): ToolboxDescriptor[];
  listByToolbox(toolboxId: ToolboxId): PlatformToolboxTools | null;
  describe(toolName: string): RegisteredToolDescriptor | null;
  resultSourceAuthority?(toolName: string): import("./platform_runtime_tool_provider.js").PlatformToolSourceAuthority | undefined;
  getResult(resultId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<ToolResultRecord | null>;
  getResultArtifact?(resultId: string, artifactIndex: number, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<{
    content: Buffer;
    mediaType: string;
    sha256: string;
    sizeBytes: number;
  } | null>;
  run(toolName: string, input: unknown): Promise<PlatformToolRun | null>;
  runAndStore(toolName: string, input: unknown, options?: {
    scope?: PlatformProjectContextFilters & PlatformTenantScope;
    signal?: AbortSignal;
    operation?: Omit<PlatformOperationInvocation, "signal">;
    /** Verified SDK calls may reopen their result using the result reference. */
    preserveResultReference?: boolean;
  }): Promise<ToolRunResponse>;
}

export interface PlatformMcpSurfaceOptions extends PlatformProjectContextFilters, PlatformTenantScope {
  scope?: "all" | "global" | "project";
  includeRuntimeTools?: boolean;
  /** Trusted default-list projection. On-demand discovery and calls use current full authority. */
  coreToolsOnly?: true;
  objectAccess?: PlatformObjectSetAccessRequest;
}

export interface PlatformMcpService {
  toolSurface(options?: PlatformMcpSurfaceOptions): Promise<McpToolSurfaceResponse>;
  /** Trusted call-time projection; transports still apply current per-tool and final delivery authorization. */
  toolSurfaceForCall?(name: string, options?: PlatformMcpSurfaceOptions): Promise<McpToolSurfaceResponse>;
}

export interface PlatformActionService {
  registry(access?: PlatformObjectSetAccessRequest): ActionTypeRegistryResponse;
  validateRegistry(): PlatformActionRegistryValidationResult;
  validateRegistry(registryOverride: ActionTypeRegistryResponse): PlatformActionRegistryValidationResult;
  get(actionTypeId: ActionTypeId): ActionTypeDefinition;
  listValidations(limit: number): Promise<ActionTypeValidationAuditRecord[]>;
  getValidation(validationId: string): Promise<ActionTypeValidationAuditRecord>;
  validate(actionTypeId: ActionTypeId, request: ActionTypeValidationRequest): Promise<ActionTypeValidationResponse>;
  registryForScope(
    scope?: PlatformActionRegistryScope,
    access?: PlatformObjectSetAccessRequest
  ): ActionTypeRegistryResponse;
  validateRegistryForScope(
    scope?: PlatformActionRegistryScope,
    access?: PlatformObjectSetAccessRequest
  ): PlatformActionRegistryValidationResult;
  getForScope(
    actionTypeId: ActionTypeId,
    scope?: PlatformActionRegistryScope,
    access?: PlatformObjectSetAccessRequest
  ): ActionTypeDefinition | null;
  validateRequest(
    actionTypeId: ActionTypeId,
    request: ActionTypeValidationRequest,
    context: PlatformActionValidationContext
  ): Promise<ActionTypeValidationServiceResult>;
}

export type PlatformActionRegistryScope = PlatformProjectContextFilters & {
  scope?: "all" | "global" | "project";
};

export interface PlatformActionValidationContext {
  objects?: PlatformObjectService;
  principal?: PlatformObjectSetPrincipal;
  targetPolicy: SavedObjectSetTargetPolicy;
  scope?: PlatformActionRegistryScope;
}

export interface PlatformLogicService {
  prepareNativePurePublication?(definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest,expected?:import("../../platform/logic/access/platform_logic_native_pure_authority.js").NativeLogicPurePlan,purpose?:"compute"|"read"):Promise<import("../../platform/logic/access/platform_logic_native_pure_authority.js").NativeLogicPurePlan>;
  computeNativePureFunction?(plan:import("../../platform/logic/access/platform_logic_native_pure_authority.js").NativeLogicPurePlan,input:Record<string,unknown>,access:PlatformObjectSetAccessRequest,signal?:AbortSignal):Promise<{ok:true;run:LogicFunctionRunRecord;expiresAt?:string}>;
  authorizeNativePureRunOutput?(runId:string,plan:import("../../platform/logic/access/platform_logic_native_pure_authority.js").NativeLogicPurePlan,access:PlatformObjectSetAccessRequest,signal?:AbortSignal):Promise<LogicFunctionRunRecord>;
  authorizeFunctionSource?(definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest):Promise<void>;
  /** Native current-source authorization; caller must supply the original private access capability. */
  authorizeRunOutput?(runId:string,definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest):Promise<LogicFunctionRunRecord>;
  registry(filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<LogicRegistryResponse>;
  listFunctions?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionDefinition[]>;
  getFunction(
    functionId: LogicFunctionId,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionDefinition | null>;
  listFunctionVersions?(
    functionId: LogicFunctionId,
    filters?: PlatformProjectContextFilters & PlatformTenantScope & { version?: string }
  ): Promise<LogicFunctionVersionRecord[]>;
  resolveCodeDependencyFunctionVersion?(reference:{rid:string;version:string},access:PlatformObjectSetAccessRequest):Promise<LogicFunctionVersionRecord>;
  functionMonitoring?(
    functionId: LogicFunctionId,
    from: string,
    to: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionMonitoringSummary>;
  listFunctionMonitors?(
    functionId: LogicFunctionId,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<{
    monitors: LogicFunctionMonitorRecord[];
    alerts: LogicFunctionMonitoringAlertRecord[];
    events?: LogicFunctionMonitoringAlertEvent[];
    subscriptions?: LogicFunctionAlertSubscriptionRecord[];
    notifications?: LogicFunctionAlertNotificationRecord[];
  }>;
  upsertFunctionMonitor?(
    request: LogicFunctionMonitorUpsertRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionMonitorRecord>;
  upsertFunctionAlertSubscription?(
    request: LogicFunctionAlertSubscriptionUpsertRequest,
    userId: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionAlertSubscriptionRecord>;
  reconcileFunctionMonitors?(
    functionId: LogicFunctionId,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionMonitoringAlertRecord[]>;
  reconcileDueFunctionMonitors?(
    limit: number,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    now?: Date
  ): Promise<{ due: number; evaluated: number; alertStates: number }>;
  updateFunctionPublicationSurfaces(
    functionId: LogicFunctionId,
    surfaces: LogicPublicationSurface[],
    options?: { actor?: string; filters?: PlatformProjectContextFilters & PlatformTenantScope }
  ): Promise<LogicFunctionDefinition>;
  updateFunctionRuntimeConfiguration(
    functionId: LogicFunctionId,
    configuration: LogicFunctionRuntimeConfiguration,
    options?: {
      actor?: string;
      version?: string;
      filters?: PlatformProjectContextFilters & PlatformTenantScope;
    }
  ): Promise<LogicFunctionDefinition>;
  rollbackFunctionVersion?(
    functionId: LogicFunctionId,
    request: LogicFunctionRollbackRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicDraftResponse>;
  getFunctionDeployment?(
    functionId: LogicFunctionId,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionDeploymentRecord | null>;
  saveFunctionDeployment?(
    functionId: LogicFunctionId,
    request: LogicFunctionDeploymentSaveRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionDeploymentRecord>;
  stopFunctionDeployment?(
    functionId: LogicFunctionId,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicFunctionDeploymentRecord>;
  listDrafts(limit: number, filters?: LogicDraftListFilters): Promise<LogicDraftRecord[]>;
  getDraft(draftId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<LogicDraftRecord | null>;
  upsertDraft(request: LogicDraftUpsertRequest & LogicDraftWriteConditions & PlatformProjectAccessOptions & PlatformTenantScope): Promise<LogicDraftResponse>;
  upsertPreparedProjectDraft?(request: LogicDraftUpsertRequest & LogicDraftWriteConditions & PlatformProjectAccessOptions & PlatformTenantScope, preparation: LogicDraftResourcePreparation): Promise<LogicDraftResponse>;
  deleteDraft(draftId: string, actor?: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<LogicDraftDeleteResponse>;
  listRuns(limit: number, filters?: PlatformLogicRunHistoryFilters): Promise<LogicFunctionRunRecord[]>;
  runHistoryActiveView?(filters?: PlatformLogicRunHistoryFilters): Promise<PlatformDatasetKernelActiveView | undefined>;
  runHistoryKernelRead?(filters?: PlatformLogicRunHistoryFilters): Promise<{
    activeView?: PlatformDatasetKernelActiveView;
    kernelRead: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
  } | undefined>;
  getRun(runId: string, filters?: PlatformLogicHistoryAccessFilters): Promise<LogicFunctionRunRecord | null>;
  listEvalRuns(limit: number, filters?: PlatformLogicHistoryAccessFilters): Promise<LogicEvalRunRecord[]>;
  getEvalRun(evalRunId: string, filters?: PlatformLogicHistoryAccessFilters): Promise<LogicEvalRunRecord | null>;
  compareEvalRuns(request: LogicEvalRunComparisonRequest, filters?: PlatformLogicHistoryAccessFilters): Promise<LogicEvalRunComparisonResponse>;
  previewFunction(
    request: LogicFunctionPreviewRequest,
    options?: PlatformLogicPreviewExecutionOptions
  ): Promise<LogicFunctionPreviewResponse>;
  runFunction(
    request: LogicFunctionRunRequest,
    options?: PlatformLogicFunctionExecutionOptions
  ): Promise<LogicFunctionRunResponse>;
  runEvalSuite(
    request: LogicEvalSuiteRunRequest,
    options?: PlatformLogicOntologyExecutionOptions
  ): Promise<LogicEvalSuiteRunResponse>;
}

export interface PlatformFoundryConfigService {
  forTenant(tenant: PlatformTenantScope): PlatformFoundryConfigService;
  /** Boot-time binding for the authoritative tenant-scoped identity reference validator. */
  attachObjectSecurityReferenceValidator?(
    validator: (
      request: PlatformObjectSecurityReferenceValidationRequest,
      tenant: PlatformTenantScope
    ) => Promise<PlatformObjectSecurityReferenceValidationResponse>
  ): void;
  objectSecurityReferenceUsage?(
    request: PlatformObjectSecurityReferenceValidationRequest
  ): Promise<PlatformObjectSecurityReferenceUsageResponse>;
  workspace(options?: FoundryConfigWorkspaceOptions & PlatformTenantScope): Promise<FoundryConfigWorkspaceResponse>;
  listDrafts(options: { limit: number; cursor?: string; status?: FoundryConfigDraftStatus; kind?: FoundryConfigDraftKind; projectId?: string; branchId?: string; resourceId?: string; resourceType?: string } & PlatformTenantScope): Promise<FoundryConfigDraftRecord[]>;
  listPublishedDrafts?(options: { limit: number; cursor?: string; publishedAtTo?: string; kind?: FoundryConfigDraftKind; payloadKeys?: string[]; projectId?: string; branchId?: string; resourceId?: string; resourceType?: string } & PlatformTenantScope): Promise<FoundryConfigDraftRecord[]>;
  listActionTypePublications?(lookup: FoundryConfigActionPublicationLookup): Promise<FoundryConfigDraftRecord[]>;
  listPendingOntologyDrafts(scope: { projectId: string; branchId?: string } & PlatformTenantScope): Promise<FoundryConfigDraftRecord[]>;
  createDraft(
    body: FoundryConfigDraftCreateRequest,
    options?: { deterministicDraftId?: string }
  ): Promise<FoundryConfigDraftResponse>;
  createDrafts?(body: readonly FoundryConfigDraftCreateRequest[]): Promise<{
    drafts: FoundryConfigDraftRecord[];
  }>;
  createObjectTypeDraft(
    body: FoundryConfigDraftCreateRequest,
    options?: { deterministicDraftId?: string }
  ): Promise<FoundryConfigDraftResponse>;
  reviseObjectTypeDraft?(
    draftId: string,
    body: FoundryConfigDraftCreateRequest & FoundryConfigTransitionRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<FoundryConfigDraftResponse>;
  previewObjectTypeDeleteDraft(objectTypeId: string, body: FoundryConfigDraftCreateRequest): Promise<FoundryConfigObjectTypeDeletePreflightResponse>;
  createObjectTypeDeleteDraft(objectTypeId: string, body: FoundryConfigDraftCreateRequest): Promise<FoundryConfigDraftResponse>;
  previewObjectTypesDeleteDraft(body: FoundryConfigObjectTypesDeleteRequest): Promise<FoundryConfigObjectTypesDeletePreflightResponse>;
  createObjectTypesDeleteDraft(body: FoundryConfigObjectTypesDeleteRequest): Promise<FoundryConfigDraftResponse>;
  previewOntologyResourcesDeleteDraft(body: FoundryConfigOntologyResourcesDeleteRequest): Promise<FoundryConfigOntologyResourcesDeletePreflightResponse>;
  createOntologyResourcesDeleteDraft(body: FoundryConfigOntologyResourcesDeleteRequest): Promise<FoundryConfigDraftResponse>;
  getDraft(draftId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<FoundryConfigDraftRecord>;
  listOntologyWorkingStates(options: { limit?: number; projectId?: string; branchId?: string; resourceId?: string; resourceType?: string } & PlatformTenantScope): Promise<OntologyWorkingStatesResponse>;
  getOntologyWorkingState(workingStateId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<OntologyWorkingStateResponse>;
  getOntologyWorkingStateHistory(workingStateId: string, options?: { limit?: number } & PlatformTenantScope, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<OntologyWorkingStateHistoryResponse>;
  rebaseOntologyWorkingState(workingStateId: string, body: FoundryConfigTransitionRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<OntologyWorkingStateResponse>;
  resolveOntologyWorkingStateConflicts(workingStateId: string, body: OntologyWorkingStateConflictResolutionRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<OntologyWorkingStateResponse>;
  saveOntologySchemaMigrationPlan(workingStateId: string, body: OntologySchemaMigrationPlanRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<OntologyWorkingStateResponse>;
  reviewOntologyWorkingStateResource(workingStateId: string, body: OntologyWorkingStateResourceReviewRequest | OntologyWorkingStateResourceReviewBatchRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<OntologyWorkingStateResponse>;
  validateDraft(draftId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<FoundryConfigDraftValidationResponse>;
  requestReview(draftId: string, body: FoundryConfigTransitionRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<FoundryConfigDraftResponse>;
  publishDraft(draftId: string, body: FoundryConfigTransitionRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<FoundryConfigDraftResponse>;
  rejectDraft(draftId: string, body: FoundryConfigTransitionRequest, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<FoundryConfigDraftResponse>;
  exportOntologyOverlays(): Promise<FoundryConfigOntologyOverlayBundle>;
  rebuildOntologyProjections(): Promise<FoundryConfigOntologyProjectionRebuildResult>;
  previewOntologyOverlayImport(body: FoundryConfigOntologyOverlayImportRequest): Promise<FoundryConfigOntologyOverlayImportPreview>;
  approveOntologyOverlayImport(body: FoundryConfigOntologyOverlayImportRequest): Promise<FoundryConfigOntologyOverlayApprovalResponse>;
  listOntologyOverlayApprovals(options: FoundryConfigOverlayApprovalListOptions): Promise<FoundryConfigOntologyOverlayApprovalRecord[]>;
  importOntologyOverlays(body: FoundryConfigOntologyOverlayImportRequest): Promise<FoundryConfigOntologyOverlayImportResult>;
}

export interface PlatformMarketplaceInstallationBatchAccess {
  /** Server-verified authority for every target; never accepted from the request body. */
  byProjectId: Readonly<Record<string, PlatformProjectAccessOptions>>;
}

export interface PlatformMarketplaceService {
  forTenant(tenant: PlatformTenantScope): PlatformMarketplaceService;
  catalog(
    filters?: PlatformProjectContextFilters & PlatformTenantScope & { viewerGroupIds?: string[] },
    options?: MarketplaceCatalogOptions
  ): Promise<MarketplaceCatalogResponse>;
  stores(filters?: PlatformProjectContextFilters & PlatformTenantScope & { viewerGroupIds?: string[] }): Promise<MarketplaceStore[]>;
  products(storeId?: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & { viewerGroupIds?: string[] }): Promise<MarketplaceProduct[]>;
  product(productId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & { viewerGroupIds?: string[] }): Promise<MarketplaceProduct>;
  createStoreDraft?(
    body: MarketplaceStoreAuthoringRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceStoreDraftResponse>;
  createStoreSettingsDraft?(
    storeId: string,
    body: MarketplaceStoreSettingsRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceStoreSettingsDraftResponse>;
  authoringOptions(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductAuthoringOptionsResponse>;
  previewProduct(
    body: MarketplaceProductAuthoringRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductAuthoringPreviewResponse>;
  createProductDraft(
    body: MarketplaceProductAuthoringRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductDraftResponse>;
  previewProductDraftGroup?(
    body: MarketplaceProductDraftGroupRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductDraftGroupPreviewResponse>;
  createProductDraftGroup?(
    body: MarketplaceProductDraftGroupRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductDraftGroupDraftResponse>;
  productDraftGroups?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductDraftGroupsResponse>;
  productDraftGroup?(
    groupId: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductDraftGroup>;
  publishProductDraftGroup?(
    groupId: string,
    body: MarketplaceProductDraftGroupPublishRequest & { actor?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProductDraftGroupPublishResponse>;
  exportProduct?(
    productId: string,
    version: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<MarketplaceProductExportResponse>;
  exportStoreContent?(
    storeId: string,
    body: MarketplaceStoreContentExportRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<MarketplaceProductExportResponse>;
  downloadProductExport?(
    token: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<{ body: string; fileName: string; expiresAt: string }>;
  previewProductImport?(
    storeId: string,
    body: MarketplaceProductImportRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductImportPreviewResponse>;
  createProductImportDraft?(
    storeId: string,
    body: MarketplaceProductImportRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductImportDraftResponse>;
  previewStoreContentImport?(
    storeId: string,
    body: MarketplaceStoreContentImportRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceStoreContentImportPreviewResponse>;
  createStoreContentImportDrafts?(
    storeId: string,
    body: MarketplaceStoreContentImportRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceStoreContentImportDraftResponse>;
  productTransferReadiness?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductTransferReadinessResponse>;
  releaseReadiness?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceReleaseReadinessResponse>;
  createVersionRecallDraft?(
    productId: string,
    version: string,
    body: MarketplaceProductVersionRecallRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductVersionRecallDraftResponse>;
  createAutoUpgradePolicyDraft?(
    productId: string,
    body: MarketplaceAutoUpgradePolicyRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceAutoUpgradePolicyDraftResponse>;
  createProductDeprecationDraft?(
    productId: string,
    body: MarketplaceProductDeprecationRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceProductDeprecationDraftResponse>;
  createRemoteStorePolicyDraft?(
    storeId: string,
    body: MarketplaceRemoteStorePolicyRequest & { createdBy?: string },
    filters?: PlatformTenantScope
  ): Promise<MarketplaceRemoteStorePolicyDraftResponse>;
  remoteStoreGovernance?(
    filters?: PlatformTenantScope
  ): Promise<MarketplaceRemoteStoreGovernanceResponse>;
  createUninstallDraft?(
    installationId: string,
    body: MarketplaceUninstallDraftRequest & { createdBy?: string },
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    ontologyAuthorization?: PlatformOntologyAuthorization,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceUninstallDraftResponse>;
  previewUninstall?(
    installationId: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceUninstallPreviewResponse>;
  retryInstallation?(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions, ontologyAuthorization?: PlatformOntologyAuthorization
  ): Promise<MarketplaceInstallationResponse>;
  unlockInstallationProject?(
    installationId: string,
    body: MarketplaceProjectUnlockRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProjectUnlockResponse>;
  lockInstallationProject?(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceProjectLockResponse>;
  generatePlaceholderInputs?(
    body: MarketplacePlaceholderInputsRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplacePlaceholderInputsResponse>;
  reconcileInstallation?(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions, ontologyAuthorization?: PlatformOntologyAuthorization
  ): Promise<MarketplaceInstallationResponse>;
  reconcileInstallationIfChanged?(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse | undefined>;
  runAutoUpgrades?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number,
    actor?: string,
    now?: Date
  ): Promise<MarketplaceAutoUpgradeRunResult>;
  installations(filters?: PlatformProjectContextFilters & PlatformTenantScope): Promise<MarketplaceInstallation[]>;
  installationsPage?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: MarketplaceInstallationPageOptions
  ): Promise<MarketplaceInstallationsResponse>;
  linkedInstallationCandidates?(
    downstreamProductId: string,
    downstreamVersion: string | undefined,
    projectIds: string[],
    filters?: PlatformTenantScope
  ): Promise<MarketplaceLinkedInstallationCandidatesResponse>;
  foundryProductInstallations?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: MarketplaceInstallationPageOptions
  ): Promise<MarketplaceFoundryProductInstallationsResponse>;
  reportFoundryProductStatuses?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number,
    now?: Date
  ): Promise<MarketplaceFoundryProductReportRunResult>;
  connectedHubs?(
    filters?: PlatformTenantScope
  ): Promise<MarketplaceConnectedHubsResponse>;
  upsertConnectedHub?(
    body: MarketplaceConnectedHubUpsertRequest,
    actor: string,
    filters?: PlatformTenantScope
  ): Promise<MarketplaceConnectedHub>;
  verifyConnectedHub?(
    hubId: string,
    actor: string,
    filters?: PlatformTenantScope
  ): Promise<MarketplaceConnectedHub>;
  publishConnectedHubReleases?(
    filters?: PlatformTenantScope,
    limit?: number,
    now?: Date
  ): Promise<MarketplaceConnectedHubPublishRunResult>;
  installationDrafts?(
    projectId: string,
    filters?: PlatformTenantScope,
    limit?: number
  ): Promise<MarketplaceInstallationDraftsResponse>;
  saveInstallationDraft?(
    body: MarketplaceInstallationDraftSaveRequest,
    actor: string,
    filters?: PlatformTenantScope
  ): Promise<MarketplaceInstallationDraft>;
  archiveInstallationDraft?(
    draftId: string,
    projectId: string,
    actor: string,
    filters?: PlatformTenantScope
  ): Promise<MarketplaceInstallationDraft>;
  preflightInstall(
    body: MarketplaceInstallRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationPreflightResponse>;
  preflightBatch?(
    body: MarketplaceInstallationBatchRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions | PlatformMarketplaceInstallationBatchAccess
  ): Promise<MarketplaceInstallationBatchPreflightResponse>;
  installBatch?(
    body: MarketplaceInstallationBatchRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions | PlatformMarketplaceInstallationBatchAccess
  ): Promise<MarketplaceInstallationBatchResponse>;
  resumeInstallationBatches?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<MarketplaceInstallationBatchResponse[]>;
  resumeInstallations?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<MarketplaceInstallationResponse[]>;
  reconcileUninstall?(
    uninstallId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceInstallationResponse>;
  retryUninstall?(
    uninstallId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse>;
  forceDeleteUninstall?(
    uninstallId: string,
    actor: string,
    reason: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse>;
  resumeUninstalls?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<MarketplaceInstallationResponse[]>;
  install(
    body: MarketplaceInstallRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions, ontologyAuthorization?: PlatformOntologyAuthorization
  ): Promise<MarketplaceInstallationResponse>;
  installManagedFoundryProduct?(
    body: MarketplaceFoundryProductManagedInstallRequest,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse>;
  /** Server-only installation path for a validated, generated product package. */
  installProductPackage?(
    product: MarketplaceProduct,
    body: Omit<MarketplaceInstallRequest, "productId" | "version">,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse>;
}

export interface PlatformApplicationRegistryService {
  list(options?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions & { limit?: number; producer?: PlatformApplicationProducer | string | null }): Promise<PlatformApplicationsResponse>;
  get(applicationId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<PlatformApplicationResponse>;
  getAt(applicationId: string, at: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<PlatformApplicationResponse>;
}

export interface PlatformCodeBuildService {
  readProposal?(repoId:string,proposalId:string,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeProposalRecord>;
  readProposals?(repoId:string,limit?:number,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeProposalRecord[]>;
  readProposalsForRepositories?(repoIds:readonly string[],limit?:number,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeProposalRecord[]>;
  readChecks?(repoId:string,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeCheck[]>;
  readBuild?(buildId:string,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeBuildRecord>;
  readBuilds?(repoId:string|undefined,limit:number,authority?:import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions):Promise<CodeBuildRecord[]>;
  authorizeBuildSourceSelection?(repoId: string, actor: string, snapshot: import("../../code/core/foundry_code.js").CodeBuildSourceSnapshot,
    authority: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<void>;
  listBuilds(repoId?: string, limit?: number): Promise<CodeBuildRecord[]>;
  getBuild(buildId: string): Promise<CodeBuildRecord>;
  createBuild(repoId: string, actor?: string, authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<CodeBuildResponse>;
  createValidationBuild(
    repoId: string,
    actor: string,
    sourceSnapshot: import("../../code/core/foundry_code.js").CodeBuildSourceSnapshot,
    authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions
  ): Promise<CodeBuildResponse>;
  resourceImports(repoId: string): Promise<CodeResourceImportsResponse>;
  updateResourceImports(
    repoId: string,
    request: CodeResourceImportsUpdateRequest,
    actor: string
  ): Promise<CodeResourceImportsResponse>;
  npmDependencies(repoId: string): Promise<CodeNpmDependenciesResponse>;
  installNpmDependency(
    repoId: string,
    request: CodeNpmDependencyInstallRequest,
    actor: string
  ): Promise<CodeNpmDependencyInstallResponse>;
  listChecks(repoId: string): Promise<CodeCheck[]>;
  runChecks(
    repoId: string,
    actor?: string,
    selection?: Partial<Pick<CodeChecksRunRequest, "testPath" | "testName">>,
    authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions
  ): Promise<CodeRunChecksResponse>;
  startDebugSession(repoId: string, actor: string, request: CodeDebugStartRequest, authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<CodeDebugSession>;
  getDebugSession(sessionId: string, actor: string): CodeDebugSession;
  commandDebugSession(sessionId: string, actor: string, command: CodeDebugCommand): Promise<CodeDebugSession>;
  evaluateDebugSession(
    sessionId: string,
    actor: string,
    expression: string,
    frameId?: string
  ): Promise<CodeDebugEvaluateResponse>;
  previewTypescriptV2Migration(repoId: string): Promise<CodeTypescriptV2MigrationPreview>;
  getLineage(repoId: string): Promise<CodeLineage>;
  preview(repoId: string, actor: string, request?: CodePreviewRequest, authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<CodePreview>;
  createProposal(
    repoId: string,
    request: CodeProposalCreateRequest,
    branchComparison?: CodeBranchComparison,
    validationBuild?: CodeBuildRecord,
    authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions
  ): Promise<CodeProposalResponse>;
  listProposals(repoId: string, limit?: number): Promise<CodeProposalRecord[]>;
  listProposalsForRepositories(repoIds: readonly string[], limit?: number): Promise<CodeProposalRecord[]>;
  getProposal(repoId: string, proposalId: string): Promise<CodeProposalRecord>;
  commentOnProposal(repoId: string, proposalId: string, request: CodeProposalCommentRequest): Promise<CodeProposalResponse>;
  reviewProposal(repoId: string, proposalId: string, request: CodeProposalReviewRequest): Promise<CodeProposalResponse>;
  assertProposalMergeAllowed(proposal: CodeProposalRecord, settings: CodeRepositorySettings, mode?: CodeProposalMergeRequest["mode"]): void;
  completeProposalMerge(
    repoId: string,
    proposalId: string,
    request: CodeProposalMergeRequest,
    merge: CodeBranchMergeResult
  ): Promise<CodeProposalMergeResponse>;
  executeBuild(
    buildId: string,
    request: CodeBuildExecuteRequest,
    actor?: string,
    options?: {
      modelAccess?: import("../../aip_control/aip_control.js").AipModelAccessContext;
      expectedArtifactSha256?: string;
      functionRuntime?: CodeBuildFunctionRuntimeOptions;
      signal?: AbortSignal;
    }
  ): Promise<CodeBuildExecutionResponse>;
  executeFunctionRuntimeBroker?(
    buildId: string,
    artifactSha256: string,
    request:
      | { kind: "webhook"; webhookId: string; input: Record<string, unknown> }
      | {
          kind: "sourceHttp";
          sourceId: string;
          request: {
            url: string;
            method?: string;
            headers?: Record<string, string>;
            body?: unknown;
          };
        }
      | {
          kind: "model";
          modelId: string;
          operation: "chat.completions.create" | "embeddings.create";
          request: Record<string, unknown>;
        },
    actor?: string,
    signal?: AbortSignal,
    modelAccess?: import("../../aip_control/aip_control.js").AipModelAccessContext,
    executionBudgetIdentity?: import("../../platform/model-resources/platform_model_execution_budget.js").ModelExecutionIdentity,
    modelSource?: {
      publication: import("../../platform/identity/credentials/platform_function_runtime_token.js").PlatformFunctionRuntimeModelPublication;
      authorize(): Promise<void>;
    }
  ): Promise<unknown>;
}

export interface PlatformFoundryCodeService {
  workspace(): Promise<FoundryCodeWorkspaceResponse>;
  listRepositories(projectContext?: CodeProjectContext): Promise<CodeRepository[]>;
  getRepository(repoId: string, projectContext?: CodeProjectContext): Promise<CodeRepository>;
  listBranches(repoId: string, projectContext?: CodeProjectContext): Promise<CodeBranch[]>;
  listChecks(repoId: string): Promise<CodeCheck[]>;
  runChecks(repoId: string, request: CodeChecksRunRequest, authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<CodeRunChecksResponse>;
  getChanges(repoId: string, projectContext?: CodeProjectContext): Promise<CodeChangeSummary>;
  getTree(repoId: string, path?: string, recursive?: boolean): Promise<CodeTreeResponse>;
  readFile(repoId: string, path: string): Promise<CodeFile>;
  listFiles(repoId: string): Promise<CodeFile[]>;
  saveFile(repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult>;
  listBuilds(options: { repoId?: string; limit: number }): Promise<CodeBuildRecord[]>;
  createBuild(repoId: string, request: CodeBuildCreateRequest, authority?: import("../../code/build/code_build_dependency_contract.js").CodeBuildAuthorityOptions): Promise<CodeBuildResponse>;
  getBuild(buildId: string): Promise<CodeBuildRecord>;
  getLineage(repoId: string): Promise<CodeLineage>;
  preview(repoId: string, actor: string, request?: CodePreviewRequest): Promise<CodePreview>;
  createProposal(repoId: string, request: CodeProposalCreateRequest): Promise<CodeProposalResponse>;
}

export interface PlatformCodeService {
  forTenant(tenant: PlatformTenantScope): PlatformCodeService;
  repositories: RepositoryProvider;
  builds: PlatformCodeBuildService;
  foundry: PlatformFoundryCodeService;
}

export interface PlatformWorkshopService {
  listDrafts(filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WorkshopDraftRecord[]>;
  getDraft(draftId: string, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WorkshopDraftRecord | null>;
  saveDraft(draftId: string, request: WorkshopDraftSaveRequest & PlatformTenantScope): Promise<WorkshopDraftRecord>;
  deleteDraft?(
    draftId: string,
    request: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope & { deletedBy?: string }
  ): Promise<import("#shared/workshop").WorkshopDraftDeleteResponse>;
  listPublishedApps(filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WorkshopPublishedAppRecord[]>;
  getPublishedApp(draftId: string, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WorkshopPublishedAppRecord | null>;
  publishDraft(
    draftId: string,
    request: WorkshopDraftPublishRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    internal?: { additionalOperations?: PlatformPersistenceWriteOperation[]; preparedPublication?: import("../../workshop/workshop_publication_sealing.js").PreparedWorkshopPublication }
  ): Promise<WorkshopPublishedAppRecord>;
  updateSharePolicy?(
    draftId: string,
    request: WorkshopSharePolicyUpdateRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WorkshopPublishedAppRecord>;
  rollbackPublishedApp?(
    draftId: string,
    request: WorkshopPublishedAppRollbackRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WorkshopPublishedAppRecord>;
  searchDocuments?(
    request: WorkshopDocumentSearchRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope & {objectAccess?: PlatformObjectSetAccessRequest; modelAccess?: import("../../aip_control/aip_model_access.js").AipModelAccessContext}
  ): Promise<WorkshopDocumentSearchResponse>;
}

export interface PlatformWriteProposalCursor {
  createdAt: string;
  proposalId: string;
}

export interface PlatformIntakePageFilters {
  organizationId: string;
  spaceId: string;
  projectId: string;
  actionTypeIds: string[];
  stage: "pending" | "completed";
  before?: PlatformWriteProposalCursor;
}

export interface PlatformWriteProposalService {
  /** Internal scheduler-only empty-queue hint; never an execution grant. */
  hasPendingIntakeCandidates?(scope: { organizationId: string; spaceId: string; projectId: string }): Promise<boolean>;
  /** The cursor counts storage rows, including rows suppressed by the runtime authority. */
  listIntakePage?(limit: number, filters: PlatformIntakePageFilters): Promise<{
    records: WriteProposalRecord[];
    nextBefore?: PlatformWriteProposalCursor;
  }>;
  /** Internal only: resolve an enabled policy from the server-owned policy store. */
  approveByPolicy?(
    proposalId: string,
    policyId: string,
    filters: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteProposalResponse>;
  list(
    limit: number,
    filters?: PlatformProjectContextFilters
      & PlatformProjectAccessOptions
      & PlatformTenantScope
      & {
        actionTypeIds?: string[];
        objectFocus?: WriteProposalObjectFocus;
        parameterEquals?: Record<string, string>;
        before?: PlatformWriteProposalCursor;
      }
  ): Promise<WriteProposalRecord[]>;
  create(
    request: WriteProposalRequest & PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    actionType?: ActionTypeDefinition,
    nativeAccess?: PlatformObjectSetAccessRequest,
    evidenceOrigin?: import("../../actions/authority/action_evidence_origin.js").ActionEvidenceOriginReference
  ): Promise<WriteProposalResponse>;
  get(proposalId: string, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WriteProposalRecord>;
  approve(
    proposalId: string,
    request: WriteProposalApprovalRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteProposalResponse>;
  reject(
    proposalId: string,
    request: WriteProposalRejectRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteProposalResponse>;
  withdraw(
    proposalId: string,
    request: WriteProposalWithdrawRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteProposalResponse>;
  shadowExecute?(
    proposalId: string,
    request: WriteShadowExecutionRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteShadowExecutionResponse>;
  observeOutcome?(
    proposalId: string,
    request: WriteOutcomeObservationRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteOutcomeObservationResponse>;
  reviewDecision?(
    proposalId: string,
    request: WriteDecisionReviewRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteDecisionReviewResponse>;
}

export interface PlatformWriteDryRunService {
  dryRun(proposalId: string, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WriteDryRunResponse>;
}

export interface PlatformWriteExecutionService {
  execute(
    proposalId: string,
    request: WriteExecutionRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    options?: PlatformWriteExecutionOptions
  ): Promise<WriteExecutionResponse>;
  listOutbox?(
    limit: number,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteExecutionOutboxRecord[]>;
  listNotifications?(
    limit: number,
    principal: PlatformObjectSetPrincipal,
    cursor?: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<ActionNotificationInboxResponse>;
  listOutboxAlerts?(limit: number, filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope): Promise<WriteExecutionOutboxAlertRecord[]>;
  getOutbox?(
    outboxId: string,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteExecutionOutboxRecord | null>;
  drainOutbox?(
    request: WriteExecutionOutboxDrainRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    options?: PlatformWriteExecutionOptions
  ): Promise<WriteExecutionOutboxDrainResponse>;
  retryOutbox?(
    outboxId: string,
    request: WriteExecutionOutboxRetryRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
  ): Promise<WriteExecutionOutboxRetryResponse>;
  revertOutbox?(
    outboxId: string,
    request: WriteExecutionRevertRequest,
    filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
    options?: { signal?: AbortSignal }
  ): Promise<WriteExecutionRevertResponse>;
}

export interface PlatformWriteExecutionOptions {
  /** Server-only dispatch fence; never supplied through business JSON. */
  authorizeMutation?: () => Promise<void>;
  signal?: AbortSignal;
  /** Exact server-loaded saved Action definition used only for governed Test Run. */
  actionTypeOverride?: ActionTypeDefinition;
  /** Server-resolved identity snapshot for one claimed outbox execution. */
  currentPrincipal?: PlatformObjectSetPrincipal;
  resolvePrincipal?: (
    principalId: string,
    scope: PlatformTenantScope & PlatformProjectContextFilters
  ) => Promise<PlatformObjectSetPrincipal | null>;
}

export interface PlatformRuntimeServices {
  system: PlatformSystemService;
  controlPanel?: PlatformControlPanelService;
  aipControl?: PlatformAipControlService;
  identity?: PlatformIdentityService;
  persistence?: PlatformPersistenceService;
  governedTasks?: GovernedExternalTaskService;
  projections?: PlatformProjectionWorkerService;
  projectionScheduler?: PlatformProjectionScheduler;
  materializationWorkerScheduler?: PlatformMaterializationWorkerScheduler;
  dataConnectionSyncScheduleScheduler?: DataConnectionSyncScheduleScheduler;
  dataConnectionStreamKernel?: import("../../data_connection/streaming/stream_kernel.js").DataConnectionStreamKernel;
  dataConnectionStreamWorkers?: import("../../data_connection/streaming/stream_worker_registry.js").DataConnectionStreamWorkerRegistry;
  logicMonitorScheduler?: PlatformLogicMonitorScheduler;
  actionAttachmentCleanupScheduler?: import("../../actions/attachments/action_attachment_cleanup_scheduler.js").ActionAttachmentCleanupScheduler;
  marketplaceInstallationReconciliationScheduler?: import("../../marketplace/installation/marketplace_installation_reconciliation_scheduler.js").MarketplaceInstallationReconciliationScheduler;
  notepadAiJobScheduler?: PlatformNotepadAiJobScheduler;
  nativeApplicationJobScheduler?: import("./lifecycle/native_application_job_scheduler.js").NativeApplicationJobScheduler;
  freeApplicationRead?:import("../../platform/applications/read-consumer/free_application_read_consumer.js").PlatformFreeApplicationReadConsumer;
  freeApplicationLogic?:import("../../platform/applications/logic-consumer/free_application_logic_consumer.js").PlatformFreeApplicationLogicConsumer;
  freeApplicationConnectorRead?:import("../../platform/applications/connector-read-consumer/free_application_connector_read_consumer.js").PlatformFreeApplicationConnectorReadConsumer;
  agentSupervisionScheduler?: AgentSupervisionScheduler;
  agentJobScheduler?: PlatformAgentJobScheduler;
  agentSessionCleanupScheduler?: PlatformAgentSessionCleanupScheduler;
  simulationPendingRecoveryScheduler?: SimulationWorkerPendingRecoverySchedulerRuntimeService;
  redis?: PlatformRedisService;
  cache?: PlatformCacheService;
  rateLimits?: PlatformRateLimitService;
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  analysis?: PlatformAnalysisService;
  simulation?: PlatformSimulationService;
  simulationWorkerCallbacks?: SimulationWorkerCallbackRuntimeHandler;
  simulationWorkerClaims?: SimulationWorkerClaimRuntimeHandler;
  simulationWorkerTelemetry?: SimulationWorkerTelemetryService;
  simulationWorkerFleetSamplerCoordination?: SimulationWorkerFleetSamplerCoordinationService;
  simulationWorkerFleetScaling?: SimulationWorkerFleetScalingService;
  simulationWorkerJobEnqueues?: SimulationWorkerJobEnqueueRuntimeHandler;
  simulationWorkerJobQueries?: SimulationWorkerJobQueryRuntimeHandler;
  simulationWorkerOutputReplayQueries?: SimulationWorkerOutputReplayQueryRuntimeHandler;
  simulationWorkerResultQueries?: SimulationWorkerResultQueryRuntimeHandler;
  modelStudio?: PlatformModelStudioService;
  modelResources?: PlatformModelResourceRegistryService;
  functionModelAuthority?: import("../../platform/model-resources/platform_function_model_authority.js").FunctionModelAuthorityService;
  vectorStore?: PlatformVectorStoreService;
  sqlStudio?: PlatformSqlStudioService;
  pipeline?: PlatformPipelineService;
  mcpOAuth?: import("../../platform/mcp/oauth/platform_mcp_oauth_contract.js").McpOAuthService;
  mcpTasks?: import("../../platform/mcp/tasks/platform_mcp_tasks_service.js").PlatformMcpTasksService;
  mcpOutbound?: import("../../platform/mcp/outbound/mcp_outbound_broker.js").McpOutboundBroker;
  pipelineBuilds?: import("../../pipeline/builds/pipeline_build_service.js").PipelineBuildService;
  pipelineBuildWorkerScheduler?: import("../../pipeline/builds/pipeline_build_worker_scheduler.js").PipelineBuildWorkerScheduler;
  pipelineBuildScheduleScheduler?: PipelineBuildScheduleScheduler;
  pipelineEventReplayGovernanceScheduler?: PipelineEventReplayGovernanceScheduler;
  assetGraph?: PlatformAssetGraphService;
  workflowLineage?: PlatformWorkflowLineageService;
  workflowCatalog?: import("../../workflow_orchestration/workflow_catalog_service.js").WorkflowCatalogService;
  workflowExecution?: import("../../workflow_orchestration/workflow_execution_runtime.js").WorkflowExecutionRuntime;
  dataConnection?: PlatformDataConnectionService;
  ai?: PlatformAiService;
  tools?: PlatformToolService;
  mcp?: PlatformMcpService;
  actions?: PlatformActionService;
  actionTestRuns?: PlatformActionTestRunService;
  actionReminders?: import("../../actions/notifications/action_reminder_service.js").ActionReminderService;
  agentJobReviews?: import("../../platform/agents/jobs/platform_agent_job_review.js").PlatformAgentJobReviewService;
  actionPrincipals?: import("../../actions/validation/action_principal_assignment_service.js").ActionPrincipalAssignmentService;
  actionSchedules?: import("../../actions/execution/action_side_effect_dispatcher.js").PlatformActionScheduleService;
  actionBranches?: import("../../actions/branching/action_branch_service.js").PlatformActionBranchService;
  foundryConfig?: PlatformFoundryConfigService;
  applications?: PlatformApplicationRegistryService;
  developerApplications?: DeveloperApplicationService;
  marketplace?: PlatformMarketplaceService;
  projects?: PlatformProjectService;
  resourceManagement?: PlatformResourceManagementService;
  code?: PlatformCodeService;
  memory?: PlatformMemoryService;
  workshop?: PlatformWorkshopService;
  assistant?: PlatformAssistantService;
  agents?: PlatformAgentStudioService;
  logic?: PlatformLogicService;
  documentContent?: PlatformDocumentContentService;
  cad?: import("../../platform/cad/cad_contract.js").PlatformCadService;
  media?: import("../../platform/media/platform_media_contract.js").PlatformMediaService;
  drawingDocuments?: import("../../platform/drawing-documents/drawing_document_contract.js").PlatformDrawingDocumentService;
  freeApplicationNative?: import("../../platform/applications/native-consumer/free_application_native_consumer.js").PlatformFreeApplicationNativeConsumer;
  workflowNativeOperations?: import("../../platform/operations/platform_operation_native_workflow_provider.js").NativeWorkflowOperationProvider;
  maps?: import("../../platform/maps/map_read_contract.js").PlatformMapService;
  writeProposals?: PlatformWriteProposalService;
  writeDryRuns?: PlatformWriteDryRunService;
  writeExecutions?: PlatformWriteExecutionService;
}
