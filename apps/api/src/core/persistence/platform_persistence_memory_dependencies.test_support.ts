export { randomUUID } from "node:crypto";
export { isDeepStrictEqual } from "node:util";
export { summarizeLogicFunctionRuns } from "../../platform/logic/platform_logic_monitoring.js";
export type {
  PlatformPersistenceEvent,
  PlatformPersistenceEventQuery,
  PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim,
  PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint,
  PlatformPersistenceProjectionCheckpointKey,
  PlatformPersistenceProjectionLease,
  PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceRecordWriteExpectation,
  PlatformPersistenceStatus,
  PlatformPersistenceStoredEvent,
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionType,
  PlatformPersistenceTransactionQuery,
  PlatformPersistenceValueKey,
  PlatformPersistenceValueQuery,
  PlatformPersistenceValueRecord
} from "./platform_persistence_primitives.js";
export type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";
export {
  PlatformPersistenceAdvisoryLockAdmission,
  PlatformPersistenceAdvisoryLockMetrics,
  PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError,
  platformAdvisoryLockTimeoutMs
} from "./platform_persistence_advisory_lock.js";
export type {
  PlatformOntologyDefinitionProjection,
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation,
  PlatformOntologyVersionActivateOperation,
  PlatformOntologyVersionRecord
} from "../../ontology/storage/platform_ontology_definition_persistence.js";
export type { OntologyActiveVersion, OntologyHealthObservation } from "#shared/ontology";
export {
  platformPersistenceProjectionHealth,
  type PlatformPersistenceProjectionHealthRecordInput
} from "./platform_persistence_projection_health.js";
export {
  boundedProjectResourceFileListLimit,
  DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
  decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor,
  decodeProjectResourceFileTransactionCursor,
  encodeProjectResourceFileBranchCursor,
  encodeProjectResourceFileCursor,
  encodeProjectResourceFileTransactionCursor,
  normalizeProjectResourceFileBranchName,
  projectResourceFileBranchResolutionChain,
  type PlatformProjectResourceFileBranchCreateOptions,
  type PlatformProjectResourceFileBranchListOptions,
  type PlatformProjectResourceFileBranchListPage,
  type PlatformProjectResourceFileBranchRecord,
  type PlatformProjectResourceFileListOptions,
  type PlatformProjectResourceFileListPage,
  type PlatformProjectResourceFileTransactionListOptions,
  type PlatformProjectResourceFileTransactionListPage,
  type PlatformProjectResourceFileBlob,
  type PlatformProjectResourceFileMetadata,
  type PlatformProjectResourceFileStorageManifest,
  type PlatformProjectResourceFileTransactionRecord,
  type PlatformProjectResourceFileTransactionType
} from "../../platform/projects/platform_project_resource_file_persistence.js";
export type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord
} from "../../platform/projects/platform_project_contract.js";
export {
  decodeProjectCursor,
  decodeProjectResourceCursor,
  projectIsAfterCursor,
  projectResourceIsAfterCursor,
  type PlatformProjectResourceSearchFilters
} from "../../platform/projects/platform_project_resource_persistence.js";
export type {
  PlatformMaterializationJobClaimOptions,
  PlatformMaterializationJobListFilters,
  PlatformMaterializationJobRecord
} from "./platform_materialization_persistence.js";
export {
  PlatformMaterializationJobLeaseLostError,
  PlatformMaterializationJobStateConflictError
} from "./platform_materialization_persistence.js";
export type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
export type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobContextCompaction,
  PlatformAgentJobRecord,
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRunRecord,
  PlatformAgentSessionRecord
} from "#shared/agents";
export type { ModelStudioModelRecord, ModelStudioTrainingJobRecord } from "#shared";
export type { PlatformSecretMetadata } from "#shared/secrets";
export type {
  ResourceManagementAnomalyDetectorRecord,
  ResourceManagementAipUsageRecord,
  ResourceManagementBudgetRecord,
  ResourceManagementResourceQueueRecord,
  ResourceManagementUsageRecord
} from "#shared/resource-management";
export type { StoredAipControlSettings } from "../../aip_control/platform_aip_control_persistence.js";
export type { CodeCommit, CodeRepository } from "../../code/core/domain.js";
export type {
  PostgresCodeBranchRecord,
  PostgresCodeFileMetadata,
  PostgresCodeFileRecord
} from "../../code/repositories/code_persistence.js";
export type {
  FoundryCodeBuildRecord,
  FoundryCodeProposalRecord
} from "../../code/core/foundry_code_model.js";
export type { PlatformObjectProviderRegistryResponse } from "#shared/objects";
export type { PlatformObjectRecord } from "#shared/objects";
export {
  matchesPlatformObjectPropertyFilters,
  matchesPlatformObjectSearch
} from "#shared/objects";
export { platformObjectFilterMatcher } from "../../platform/objects/platform_object_filter_expression.js";
export { spatialPosition, spatialPositionInBounds, type SpatialPosition } from "#shared/spatial";
export {
  decodeFoundryConfigDraftCursor,
  decodeFoundryConfigPublishedDraftCursor,
  foundryConfigDraftAfterCursor,
  foundryConfigPublishedDraftAfterCursor,
  type FoundryConfigDraftListOptions
} from "../../platform/foundry-config/foundry_config_persistence.js";
export type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord
} from "../../platform/foundry-config/foundry_config_types.js";
export type {
  LogicDraftRecord,
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionAlertNotificationRecord,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionVersionRecord,
  LogicFunctionRunRecord
} from "#shared/logic";
export type {
  DataConnectionConnectorAgentRecord,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotListFilters,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionOperationRecord,
  DataConnectionSourceMirrorCheckpointListFilters,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceAccessRecord,
  DataConnectionSourceMirrorGovernanceSummary,
  DataConnectionSourceMirrorHealthListFilters,
  DataConnectionSourceMirrorHealthSummary,
  DataConnectionSourceMirrorListFilters,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunListFilters,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
export type {
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
export type { ControlPanelApprovalRecord } from "#shared/control-panel";
export type { MarketplaceInstallation } from "#shared/marketplace";
export type { WorkshopDraftRecord, WorkshopPublishedAppRecord } from "#shared/workshop";
export type { StoredPlatformSecretEnvelope } from "../../platform/secrets/platform_secret_persistence.js";
export type {
  PlatformWorkflowLineageRelationshipsSnapshot,
  PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageRemovedEdgeState,
  PlatformWorkflowLineageSettingsRecord
} from "../../workflow_lineage/persistence/platform_workflow_lineage_persistence.js";
export type { AgentSessionRecord } from "#shared";
export type {
  PlatformMemoryEntry,
  PlatformMemoryProposalRecord,
  PlatformMemorySkillRecord
} from "#shared/memory";
export type {
  PlatformMemoryLongTurnIngestJobPageOptions,
  PlatformMemoryLongTurnIngestJobQueuePointerPageOptions,
  PlatformMemorySettingsRecord
} from "../../memory/memory_persistence.js";
export type { PersistedToolResultRecord } from "./platform_core_audit_persistence.js";
export type { AiScenarioRunRecord } from "#shared/ai";
export type { SimulationScenario } from "#shared/simulation";
export type { SqlStudioWorkspaceStateRecord } from "../../platform/sql-studio/platform_sql_studio_persistence.js";
export type { SqlStudioHistoryItem } from "#shared/sql-studio";
export type {
  PersistedCheckoutIntentRecord,
  PersistedSubscriptionRecord,
  PlatformSubscriptionPersistence
} from "../../platform/subscriptions/platform_subscription_persistence.js";
export type { PlatformAssetGraphPersistedSnapshot } from "../../asset_graph/platform_asset_graph_persistence.js";
export { platformAssetGraphPersistedSnapshot } from "../../asset_graph/platform_asset_graph_persistence.js";
export type { PlatformResourceManagementPersistence } from "../../platform/resource-management/platform_resource_management_persistence.js";
export { platformAgentJobHasRuntimeContinuationClaimAffinity } from "../../platform/agents/platform_agent_runtime_continuation.js";
export type {
  PlatformAgentProviderUsageState,
  PlatformAgentRuntimeSessionFileRecord
} from "../../platform/agents/platform_agent_persistence.js";
export type { PlatformGovernedWriteAuditEvent } from "../../actions/proposals/write_proposal_persistence.js";
export {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobHasRuntimeDynamicSubplanClaimAffinity,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems
} from "../../platform/agents/platform_agent_runtime_dynamic_subplan.js";
export type {
  PlatformObjectIndexHistoryEntry,
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexSnapshot,
  PlatformObjectLinkRecord,
  PlatformObjectSetMemberCollectionKind,
  PlatformObjectSetMemberRecord,
  PlatformObjectSetIndexRecord
} from "../../platform/objects/platform_object_index_persistence.js";
export { platformObjectSetQueryMembershipVersion } from "../../platform/objects/platform_object_set_membership_version.js";
export {
  decodePlatformObjectIndexCursor,
  decodePlatformObjectIndexHistoryCursor,
  decodePlatformObjectSetMemberCursor,
  encodePlatformObjectSetMemberCursor,
  encodePlatformObjectIndexCursor,
  encodePlatformObjectIndexHistoryCursor,
  platformObjectSetHistoryCoverageSummary
} from "../../platform/objects/platform_object_index_persistence.js";
export type { StoredModelResourceRegistry } from "../../platform/model-resources/platform_model_resource_registry_persistence.js";
export type {
  PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord
} from "../runtime/platform_runtime_services.js";
export {
  decodePersistenceRecordCursor,
  decodePersistenceEventCursor,
  decodePersistenceValueCursor,
  comparePersistenceCursorTextDescending,
  persistenceRecordAfterCursor,
  persistenceEventAfterCursor,
  persistenceValueAfterCursor,
  PlatformPersistenceConflictError
} from "./platform_persistence_helpers.js";
export {
  persistenceTransactionContentMatches,
  projectionBatchLimit
} from "./postgres/platform_persistence_postgres_model.js";
export {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
export type {
  NotepadAiApplicationAuditRecord,
  NotepadAiApplicationPreparationRecord,
  NotepadAiJobRecord,
  NotepadAiProposalAuditRecord,
  NotepadAiSessionMessageRecord,
  NotepadAiSessionRecord
} from "#shared/notepad-ai";
export { claimNotepadAiJob } from "../../notepad_ai/jobs/platform_notepad_ai_job_model.js";
export {
  NOTEPAD_AI_APPLICATION_RECORD_TYPE,
  NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE,
  NOTEPAD_AI_AUDIT_AREA,
  NOTEPAD_AI_PROPOSAL_RECORD_TYPE
} from "../../notepad_ai/audit/platform_notepad_ai_audit_persistence.js";
export {
  NOTEPAD_AI_JOB_AREA,
  NOTEPAD_AI_JOB_RECORD_TYPE
} from "../../notepad_ai/jobs/platform_notepad_ai_job_persistence.js";
export {
  NOTEPAD_AI_SESSION_AREA,
  NOTEPAD_AI_SESSION_MESSAGE_RECORD_TYPE,
  NOTEPAD_AI_SESSION_RECORD_TYPE
} from "../../notepad_ai/sessions/platform_notepad_ai_session_persistence.js";
export { createPlatformGovernedExternalTaskPersistence } from "./platform_governed_external_task_persistence.js";
export type { PipelineEventReplayGovernanceStatusRecord } from "../../pipeline/scheduling/event_replay_governance_persistence.js";
export type {
  PipelineEventReplayGovernanceAlertEvent,
  PipelineEventReplayGovernanceSchedulerRunEvidence
} from "../../pipeline/scheduling/event_replay_governance_scheduler.js";
