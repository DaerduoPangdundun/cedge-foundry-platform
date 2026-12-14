import type { AipControlSettingsResponse } from "#shared/aip-control";
import type { AskResponse, ToolboxResponse } from "#shared";
import type { AiDesignResponse } from "#shared/ai";
import type {
  ActionParameterDefinition as SharedActionParameterDefinition,
  ActionTypeDefinition as SharedActionTypeDefinition,
  ActionTypeRegistryResponse as SharedActionTypeRegistryResponse
} from "#shared/actions";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { PlatformObjectSpatialProjection } from "#shared/objects";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import type { DataConnectionRegistryResponse as SharedDataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  FoundryConfigDraftStatus,
  FoundryConfigValidation,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  LogicPublicationSurface as SharedLogicPublicationSurface,
  LogicRegistryResponse
} from "#shared/logic";
import type {
  OntologyDataSourceDefinition as SharedOntologyDataSourceDefinition,
  OntologyCodeRepositoryDefinition as SharedOntologyCodeRepositoryDefinition,
  OntologyGroupDefinition as SharedOntologyGroupDefinition,
  OntologyInterfaceDefinition as SharedOntologyInterfaceDefinition,
  OntologyLinkDefinition as SharedOntologyLinkDefinition,
  OntologyObjectTypeDefinition as SharedOntologyObjectTypeDefinition,
  OntologyPropertyDefinition as SharedOntologyPropertyDefinition,
  OntologyQueryPattern as SharedOntologyQueryPattern,
  OntologyCatalogHealthIssue as SharedOntologyCatalogHealthIssue,
  OntologyCatalogResponse as SharedOntologyCatalogResponse,
  OntologyHealthResponse as SharedOntologyHealthResponse,
  OntologyRegistryResponse as SharedOntologyRegistryResponse,
  OntologySourcePromotionResponse as SharedOntologySourcePromotionResponse,
  OntologySourceMappingDefinition as SharedOntologySourceMappingDefinition,
  OntologySharedPropertyDefinition as SharedOntologySharedPropertyDefinition,
  OntologyVersionsResponse as SharedOntologyVersionsResponse,
  OntologyValueTypeDefinition as SharedOntologyValueTypeDefinition
} from "#shared/ontology";
import type { HealthResponse, PlatformRuntimeResponse } from "#shared/runtime";

export const MCP_LOGIC_PUBLICATION_SURFACE = "mcp_server" satisfies SharedLogicPublicationSurface;

export const LOGIC_PUBLICATION_SURFACES = [
  "object_action",
  "automate",
  "workshop",
  "api",
  "agent_tool",
  MCP_LOGIC_PUBLICATION_SURFACE
] as const satisfies readonly SharedLogicPublicationSurface[];

export function isLogicPublicationSurface(value: string): value is SharedLogicPublicationSurface {
  return (LOGIC_PUBLICATION_SURFACES as readonly string[]).includes(value);
}

export type {
  GovernedExternalTaskAlertAction,
  GovernedExternalTaskAlertEvent,
  GovernedExternalTaskAlertKind,
  GovernedExternalTaskAlertRecord,
  GovernedExternalTaskAlertResponse,
  GovernedExternalTaskAlertSeverity,
  GovernedExternalTaskAlertThresholds,
  PlatformPostgresBackupInventoryResponse,
  PlatformPostgresBackupPolicy,
  PlatformPostgresBackupRecord,
  PlatformPostgresBackupVerification,
  AskResponse,
  GovernedExternalTaskListResponse,
  GovernedExternalTaskSchedulingPolicyRecord,
  GovernedExternalTaskRunRecord,
  GovernedExternalTaskRunResponse,
  GovernedExternalTaskRunStatus,
  GovernedExternalTaskWorkerDesiredState,
  GovernedExternalTaskWorkerLifecycleRequest,
  GovernedExternalTaskWorkerLifecycleAuditRecord,
  GovernedExternalTaskWorkerLifecycleAuditResponse,
  GovernedExternalTaskWorkerLifecycleResponse,
  GovernedExternalTaskWorkerRecord,
  GovernedExternalTaskWorkerResponse,
  GovernedExternalTaskWorkerStatus,
  PlatformAdminContactReason,
  PlatformAdminContactRequest,
  PlatformAdminContactResponse,
  ToolDescriptorResponse,
  ToolResultResponse,
  ToolboxDescriptor,
  ToolboxListResponse,
  ToolboxResponse,
  ToolboxToolsResponse
} from "#shared";
export type { AiDesignResponse } from "#shared/ai";

export type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalStatus,
  ControlPanelApprovalsResponse,
  ControlPanelDataConnectionRetentionRequest,
  ControlPanelDataConnectionRetentionRequestsResponse,
  ControlPanelMapSettings,
  ControlPanelMapSettingsResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  ControlPanelSettingsResponse,
  ControlPanelSettingsUpdateRequest
} from "#shared/control-panel";

