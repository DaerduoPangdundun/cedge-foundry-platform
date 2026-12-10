import type {
  PlatformAssetGraphPersistence,
  PlatformAssetGraphSnapshotWriteOperation
} from "../../asset_graph/platform_asset_graph_persistence.js";
import type {
  GovernedWriteExecutionOutboxUpsertOperation,
  GovernedWriteProposalUpsertOperation,
  PlatformWriteProposalPersistence
} from "../../actions/proposals/write_proposal_persistence.js";
import type { PlatformAccountUsagePersistence } from "../../platform/identity/activity/platform_account_usage.js";
import type { PlatformResourceManagementPersistence } from "../../platform/resource-management/platform_resource_management_persistence.js";
import type { PlatformGlobalSearchPersistence } from "../../platform/search/platform_global_search_persistence.js";
import type {
  PlatformMaterializationJobCancelQueuedOperation,
  PlatformMaterializationJobCancelExpiredRunningOperation,
  PlatformMaterializationJobCompleteOperation,
  PlatformMaterializationJobUpsertOperation,
  PlatformMaterializationPersistence
} from "./platform_materialization_persistence.js";
import type {
  AipControlSettingsUpsertOperation,
  PlatformAipControlPersistence
} from "../../aip_control/platform_aip_control_persistence.js";
import type {
  MapControlSettingsUpsertOperation,
  PlatformMapControlPersistence
} from "../../control_panel/map_control_persistence.js";
import type {
  CodeBranchUpsertOperation,
  CodeBuildUpsertOperation,
  CodeCommitUpsertOperation,
  CodeFileUpsertOperation,
  CodeProposalUpsertOperation,
  CodeRepositoryUpsertOperation,
  PlatformCodePersistence
} from "../../code/repositories/code_persistence.js";
import type {
  DataConnectionConnectorAgentPersistence,
  DataConnectionConnectorAgentUpsertOperation
} from "../../data_connection/storage/data_connection_connector_agent_persistence.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type {
  DataConnectionMirrorGenerationActivateOperation,
  DataConnectionMirrorGenerationPersistence
} from "../../data_connection/storage/data_connection_mirror_generation_persistence.js";
import type {
  DataConnectionStreamAlertNotificationUpsertOperation,
  DataConnectionStreamAlertSubscriptionUpsertOperation,
  DataConnectionStreamAlertUpsertOperation,
  DataConnectionStreamDefinitionUpsertOperation,
  DataConnectionStreamPersistence,
  DataConnectionStreamRecordsAppendOperation,
  DataConnectionStreamRecordsArchiveOperation
} from "../../data_connection/storage/data_connection_stream_persistence.js";
import type {
  PlatformWorkflowLineagePersistence,
  PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageRemovedEdgeState,
  WorkflowLineageRelationshipsSnapshotUpsertOperation,
  WorkflowLineageSettingsUpsertOperation
} from "../../workflow_lineage/persistence/platform_workflow_lineage_persistence.js";
import type {
  PlatformOntologyDefinitionPersistence,
  PlatformOntologyDefinitionClearOperation,
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation,
  PlatformOntologyVersionActivateOperation
} from "../../ontology/storage/platform_ontology_definition_persistence.js";
import type {
  PlatformObjectIndexPersistence,
  PlatformObjectIndexAppendHistoricalProjectOperation,
  PlatformObjectIndexBindOntologyOperation,
  PlatformObjectIndexReplaceProjectOperation,
  PlatformObjectIndexReplaceOperation,
  PlatformObjectSetMembersReplaceFromQueryOperation,
  PlatformObjectSetPolicyUpsertOperation,
  PlatformObjectSetUpsertOperation,
  PlatformSavedObjectSetDeleteOperation,
  PlatformSavedObjectSetUpsertOperation
} from "../../platform/objects/index/platform_object_index_persistence.js";
import type {
  PlatformProjectResourceFilePersistence,
  PlatformProjectResourceFilesAppendOperation,
  PlatformProjectResourceFilesCompactOperation,
  PlatformProjectResourceFilesDeleteOperation,
  PlatformProjectResourceFilesReplaceOperation,
  PlatformProjectResourceFilesStageOperation
} from "../../platform/projects/files/platform_project_resource_file_persistence.js";
import type {
  PlatformProjectOntologyResourceAccessReplaceOperation,
  PlatformProjectResourceDeleteOperation,
  PlatformProjectResourcePersistence,
  PlatformProjectResourceUpsertOperation,
  PlatformProjectUpsertOperation
} from "../../platform/projects/resources/platform_project_resource_persistence.js";
import type {
  PlatformLogicDraftPersistence,
  PlatformLogicDraftUpsertOperation,
  PlatformLogicEvalComparisonUpsertOperation,
  PlatformLogicEvalRunUpsertOperation,
  PlatformLogicFunctionVersionConfigurationUpsertOperation,
  PlatformLogicFunctionVersionPublishOperation,
  PlatformLogicFunctionMonitorUpsertOperation,
  PlatformLogicFunctionMonitoringAlertUpsertOperation,
  PlatformLogicFunctionAlertNotificationUpsertOperation,
  PlatformLogicFunctionAlertSubscriptionUpsertOperation,
  PlatformLogicRunUpsertOperation
} from "../../platform/logic/drafts/platform_logic_draft_persistence.js";
import type {
  ModelResourceRegistryUpsertOperation,
  PlatformModelResourceRegistryPersistence
} from "../../platform/model-resources/platform_model_resource_registry_persistence.js";
import type {
  PlatformAgentDraftDeleteOperation,
  PlatformAgentDraftUpsertOperation,
  PlatformAgentHarnessRunUpsertOperation,
  PlatformAgentHarnessSuiteUpsertOperation,
  PlatformAgentJobUpsertOperation,
  PlatformAgentPersistence,
  PlatformAgentProviderUsageAlertUpsertOperation,
  PlatformAgentRuntimeSessionUpsertOperation,
  PlatformAgentRuntimeSessionFilesUpsertOperation,
  PlatformAgentRuntimeBudgetPolicyUpsertOperation,
  PlatformAgentRunUpsertOperation
} from "../../platform/agents/support/platform_agent_persistence.js";
import type {
  FoundryConfigPersistence,
  FoundryConfigWriteOperation
} from "../../platform/foundry-config/persistence/foundry_config_persistence.js";
import type {
  DataConnectionAuditPersistence,
  DataConnectionBackgroundScopeReader,
  DataConnectionBackgroundWorkerKind,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewPage,
  DataConnectionMirrorSchemaReviewPageOptions,
  DataConnectionMirrorSchemaReviewSummary,
  DataConnectionMirrorSchemaReviewUpsertOperation,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaSnapshotPage,
  DataConnectionMirrorSchemaSnapshotPageOptions,
  DataConnectionMirrorSchemaSnapshotUpsertOperation,
  DataConnectionOperationCursor,
  DataConnectionOperationPage,
  DataConnectionOperationPageOptions,
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointCursorResolution,
  DataConnectionSourceMirrorCheckpointCursorResolutionOptions,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointPage,
  DataConnectionSourceMirrorCheckpointPageOptions,
  DataConnectionSourceMirrorCheckpointUpsertOperation,
  DataConnectionSourceMirrorAlertFilters,
  DataConnectionSourceMirrorAlertNotificationUpsertOperation,
  DataConnectionSourceMirrorAlertSubscriptionUpsertOperation,
  DataConnectionSourceMirrorAlertUpsertOperation,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorPage,
  DataConnectionSourceMirrorPageOptions,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunPage,
  DataConnectionSourceMirrorRunPageOptions,
  DataConnectionSourceMirrorRunSummary,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSourceMirrorUpsertOperation,
  DataConnectionSyncScheduleDeleteOperation,
  DataConnectionSyncScheduleHealthSummary,
  DataConnectionSyncScheduleHealthSummaryOptions,
  DataConnectionSyncScheduleSummary,
  DataConnectionSyncScheduleSummaryOptions,
  DataConnectionSyncScheduleUpsertOperation,
  DataConnectionSyncRunCursor,
  DataConnectionSyncRunPage,
  DataConnectionSyncRunPageOptions,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionSyncSnapshotCursor,
  DataConnectionSyncSnapshotFilters,
  DataConnectionSyncSnapshotPage,
  DataConnectionSyncSnapshotPageOptions,
  DataConnectionSyncSnapshotUpsertOperation,
  DataConnectionWriteBackProposalCursor,
  DataConnectionWriteBackProposalCandidateOptions,
  DataConnectionWriteBackProposalPage,
  DataConnectionWriteBackProposalPageOptions,
  DataConnectionWriteBackProposalSummaryOptions,
  DataConnectionWriteBackProposalUpsertOperation
} from "../../data_connection/storage/data_connection_audit_persistence.js";
import type {
  PlatformCoreAuditPersistence,
  PlatformToolResultUpsertOperation
} from "./platform_core_audit_persistence.js";
import type {
  PlatformMemoryEntryUpsertOperation,
  PlatformMemoryPersistence,
  PlatformMemoryProposalUpsertOperation,
  PlatformMemorySettingsUpsertOperation,
  PlatformMemorySkillUpsertOperation
} from "../../memory/memory_persistence.js";
import type {
  PlatformScenarioRunPersistence,
  PlatformScenarioRunUpsertOperation
} from "../../platform/scenarios/platform_scenario_run_persistence.js";
import type {
  SimulationScenarioDeleteOperation,
  SimulationScenarioUpsertOperation
} from "../../platform/simulation/stores/simulation_persistence.js";
import type {
  PlatformSqlStudioPersistence,
  SqlStudioHistoryAppendOperation,
  SqlStudioWorkspaceStateUpsertOperation
} from "../../platform/sql-studio/persistence/platform_sql_studio_persistence.js";
import type {
  PlatformApplicationWorkbenchPersistence,
  PlatformApplicationWorkbenchUpsertOperation
} from "../../platform/applications/workbench/platform_application_workbench_persistence.js";
import type { DeveloperApplicationPersistence } from "../../platform/developer-applications/developer_application_persistence.js";
import type {
  ModelStudioModelUpsertOperation,
  ModelStudioTrainingJobUpsertOperation,
  PlatformModelStudioPersistence
} from "../../platform/models/platform_model_studio_persistence.js";
import type {
  PlatformSecretDeleteOperation,
  PlatformSecretPersistence,
  PlatformSecretUpsertOperation
} from "../../platform/secrets/platform_secret_persistence.js";
import type {
  ControlPanelApprovalUpsertOperation,
  MarketplaceInstallationUpsertOperation,
  PlatformExperiencePersistence,
  WorkshopDraftDeleteOperation,
  WorkshopDraftUpsertOperation,
  WorkshopPublishedAppUpsertOperation
} from "../../platform/experience_persistence.js";
import type { PlatformMarketplaceInstallationDraftPersistence } from "./platform_marketplace_installation_draft_persistence.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { PlatformDatasetKernelProjectionHeadPersistence } from "./platform_dataset_kernel_projection_head_persistence.js";
import type { PlatformGovernedExternalTaskPersistence } from "./platform_governed_external_task_persistence.js";
import type { PipelineEventReplayGovernancePersistence } from "../../pipeline/scheduling/event_replay_governance_persistence.js";
import type {
  PipelineVersionControlPersistence,
  PipelineVersionControlStateReplaceOperation
} from "../../pipeline/versioning/version_control_persistence.js";
import type { PlatformActionMediaPersistence } from "./platform_action_media_persistence.js";
import type { PlatformActionAttachmentPersistence } from "./platform_action_attachment_persistence.js";
import type { PlatformLogicFunctionDeploymentPersistence } from "./platform_logic_function_deployment_persistence.js";
import type { PlatformOntologyManagerPersistence } from "../../ontology/manager/ontology_manager_persistence.js";
import type { MarketplaceCatalogProjectionPersistence } from "../../platform/marketplace_catalog_persistence.js";
import type { PlatformMarketplaceConnectedHubPersistence } from "../../marketplace/hubs/marketplace_connected_hub_persistence.js";
import type { PlatformMobilePersistence } from "./platform_mobile_persistence.js";