export type {
  DataConnectionConnectorAgentsResponse,
  DataConnectionRegistryResponse,
  DataConnectionSourceInstance,
  DataConnectionStatus,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncScheduleStatus,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunExecutionScope,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse,
  DataConnectionSyncRunStatus,
  DataConnectionSyncSnapshot,
  DataConnectionSyncSnapshotsResponse
} from "#shared/data-connection";

export type {
  PlatformProjectActivityItem,
  PlatformProjectActivityResponse,
  PlatformProjectEffectiveAccess,
  PlatformProjectListResponse,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectOntologyAccessDecision,
  PlatformProjectOntologyAccessReason,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceAccessDecision,
  PlatformProjectOntologyResourceAccessReason,
  PlatformProjectOntologyResourceAccessResponse,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectOntologyResourceAccessUpdateRequest,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind,
  PlatformProjectOntologyResourceEffectiveAccess,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord,
  PlatformProjectResourceCreateMode,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReference,
  PlatformProjectResourceReleaseListResponse,
  PlatformProjectResourceReleaseResponse,
  PlatformProjectResourceReleaseValidationResponse,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeCategory,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResponse,
  PlatformProjectRole,
  PlatformProjectStatus
} from "#shared/projects";

export type {
  ResourceManagementResourceQueueRecord,
  ResourceManagementSummaryResponse
} from "#shared/resource-management";

export type {
  HealthResponse,
  PlatformRuntimeLifecycleEvent,
  PlatformRuntimeLifecycleEventName,
  PlatformRuntimeLifecycleEventsResponse,
  PlatformRuntimeDiagnosticIssue,
  PlatformRuntimeDiagnosticAlertAction,
  PlatformRuntimeDiagnosticAlertEvent,
  PlatformRuntimeDiagnosticAlertEventsResponse,
  PlatformRuntimeDependencyHealth,
  PlatformRuntimeDependencyAlertAction,
  PlatformRuntimeDependencyAlertEvent,
  PlatformRuntimeDependencyAlertEventsResponse,
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyKind,
  PlatformRuntimeDependencyMonitorStatus,
  PlatformRuntimeDependencyMonitorStatusResponse,
  PlatformRuntimeDependencyReason,
  PlatformRuntimeDependencyStatus,
  PlatformRuntimeDiagnosticSample,
  PlatformRuntimeDiagnosticStatus,
  PlatformRuntimeDiagnosticThresholds,
  PlatformRuntimeDiagnosticsResponse,
  PlatformRuntimeMetadata,
  PlatformRuntimeResponse,
  PlatformSearchDiagnosticsBasicResponse,
  PlatformSearchDiagnosticsResponse,
  PlatformSearchKind,
  PlatformSearchResponse,
  PlatformSystemSummaryResponse,
  RuntimeAssetPack,
  RuntimeBusinessCapability,
  RuntimeBusinessCapabilityValidationResponse,
  RuntimeCapabilitiesResponse,
  RuntimeCapabilityCategory,
  RuntimeCapabilityDescriptor,
  RuntimeHomeAction,
  RuntimeLocalizedText,
  RuntimeNavigationAsset,
  RuntimePluginRegistryDiagnostic,
  RuntimePluginRegistryStatus,
  RuntimePluginsResponse,
  RuntimePluginState,
  RuntimePluginSummary,
  RuntimePresetsResponse,
  RuntimePresetSummary,
  RuntimeScenarioAsset,
  RuntimeToolModule
} from "#shared/runtime";

export type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigDraftsResponse,
  FoundryConfigDraftStatus,
  FoundryConfigDraftValidationResponse,
  FoundryConfigObjectTypeDeletePolicyItem as ObjectTypeDeletePolicyItem,
  FoundryConfigObjectTypeDeletePreflightResponse as ObjectTypeDeletePreflightResponse,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayApprovalsResponse,
  FoundryConfigOntologyOverlayArtifactEvaluation,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayDiffSection,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportRequest,
  FoundryConfigOntologyOverlayImportResult,
  FoundryConfigTransitionRequest,
  FoundryConfigValidation,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";