export type {
  DataConnectionConnectorAgentPage,
  DataConnectionConnectorAgentPageOptions,
  DataConnectionConnectorAgentPersistence,
  DataConnectionConnectorAgentUpsertOperation
} from "../../data_connection/storage/data_connection_connector_agent_persistence.js";
export type {
  DataConnectionAuditPersistence,
  DataConnectionBackgroundScopeReader,
  DataConnectionBackgroundWorkerKind,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewPage,
  DataConnectionMirrorSchemaReviewPageOptions,
  DataConnectionMirrorSchemaReviewSummary,
  DataConnectionMirrorSchemaReviewUpsertOperation,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaSnapshotPage,
  DataConnectionMirrorSchemaSnapshotPageOptions,
  DataConnectionMirrorSchemaSnapshotUpsertOperation,
  DataConnectionOperationCursor,
  DataConnectionOperationPage,
  DataConnectionOperationPageOptions,
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointCursorResolution,
  DataConnectionSourceMirrorCheckpointCursorResolutionOptions,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointPage,
  DataConnectionSourceMirrorCheckpointPageOptions,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorPage,
  DataConnectionSourceMirrorPageOptions,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunPage,
  DataConnectionSourceMirrorRunPageOptions,
  DataConnectionSourceMirrorRunSummary,
  DataConnectionSourceMirrorCheckpointUpsertOperation,
  DataConnectionSourceMirrorAlertFilters,
  DataConnectionSourceMirrorAlertNotificationUpsertOperation,
  DataConnectionSourceMirrorAlertSubscriptionUpsertOperation,
  DataConnectionSourceMirrorAlertUpsertOperation,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSourceMirrorUpsertOperation,
  DataConnectionSyncRunCursor,
  DataConnectionSyncRunPage,
  DataConnectionSyncRunPageOptions,
  DataConnectionSyncSchedulePage,
  DataConnectionSyncSchedulePageOptions,
  DataConnectionSyncScheduleHealthSummary,
  DataConnectionSyncScheduleHealthSummaryOptions,
  DataConnectionSyncScheduleSummary,
  DataConnectionSyncScheduleSummaryOptions,
  DataConnectionSyncScheduleDeleteOperation,
  DataConnectionSyncScheduleUpsertOperation,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionSyncSnapshotCursor,
  DataConnectionSyncSnapshotFilters,
  DataConnectionSyncSnapshotPage,
  DataConnectionSyncSnapshotPageOptions,
  DataConnectionSyncSnapshotUpsertOperation,
  DataConnectionWriteBackProposalCursor,
  DataConnectionWriteBackProposalCandidateOptions,
  DataConnectionWriteBackProposalPage,
  DataConnectionWriteBackProposalPageOptions,
  DataConnectionWriteBackProposalSummaryOptions,
  DataConnectionWriteBackProposalUpsertOperation
} from "../../data_connection/storage/data_connection_audit_persistence.js";
export type {
  DataConnectionLegacyImportedRowEventScope,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowEventFilters,
  DataConnectionMirroredDatasetRowFilters,
  DataConnectionMirroredDatasetRowPage,
  DataConnectionMirroredDatasetRowPageOptions,
  DataConnectionMirroredDatasetRowPageReader,
  DataConnectionMirrorDatasetPersistence
} from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
export type {
  DataConnectionMirrorGenerationAbortInput,
  DataConnectionMirrorGenerationActivateOperation,
  DataConnectionMirrorGenerationBeginInput,
  DataConnectionMirrorGenerationBeginResult,
  DataConnectionMirrorGenerationChanges,
  DataConnectionMirrorGenerationDeleteCursor,
  DataConnectionMirrorGenerationIdentity,
  DataConnectionMirrorGenerationPersistence,
  DataConnectionMirrorGenerationSealInput,
  DataConnectionMirrorGenerationStageDeletesInput,
  DataConnectionMirrorGenerationStageDeletesResult,
  DataConnectionMirrorGenerationStageRowsInput,
  DataConnectionMirrorGenerationStageRowsResult,
  DataConnectionMirrorGenerationSummary
} from "../../data_connection/storage/data_connection_mirror_generation_persistence.js";
export type {
  DataConnectionStreamAlertFilters,
  DataConnectionStreamAlertNotificationUpsertOperation,
  DataConnectionStreamAlertSubscriptionUpsertOperation,
  DataConnectionStreamAlertUpsertOperation,
  DataConnectionStreamDefinitionUpsertOperation,
  DataConnectionStreamPersistence,
  DataConnectionStreamRecordPageOptions,
  DataConnectionStreamReplayPageOptions,
  DataConnectionStreamRecordsAppendOperation,
  DataConnectionStreamRecordsArchiveOperation
} from "../../data_connection/storage/data_connection_stream_persistence.js";
export type {
  MarketplaceInstallationCursor,
  MarketplaceInstallationPage,
  MarketplaceInstallationPageOptions
} from "../../platform/experience_persistence.js";
export type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";