export type {
  MarketplaceCatalogResponse,
  MarketplaceCatalogOptions,
  MarketplaceDependencyGraph,
  MarketplaceDependencyGraphEdge,
  MarketplaceDependencyGraphNode,
  MarketplaceDependencyGraphResolution,
  MarketplaceAutoUpgradePolicy,
  MarketplaceAutoUpgradePolicyDraftResponse,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceInstallation,
  MarketplaceInstallationOperation,
  MarketplaceInstallationTarget,
  MarketplaceResolvedInstallationTarget,
  MarketplaceInstallationPageCursor,
  MarketplaceInstallationPageInfo,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationBatchRequest,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftProductSelection,
  MarketplaceInstallationDraftResponse,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationDraftsResponse,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceInstallationsResponse,
  MarketplaceInstallRequest,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockRequest,
  MarketplaceProjectUnlockResponse,
  MarketplacePlaceholderInputsRequest,
  MarketplacePlaceholderInputsResponse,
  MarketplaceDataSourceBinding,
  MarketplaceDataSourceResolution,
  MarketplaceInstallStatus,
  MarketplaceMaintenanceDay,
  MarketplaceLinkedInstallationCandidate,
  MarketplaceLinkedInstallationCandidatesResponse,
  MarketplaceLinkedProduct,
  MarketplaceLinkedProductAvailability,
  MarketplaceLinkedProductInstallationReference,
  MarketplaceUninstallDraftRequest,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallDependencyBlocker,
  MarketplaceUninstallPreviewResponse,
  MarketplaceUninstallResource,
  MarketplaceProduct,
  MarketplaceProductDeprecationDraftResponse,
  MarketplaceProductDeprecationRequest,
  MarketplaceProductLifecyclePolicy,
  MarketplaceProductInstallationMode,
  MarketplaceProductVersion,
  MarketplaceProductVersionRecallDraftResponse,
  MarketplaceProductVersionRecallRequest,
  MarketplaceProductVersionStatus,
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductResourceOutputOption,
  MarketplaceProductSourceFolderOption,
  MarketplaceAgentResourceDefinition,
  MarketplaceAgentResourceVariable,
  MarketplaceAgentResourceToolBinding,
  MarketplaceModelResourceDefinition,
  MarketplaceProductResource,
  MarketplaceProductResourceIssue,
  MarketplaceProductResourceManifest,
  MarketplaceResourceInputDependency,
  MarketplaceProductDraftResponse,
  MarketplaceProductDraftGroup,
  MarketplaceProductDraftGroupDraftResponse,
  MarketplaceProductDraftGroupEdge,
  MarketplaceProductDraftGroupInputMove,
  MarketplaceProductDraftGroupNode,
  MarketplaceProductDraftGroupPreviewResponse,
  MarketplaceProductDraftGroupPublishRequest,
  MarketplaceProductDraftGroupPublishResponse,
  MarketplaceProductDraftGroupRequest,
  MarketplaceProductDraftGroupsResponse,
  MarketplaceProductDraftGroupStatus,
  MarketplaceProductExportResponse,
  MarketplaceProductImportDraftResponse,
  MarketplaceProductImportPreviewResponse,
  MarketplaceProductImportRequest,
  MarketplaceReleaseReadinessResponse,
  MarketplaceProductTransferArtifact,
  MarketplaceProductTransferFile,
  MarketplaceProductTransferReadinessResponse,
  MarketplaceProductContent,
  MarketplaceProductInput,
  MarketplaceInputPreset,
  MarketplaceInputPresetSelection,
  MarketplaceProductResponse,
  MarketplaceProductsResponse,
  MarketplaceRemoteStoreGovernanceRecord,
  MarketplaceRemoteStoreGovernanceResponse,
  MarketplaceRemoteStorePolicy,
  MarketplaceRemoteStorePolicyDraftResponse,
  MarketplaceRemoteStorePolicyRequest,
  MarketplaceStore,
  MarketplaceStoreContentImportDraftResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreContentTransferArtifact,
  MarketplaceStoreAuthoringRequest,
  MarketplaceStoreDraftResponse,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreSettingsDraftResponse,
  MarketplaceStoreTagCategory,
  MarketplaceStoreKind,
  MarketplaceStoresResponse,
  MarketplaceResourceInstallStrategy,
  MarketplaceResourceKind
} from "#shared/marketplace";
export { MARKETPLACE_OPERATION } from "#shared/marketplace";

export type {
  OntologyConfigurationRouteResponse,
  OntologyLinksRouteResponse,
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse,
  OntologyObjectTypeRouteResponse,
  OntologyObjectTypesRouteResponse,
  OntologyOverlayRefreshResult,
  OntologyValidationRouteResponse
} from "#shared/ontology";

export type {
  PlatformAuthBootstrapRequest,
  PlatformAuthChangePasswordRequest,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthEffectiveAccess,
  PlatformAuthEffectiveAccessGroup,
  PlatformAuthGrantCatalogResponse,
  PlatformAuthGroup,
  PlatformAuthGroupDeleteResponse,
  PlatformAuthGroupResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourceDeleteResponse,
  PlatformAuthIdentitySourceResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthCreateGroupRequest,
  PlatformAuthCreateApiKeyRequest,
  PlatformAuthCreateServiceAccountRequest,
  PlatformAuthApiKey,
  PlatformAuthApiKeyCreateResponse,
  PlatformAuthApiKeyRevokeResponse,
  PlatformAuthApiKeysResponse,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAdminSessionListCursor,
  PlatformAuthAdminSessionListSummary,
  PlatformAuthOwnSessionsResponse,
  PlatformAuthOtherSessionsRevokeResponse,
  PlatformAuthCreateUserRequest,
  PlatformAuthExternalProviderSummary,
  PlatformAuthExternalLoginStartRequest,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthLoginRequest,
  PlatformAuthLoginResponse,
  PlatformAuthLogoutResponse,
  PlatformAuthMfaStatusResponse,
  PlatformAuthPasskeySummary,
  PlatformAuthPasswordRecoveryQuestionId,
  PlatformAuthPasswordRecoveryQuestionResponse,
  PlatformAuthPasswordRecoveryCodeResponse,
  PlatformAuthRegistrationResponse,
  PlatformAuthPasswordRisk,
  PlatformAuthPasswordRiskReason,
  PlatformAuthPasswordChangeResponse,
  PlatformAuthPasswordResetResponse,
  PlatformAuthPermissionDescriptor,
  PlatformAuthResetPasswordRequest,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountDeleteResponse,
  PlatformAuthServiceAccountResponse,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthServiceAccountStatus,
  PlatformAuthRoleDescriptor,
  PlatformAuthSession,
  PlatformAuthSessionRecord,
  PlatformAuthSessionRevokeResponse,
  PlatformAuthSessionStartResponse,
  PlatformAuthSessionResponse,
  PlatformAuthSessionsResponse,
  PlatformAuthStatusResponse,
  PlatformAuthTotpDisableRequest,
  PlatformAuthTotpDisableResponse,
  PlatformAuthTotpEnableRequest,
  PlatformAuthTotpEnableResponse,
  PlatformAuthTotpSetupResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse,
  PlatformAuthWebAuthnCompleteAuthenticationRequest,
  PlatformAuthWebAuthnRegistrationOptionsResponse,
  PlatformAuthWebAuthnRegistrationVerifyRequest,
  PlatformAuthWebAuthnRegistrationVerifyResponse,
  PlatformAuthWebAuthnCredentialDeleteResponse,
  PlatformAuthWebAuthnStartAuthenticationRequest,
  PlatformAuthUpdateIdentitySourceRequest,
  PlatformAuthUpdateGroupRequest,
  PlatformAuthUpdateServiceAccountRequest,
  PlatformAuthUpdateUserRequest,
  PlatformAuthUser,
  PlatformAuthUserDeleteResponse,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse,
  PlatformAuthUserStatus
} from "#shared/identity";

export type {
  LogicActionBinding,
  LogicBlockDefinition,
  LogicBlockKind,
  LogicBlockRunRecord,
  LogicBlockRunStatus,
  LogicLoopConfiguration,
  LogicDraftDeleteRequest,
  LogicDraftDeleteResponse,
  LogicDraftRecord,
  LogicDraftResponse,
  LogicDraftsResponse,
  LogicDraftStatus,
  LogicDraftUpsertRequest,
  LogicEvalCaseDefinition,
  LogicEvalCaseComparison,
  LogicEvalCaseRunRecord,
  LogicEvalMetricComparison,
  LogicEvalProblemCodeComparison,
  LogicEvalRunComparisonRecord,
  LogicEvalRunComparisonRequest,
  LogicEvalRunComparisonResponse,
  LogicEvalRunRecord,
  LogicEvalRunsResponse,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteRunResponse,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionDeploymentConfiguration,
  LogicFunctionDeploymentEnvironmentVariable,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentResponse,
  LogicFunctionBranchOperationResponse,
  LogicFunctionId,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionMonitoringResponse,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionMonitorsResponse,
  LogicFunctionMonitorUpsertRequest,
  LogicFunctionPreviewRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionResponse,
  LogicFunctionRuntimeConfiguration,
  LogicFunctionRuntimeConfigurationUpdateRequest,
  LogicFunctionRuntimeCapability,
  LogicFunctionSnapshotMode,
  LogicFunctionVersionRecord,
  LogicFunctionVersionsResponse,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicFunctionTelemetrySpanRecord,
  LogicParameterDefinition,
  LogicPublication,
  LogicPublicationSurface,
  LogicProjectBinding,
  LogicRegistryResponse,
  LogicRunProblem,
  LogicRunProblemSeverity,
  LogicRunsResponse,
  LogicRunStatus,
  LogicStructFieldDefinition,
  LogicTokenUsage,
  LogicToolBinding,
  LogicTraceEvent,
  LogicTraceEventKind,
  LogicValueType,
  ProjectLogicDraftResponse,
  ProjectLogicDraftRouteRequest,
  ProjectLogicListResponse
} from "#shared/logic";