export interface PlatformPersistenceUpsertWorkflowLineageRelationshipOperation {
  kind: "workflow-lineage.relationship-state.upsert";
  namespace: string;
  state: PlatformWorkflowLineageRelationshipState;
}

export interface PlatformPersistenceUpsertWorkflowLineageRemovedEdgeOperation {
  kind: "workflow-lineage.removed-edge-state.upsert";
  namespace: string;
  state: PlatformWorkflowLineageRemovedEdgeState;
}

export type PlatformPersistenceExtensionWriteOperation =
  | import("./platform_execution_batch_commit.js").PlatformExecutionCompareAndSetWriteOperation
  | AipControlSettingsUpsertOperation
  | MapControlSettingsUpsertOperation
  | PlatformOntologyDefinitionReplaceOperation
  | PlatformOntologyDefinitionClearOperation
  | PlatformOntologyVersionActivateOperation
  | PlatformOntologyHealthObservationsReplaceOperation
  | CodeBuildUpsertOperation
  | CodeProposalUpsertOperation
  | CodeRepositoryUpsertOperation
  | CodeBranchUpsertOperation
  | CodeFileUpsertOperation
  | CodeCommitUpsertOperation
  | PlatformObjectSetUpsertOperation
  | PlatformSavedObjectSetDeleteOperation
  | PlatformSavedObjectSetUpsertOperation
  | PlatformObjectSetPolicyUpsertOperation
  | PlatformObjectSetMembersReplaceFromQueryOperation
  | PlatformObjectIndexReplaceOperation
  | PlatformObjectIndexBindOntologyOperation
  | PlatformObjectIndexReplaceProjectOperation
  | PlatformObjectIndexAppendHistoricalProjectOperation
  | FoundryConfigWriteOperation
  | PlatformProjectUpsertOperation
  | PlatformProjectOntologyResourceAccessReplaceOperation
  | PlatformProjectResourceUpsertOperation
  | PlatformProjectResourceDeleteOperation
  | PipelineVersionControlStateReplaceOperation
  | ModelResourceRegistryUpsertOperation
  | PlatformAgentDraftUpsertOperation
  | PlatformAgentDraftDeleteOperation
  | PlatformAgentRunUpsertOperation
  | PlatformAgentHarnessRunUpsertOperation
  | PlatformAgentHarnessSuiteUpsertOperation
  | PlatformAgentJobUpsertOperation
  | PlatformAgentProviderUsageAlertUpsertOperation
  | PlatformAgentRuntimeBudgetPolicyUpsertOperation
  | PlatformAgentRuntimeSessionUpsertOperation
  | PlatformAgentRuntimeSessionFilesUpsertOperation
  | PlatformLogicDraftUpsertOperation
  | PlatformLogicFunctionVersionConfigurationUpsertOperation
  | PlatformLogicFunctionVersionPublishOperation
  | PlatformLogicFunctionMonitorUpsertOperation
  | PlatformLogicFunctionMonitoringAlertUpsertOperation
  | PlatformLogicFunctionAlertSubscriptionUpsertOperation
  | PlatformLogicFunctionAlertNotificationUpsertOperation
  | PlatformLogicRunUpsertOperation
  | PlatformLogicEvalRunUpsertOperation
  | PlatformLogicEvalComparisonUpsertOperation
  | DataConnectionConnectorAgentUpsertOperation
  | DataConnectionOperationUpsertOperation
  | DataConnectionSyncRunUpsertOperation
  | DataConnectionSyncSnapshotUpsertOperation
  | DataConnectionSyncScheduleDeleteOperation
  | DataConnectionSyncScheduleUpsertOperation
  | DataConnectionSourceMirrorUpsertOperation
  | DataConnectionSourceMirrorCheckpointUpsertOperation
  | DataConnectionSourceMirrorAlertUpsertOperation
  | DataConnectionSourceMirrorAlertSubscriptionUpsertOperation
  | DataConnectionSourceMirrorAlertNotificationUpsertOperation
  | DataConnectionSourceMirrorRunUpsertOperation
  | DataConnectionMirrorSchemaReviewUpsertOperation
  | DataConnectionMirrorSchemaSnapshotUpsertOperation
  | DataConnectionMirrorGenerationActivateOperation
  | DataConnectionStreamDefinitionUpsertOperation
  | DataConnectionStreamRecordsAppendOperation
  | DataConnectionStreamRecordsArchiveOperation
  | DataConnectionStreamAlertUpsertOperation
  | DataConnectionStreamAlertSubscriptionUpsertOperation
  | DataConnectionStreamAlertNotificationUpsertOperation
  | DataConnectionWriteBackProposalUpsertOperation
  | GovernedWriteProposalUpsertOperation
  | GovernedWriteExecutionOutboxUpsertOperation
  | PlatformToolResultUpsertOperation
  | PlatformMemorySettingsUpsertOperation
  | PlatformMemoryEntryUpsertOperation
  | PlatformMemoryProposalUpsertOperation
  | PlatformMemorySkillUpsertOperation
  | PlatformScenarioRunUpsertOperation
  | SimulationScenarioUpsertOperation
  | SimulationScenarioDeleteOperation
  | SqlStudioHistoryAppendOperation
  | SqlStudioWorkspaceStateUpsertOperation
  | PlatformApplicationWorkbenchUpsertOperation
  | ModelStudioModelUpsertOperation
  | ModelStudioTrainingJobUpsertOperation
  | PlatformSecretUpsertOperation
  | PlatformSecretDeleteOperation
  | MarketplaceInstallationUpsertOperation
  | WorkshopDraftDeleteOperation
  | WorkshopDraftUpsertOperation
  | WorkshopPublishedAppUpsertOperation
  | ControlPanelApprovalUpsertOperation
  | PlatformAssetGraphSnapshotWriteOperation
  | PlatformMaterializationJobCancelQueuedOperation
  | PlatformMaterializationJobCancelExpiredRunningOperation
  | PlatformMaterializationJobCompleteOperation
  | PlatformMaterializationJobUpsertOperation
  | PlatformProjectResourceFilesAppendOperation
  | PlatformProjectResourceFilesCompactOperation
  | PlatformProjectResourceFilesDeleteOperation
  | PlatformProjectResourceFilesReplaceOperation
  | PlatformProjectResourceFilesStageOperation
  | WorkflowLineageSettingsUpsertOperation
  | WorkflowLineageRelationshipsSnapshotUpsertOperation
  | PlatformPersistenceUpsertWorkflowLineageRelationshipOperation
  | PlatformPersistenceUpsertWorkflowLineageRemovedEdgeOperation;