export type {
  AipAccessMode,
  AipAccessPolicy,
  AipControlEffectiveSettings,
  AipControlSettings,
  AipControlSettingsResponse,
  AipControlSettingsUpdateRequest,
  AipEmbeddingRequestFormat,
  AipLlmConnectionTestRequest,
  AipLlmConnectionTestResponse,
  AipModelCredentialDeleteResponse,
  AipModelCredentialsResponse,
  AipModelCredentialUpdateRequest,
  AipModelCredentialUpdateResponse,
  AipModelCapability,
  AipProviderConnection,
  AipRegisteredModel,
  AipRegisteredModelKind,
  AipRegisteredModelProvider,
  AipRegisteredModelStatus,
  AipSpeechModelOptions,
  AipSpeechResponseFormat,
  PlatformSecretMetadata,
  PlatformSecretRef,
  PlatformSecretScope
} from "#shared/aip-control";

export type LocalizedText = string | {
  default: string;
  translations?: Record<string, string>;
};

export type SectionNavigationItem = {
  id: SectionId;
  label: string;
  description: string;
  icon: string;
  category?: string;
  order?: number;
};

export type ProductRailNavItem = {
  id: string;
  icon: string;
  label: string;
  description?: string;
  targetSection?: SectionId;
  action?: "assist" | "account";
  groupLabel?: string;
  indented?: boolean;
  placement?: "main" | "bottom";
};

export type GeneratedActionKind = "create" | "modify" | "delete";
export type ActionSubmitterScope = "organization" | "group" | "user";
export type ActionSubmitterPrincipal = {
  scope: ActionSubmitterScope;
  principalId: string;
  label: string;
};

export type OntologyProperty = Omit<SharedOntologyPropertyDefinition, "type"> & {
  type: SharedOntologyPropertyDefinition["type"] | string;
  name?: string;
};

export type RegistryObjectType = Omit<SharedOntologyObjectTypeDefinition, "properties" | "primaryKey" | "displayField"> & {
  name?: string;
  pluralName?: string;
  groups?: string[];
  interfaces?: string[];
  primaryKey?: string;
  displayField?: string;
  lifecycleStates?: string[];
  keyProperties?: string[];
  properties: OntologyProperty[];
  derivedSignals?: string[];
  mappedTools?: string[];
  generatedActionKinds?: GeneratedActionKind[];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ProjectResourceBinding;
  actionSubmission?: {
    scope: ActionSubmitterScope;
    principalId: string;
  };
};

export type LinkType = SharedOntologyLinkDefinition & {
  name?: string;
  status?: string;
};

export type DataSource = SharedOntologyDataSourceDefinition & {
  name?: string;
  coverage?: string[];
  gaps?: string[];
};

export type QueryPattern = SharedOntologyQueryPattern & {
  name?: string;
};

export type SharedProperty = SharedOntologySharedPropertyDefinition & {
  name?: string;
};

export type OntologyGroup = SharedOntologyGroupDefinition & {
  name?: string;
};

export type OntologyInterface = SharedOntologyInterfaceDefinition & {
  name?: string;
};

export type ValueType = SharedOntologyValueTypeDefinition & {
  name?: string;
};

export type OntologyCodeRepository = SharedOntologyCodeRepositoryDefinition & {
  name?: string;
};

export type OntologyRegistryResponse = Omit<SharedOntologyRegistryResponse, "objectTypes" | "links" | "dataSources" | "queryPatterns" | "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCodeRepositories"> & {
  objectTypes: RegistryObjectType[];
  links: LinkType[];
  dataSources: DataSource[];
  queryPatterns: QueryPattern[];
  sharedProperties?: SharedProperty[];
  groups?: OntologyGroup[];
  interfaces?: OntologyInterface[];
  valueTypes?: ValueType[];
  ontologyCodeRepositories?: OntologyCodeRepository[];
};

export type OntologySourceMapping = SharedOntologySourceMappingDefinition;
export type OntologyCatalogHealthIssue = SharedOntologyCatalogHealthIssue;
export type OntologyHealthResponse = SharedOntologyHealthResponse;
export type OntologySourcePromotionResponse = SharedOntologySourcePromotionResponse;
export type OntologyVersionsResponse = SharedOntologyVersionsResponse;
export type OntologyCatalogResponse = Omit<
  SharedOntologyCatalogResponse,
  "canonicalObjectTypes" | "draftObjectTypes" | "draftLinks" | "sourceMappings" | "links" | "healthIssues"
> & {
  canonicalObjectTypes: ObjectType[];
  draftObjectTypes: ObjectType[];
  draftLinks?: LinkType[];
  sourceMappings: OntologySourceMapping[];
  links: LinkType[];
  healthIssues: OntologyCatalogHealthIssue[];
};

export type ActionParameter = Partial<SharedActionParameterDefinition> & {
  id: string;
  label?: string;
  type?: string;
  required?: boolean;
  description?: string;
};

export type ProjectResourceBinding = {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  source?: string;
};

export type ActionType = Omit<SharedActionTypeDefinition, "id" | "parameters"> & {
  id: string;
  name?: string;
  actionKind?: string;
  source?: string;
  writeCapable?: boolean;
  dryRunSupported?: boolean;
  toolboxes?: string[];
  requiredContext?: string[];
  parameters?: ActionParameter[];
  projectBinding?: ProjectResourceBinding;
  localDraft?: boolean;
  editedAt?: string;
  draftId?: string;
  draftStatus?: FoundryConfigDraftStatus;
  validation?: FoundryConfigValidation;
};

export type ActionTypeRegistryResponse = Omit<SharedActionTypeRegistryResponse, "actionTypes"> & {
  actionTypes: ActionType[];
};

export type LogicActionBlockPlacement = {
  parentBlockId: string;
  parentPath: "then" | "else";
};

export type {
  ActionTypeRegistryConfigurationRouteResponse,
  ActionTypeRegistryValidationRouteResponse,
  ActionTypeRouteResponse,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse,
  ActionValidationDetailRouteResponse,
  ActionValidationListRouteResponse
} from "#shared/actions";

export type {
  CodeBranchesResponse,
  CodeAdvancedApprovalPolicy,
  CodeAdvancedApprovalRule,
  CodeApprovalPolicyOperator,
  CodeChecksRunRequest,
  CodeDebugBreakpoint,
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeBranchComparisonResponse,
  CodeBranchDeleteResult,
  CodeBranchResponse,
  CodeBuildResponse,
  CodeBuildExecutionResponse,
  CodeBuildsResponse,
  CodeChangeSummaryResponse,
  CodeChecksResponse,
  CodeCommitResponse,
  CodeCommitsResponse,
  CodeDiffResponse,
  CodeFileResponse,
  CodeFileSaveResult,
  CodeMergeMode,
  CodeNpmDependenciesResponse,
  CodeNpmDependency,
  CodeNpmDependencyInstallRequest,
  CodeNpmDependencyInstallResponse,
  CodePreviewRequest,
  CodeRequiredReviewer,
  CodeProposalMergeResponse,
  CodeProposalResponse,
  CodeProposalsResponse,
  CodeRepositoriesResponse,
  CodeRepositoryResponse,
  CodeRepositoryTemplatesResponse,
  CodeRunChecksResponse,
  CodeTreeResponse,
  CodeTagResponse,
  CodeTagsResponse,
  FoundryCodeBranch,
  FoundryCodeTag,
  FoundryCodeBranchComparison,
  FoundryCodeBranchMergeResult,
  FoundryCodeBuildMetadata,
  FoundryCodeBuildRecord,
  FoundryCodeBuildStatus,
  FoundryCodeChangeFile,
  FoundryCodeChangeSummary,
  FoundryCodeCheck,
  FoundryCodeCheckStatus,
  FoundryCodeCommit,
  FoundryCodeDiagnostic,
  FoundryCodeDiagnosticSeverity,
  FoundryCodeDiff,
  FoundryCodeFile,
  FoundryCodeFileDeleteResult,
  FoundryCodeFileDiscardResult,
  FoundryCodeFileRenameResult,
  FoundryCodeFileSaveResult,
  FoundryCodeFileSearchResult,
  FoundryCodeLineage,
  FoundryCodeLineageEdge,
  FoundryCodeLineageNode,
  FoundryCodeNodeKind,
  FoundryCodePreview,
  FoundryCodeProjectContext,
  FoundryCodeProposal,
  FoundryCodeProposalRecord,
  FoundryCodeRepo,
  FoundryCodeRepositoryCreateResult,
  FoundryCodeRepositoryDeleteResult,
  FoundryCodeRepositoryKind,
  FoundryCodeRepositoryStatus,
  FoundryCodeRepositoryTemplate,
  FoundryCodeRepositoryUpdateResult,
  FoundryCodeTransform,
  FoundryCodeTreeItem,
  FoundryCodeWorkspaceResponse
} from "#shared/code";

export type AssistResponse = AskResponse;

export type AssistMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
  response?: AssistResponse;
  pending?: boolean;
  error?: boolean;
};

export type Scenario = {
  id: string;
  name?: string;
  title?: string;
  status?: string;
  riskLevel?: string;
  writeCapable?: boolean;
  ontology?: {
    primaryObjectType?: string;
    objectTypeIds?: string[];
    linkTypeIds?: string[];
    actionTypeIds?: string[];
  };
  requiredToolboxes?: string[];
  requiredTools?: string[];
  workflow?: string[];
  currentGaps?: string[];
  nextAction?: string;
  gaps?: string[];
  nextActions?: string[];
};

export type FoundryData = {
  runtime: PlatformRuntimeResponse | null;
  health: HealthResponse | null;
  design: AiDesignResponse | null;
  ontology: OntologyRegistryResponse | null;
  ontologyCatalog: OntologyCatalogResponse | null;
  actions: ActionTypeRegistryResponse | null;
  toolboxes: ToolboxResponse | null;
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  dataConnection: SharedDataConnectionRegistryResponse | null;
  logic: LogicRegistryResponse | null;
  aipControl: AipControlSettingsResponse | null;
  applicationRegistry: PlatformApplicationsResponse | null;
  assetGraph: PlatformAssetGraphResponse | null;
};