export interface PlatformPersistenceExtensions {
  agentGoals?: import("../../platform/agent-supervision/platform_agent_supervision_storage.js").AgentGoalRepository;
  agentSituations?: import("../../platform/agent-supervision/platform_agent_supervision_storage.js").AgentSituationRepository;
  applicationResultShares?: import("./platform_application_result_share_persistence.js").PlatformApplicationResultSharePersistence;
  freeApplicationAnalysis?: import("./platform_free_application_analysis_persistence.js").PlatformFreeApplicationAnalysisPersistence;
  freeApplicationState?: import("./platform_free_application_state_persistence.js").PlatformFreeApplicationStatePersistence;
  freeApplicationHistory?: import("./platform_free_application_history_persistence.js").PlatformFreeApplicationHistoryPersistence;
  executions?: import("../../platform/executions/platform_execution_kernel.js").PlatformExecutionKernelPersistence;
  ontologyManager?: PlatformOntologyManagerPersistence;
  actionAttachments?: PlatformActionAttachmentPersistence;
  logicFunctionDeployments?: PlatformLogicFunctionDeploymentPersistence;
  actionMedia?: PlatformActionMediaPersistence;
  governedExternalTasks?: PlatformGovernedExternalTaskPersistence;
  pipelineEventReplayGovernance?: PipelineEventReplayGovernancePersistence;
  pipelineVersionControl?: PipelineVersionControlPersistence;
  datasetKernelProjectionHeads?: PlatformDatasetKernelProjectionHeadPersistence;
  assetGraph?: PlatformAssetGraphPersistence;
  aipControl?: PlatformAipControlPersistence;
  mapControl?: PlatformMapControlPersistence;
  code?: PlatformCodePersistence;
  connectorAgents?: DataConnectionConnectorAgentPersistence;
  workflowLineage?: PlatformWorkflowLineagePersistence;
  ontologyDefinitions?: PlatformOntologyDefinitionPersistence;
  ontologyGeneratedJoinEdges?: import("../../ontology/storage/platform_ontology_generated_join_edge_persistence.js").PlatformGeneratedJoinEdgePersistence;
  objectIndex?: PlatformObjectIndexPersistence;
  foundryConfig?: FoundryConfigPersistence;
  marketplaceCatalog?: MarketplaceCatalogProjectionPersistence;
  marketplaceInstallationDrafts?: PlatformMarketplaceInstallationDraftPersistence;
  marketplaceConnectedHubs?: PlatformMarketplaceConnectedHubPersistence;
  agents?: PlatformAgentPersistence;
  logicDrafts?: PlatformLogicDraftPersistence;
  modelResourceRegistry?: PlatformModelResourceRegistryPersistence;
  dataConnectionAudit?: DataConnectionAuditPersistence;
  dataConnectionMirrorDataset?: DataConnectionMirrorDatasetPersistence;
  dataConnectionMirrorGenerations?: DataConnectionMirrorGenerationPersistence;
  dataConnectionStream?: DataConnectionStreamPersistence;
  coreAudit?: PlatformCoreAuditPersistence;
  memory?: PlatformMemoryPersistence;
  scenarioRuns?: PlatformScenarioRunPersistence;
  sqlStudio?: PlatformSqlStudioPersistence;
  applicationWorkbench?: PlatformApplicationWorkbenchPersistence;
  developerApplications?: DeveloperApplicationPersistence;
  modelStudio?: PlatformModelStudioPersistence;
  secrets?: PlatformSecretPersistence;
  experience?: PlatformExperiencePersistence;
  projectResources?: PlatformProjectResourcePersistence;
  projectResourceFiles?: PlatformProjectResourceFilePersistence;
  writeProposals?: PlatformWriteProposalPersistence;
  accountUsage?: PlatformAccountUsagePersistence;
  resourceManagement?: PlatformResourceManagementPersistence;
  globalSearch?: PlatformGlobalSearchPersistence;
  materializations?: PlatformMaterializationPersistence;
  notepadAiAudit?: import("../../notepad_ai/audit/platform_notepad_ai_audit_persistence.js").PlatformNotepadAiAuditPersistence;
  notepadAiJobs?: import("../../notepad_ai/jobs/platform_notepad_ai_job_persistence.js").PlatformNotepadAiJobPersistence;
  notepadAiSessions?: import("../../notepad_ai/sessions/platform_notepad_ai_session_persistence.js").PlatformNotepadAiSessionPersistence;
  mobile?: PlatformMobilePersistence;
}