export type ConfigStatus = "ready" | "partial" | "blocked" | "loading";
export type SectionId = "overview" | "files" | "datasetPreview" | "resourceManagement" | "controlPanel" | "aipLogic" | "agentStudio" | "notepad" | "marketplace" | "dataConnection" | "pipeline" | "modelStudio" | "sqlStudio" | "workflowLineage" | "machinery" | "vertex" | "analysis" | "workshop" | "cad" | "electrical" | "map" | "objectExplorer" | "ontology" | "code" | "developerConsole" | "sources" | "governance";
export type OntologyManagerView =
  | "discover"
  | "history"
  | "unsavedChanges"
  | "resources"
  | "cleanup"
  | "cleanupFlags"
  | "configuration";
export type OntologyResourceCategory = "objectTypes" | "sourceMappings" | "health" | "properties" | "sharedProperties" | "linkTypes" | "actionTypes" | "groups" | "interfaces" | "functions" | "valueTypes" | "ontologyCode";
export type OntologyCreateKind = "objectType" | "linkType" | "actionType" | "sharedProperty" | "group" | "interface" | "function" | "valueType" | "ontologyCode";
export type OntologyActionTypeCreateRequest = {
  kind: "actionType";
  title?: string;
  source?: "aipLogicPublishedFunction" | "createMenu";
  initialObjectTypeId?: string;
  publishedFunction?: {
    functionId: string;
    title: string;
    version: string;
    publishedAt?: string;
    objectTypeIds?: string[];
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
    draftId?: string;
    inputs?: Array<{
      id: string;
      label: string;
      type: string;
      required: boolean;
      structFields?: Array<{
        id: string;
        name: string;
        type: string;
        required?: boolean;
      }>;
    }>;
  };
  returnTo?: {
    section: "aipLogic";
    projectId?: string;
    draftId?: string;
    functionId?: string;
  };
};
export type Selection = { type: string; id: string; payload: unknown; displayId?: string } | null;
export type ThemeMode = "light" | "dark";
export type ObjectType = RegistryObjectType & {
  projectBinding?: ProjectResourceBinding;
  localDraft?: boolean;
  editedAt?: string;
  draftId?: string;
  draftRevision?: number;
  draftStatus?: FoundryConfigDraftStatus;
  validation?: FoundryConfigValidation;
};
export type LocalObjectType = ObjectType;
export type ObjectTypeConfigSaveResult =
  | { status: "saved"; objectType: LocalObjectType }
  | { status: "failed"; message: string }
  | { status: "scopeChanged" };
export type SaveObjectTypeConfig = (
  objectType: ObjectType,
  options?: { retainLocalOnFailure?: boolean }
) => Promise<ObjectTypeConfigSaveResult>;
export type ObjectDetailTab = "config" | "overview" | "properties" | "objectViews" | "actions" | "links" | "interfaces" | "data" | "usage" | "security" | "history";
export type LinkDetailTab = "overview" | "security" | "datasources" | "governance" | "usage";
export type ObjectDetailNavStats = {
  properties: number;
  links: number;
  actions: number;
  dataSources: number;
  objectCount?: number;
  objectCountStatus: "ready" | "indexing" | "stale" | "unavailable";
};
export type FunctionDetailTab =
  | "overview"
  | "observability"
  | "performance"
  | "configuration"
  | "publication";
export type ActionDetailTab =
  | "overview"
  | "rules"
  | "parameters"
  | "userInterface"
  | "capabilities"
  | "security"
  | "automations"
  | "history"
  | "observability"
  | "guardrails"
  | "execution"
  | "metrics"
  | "audit";
export type FoundryConfigDraftAction = "validate" | "review" | "publish" | "reject";
export type ObjectTypeConfigForm = {
  name: string;
  label: string;
  description: string;
  developmentStatus: "" | "promoted" | "active" | "experimental" | "deprecated" | "example";
  deprecationReason?: string;
  deprecationDeadline?: string;
  replacementObjectTypeId?: string;
  displayVisibility: "" | "prominent" | "normal" | "hidden";
  primaryKey: string;
  displayField: string;
  keyProperties: string;
  lifecycleStates: string;
  mappedTools: string;
  derivedSignals: string;
  defaultSelectionPanel: import("#shared/ontology").OntologyObjectSelectionPanel;
  panelObjectView?: import("#shared/ontology").OntologyPanelObjectViewDefinition;
  h3Bindings?: import("#shared/objects").PlatformObjectSpatialH3Binding[];
  radiusPropertyId?: string;
  searchAround?: import("#shared/ontology").OntologyObjectTypeSearchAroundCapability;
};

export type CreateObjectTypeProperty = {
  id: string;
  apiName?: string;
  label?: string;
  type: string;
  arrayItemType?: import("#shared/ontology").OntologyArrayItemType;
  structTypeId?: string;
  structFields?: import("#shared/ontology").OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
  required: boolean;
  sourceField?: string;
  developmentStatus?: "active" | "experimental" | "deprecated" | "example";
  displayVisibility?: "prominent" | "normal" | "hidden";
};

export type ObjectTypeDraftPayload = {
  id: string;
  apiName?: string;
  rid?: string;
  developmentStatus?: "promoted" | "active" | "experimental" | "deprecated" | "example";
  deprecation?: {
    reason: LocalizedText;
    deadline: string;
    replacementObjectTypeId?: string;
  };
  displayVisibility?: "prominent" | "normal" | "hidden";
  name?: string;
  pluralName?: string;
  icon?: string;
  iconColor?: string;
  label?: LocalizedText;
  description?: LocalizedText;
  category?: string;
  groups?: string[];
  interfaces?: string[];
  primaryKey?: string;
  displayField?: string;
  dataSources?: string[];
  lifecycleStates?: string[];
  keyProperties?: string[];
  properties?: Array<{
    id: string;
    apiName?: string;
    rid?: string;
    developmentStatus?: "active" | "experimental" | "deprecated" | "example";
    displayVisibility?: "prominent" | "normal" | "hidden";
    label?: LocalizedText;
    type?: string;
    arrayItemType?: import("#shared/ontology").OntologyArrayItemType;
    structTypeId?: string;
    mediaSourceRid?: string;
    required?: boolean;
    sourceField?: string;
    description?: LocalizedText;
    enumValues?: string[];
    sharedPropertyId?: string;
    valueTypeId?: string;
    renderHints?: import("#shared/ontology").OntologyPropertyRenderHint[];
    valueFormatting?: import("#shared/ontology").OntologyPropertyValueFormatting;
    conditionalFormatting?: import("#shared/ontology").OntologyConditionalFormattingRule[];
    typeClasses?: import("#shared/ontology").OntologyPropertyTypeClass[];
    inlineEditActionTypeId?: string;
  }>;
  timeSeriesProperties?: import("#shared/ontology").OntologyTimeSeriesPropertyDefinition[];
  event?: import("#shared/ontology").OntologyEventMetadataDefinition;
  derivedSignals?: string[];
  tools?: string[];
  mappedTools?: string[];
  sourceBlueprint?: NonNullable<RegistryObjectType["sourceBlueprint"]>;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ProjectResourceBinding;
  generatedActionKinds?: GeneratedActionKind[];
  actionSubmission?: {
    scope: ActionSubmitterScope;
    principalId: string;
  };
  defaultSelectionPanel?: import("#shared/ontology").OntologyObjectSelectionPanel;
  panelObjectView?: import("#shared/ontology").OntologyPanelObjectViewDefinition;
  searchAround?: import("#shared/ontology").OntologyObjectTypeSearchAroundCapability;
  security?: import("#shared/ontology").OntologyObjectSecurityMetadata;
  spatial?: PlatformObjectSpatialProjection;
  coordinateTransforms?: import("#shared/ontology").OntologyCoordinateTransformDefinition[];
};

export type CreateObjectTypeWizardValue = {
  backingMode: "generated" | "existing";
  datasourceId?: string;
  backingDatasetName?: string;
  backingDatasetLocation?: string;
  permissionDatasetLocation?: string;
  name: string;
  pluralName?: string;
  icon?: string;
  iconColor?: string;
  developmentStatus?: "promoted" | "active" | "experimental" | "deprecated" | "example";
  displayVisibility?: "prominent" | "normal" | "hidden";
  groupIds?: string[];
  id: string;
  description: string;
  properties: CreateObjectTypeProperty[];
  primaryKey?: string;
  titleProperty?: string;
  interfaceIds?: string[];
  generatedActionKinds?: GeneratedActionKind[];
  projectBinding?: ProjectResourceBinding;
  actionSubmission?: {
    scope: ActionSubmitterScope;
    principalId: string;
  };
  actionIds: string[];
  incomplete?: boolean;
};

export type FilesTab = "projects" | "files" | "shared" | "trash";
export type FileExplorerRecord = {
  id: string;
  kind: "project" | "repository" | "workspace" | "file" | "shared";
  name: string;
  description?: string;
  role: "owner" | "member" | "viewer";
  lastViewed?: string;
  icon: string;
  section?: SectionId;
  stats?: string[];
  favorite?: boolean;
  localDraft?: boolean;
  payload?: unknown;
};

export type {
  PlatformLongTurnMemoryChunk,
  PlatformLongTurnMemoryDeleteResponse,
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestResponse,
  PlatformLongTurnMemoryProjectFilesIngestRequest,
  PlatformLongTurnMemoryProjectFilesIngestResponse,
  PlatformLongTurnMemoryProjectFilesSkippedFile,
  PlatformLongTurnMemorySearchResponse
} from "#shared/memory";
