function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const actionContractNames = new Set([
  "ActionActorContext",
  "ActionAuthorizationDefinition",
  "ActionEffectDefinition",
  "ActionEffectKind",
  "ActionEvidencePackageValidationSummary",
  "ActionExecutionTarget",
  "ActionExecutionTargetKind",
  "ActionExecutionMode",
  "ActionFreeTextTarget",
  "ActionParameterDefinition",
  "ActionParameterType",
  "ActionSavedObjectSetTarget",
  "ActionTargetValidationField",
  "ActionTargetValidationIssue",
  "ActionTargetValidationResult",
  "ActionTargetValidationSeverity",
  "ActionTypeConfigurationFileStatus",
  "ActionTypeConfigurationStatus",
  "ActionTypeDefinition",
  "ActionTypeId",
  "ActionTypeRegistryConfigurationRouteResponse",
  "ActionTypeRegistryResponse",
  "ActionTypeRegistryValidationRouteResponse",
  "ActionTypeRouteResponse",
  "ActionTypeValidationAuditRecord",
  "ActionTypeValidationCheck",
  "ActionTypeValidationRequest",
  "ActionTypeValidationResponse",
  "ActionValidationDetailRouteResponse",
  "ActionValidationListRouteResponse",
  "ActionValidationPhase",
  "ActionValidationRuleDefinition",
  "DryRunStep",
  "DryRunValidation",
  "WriteDryRunResponse",
  "WriteExecutionRequest",
  "WriteExecutionResponse",
  "WriteOperation",
  "WriteProposalAction",
  "WriteProposalApprovalRequest",
  "WriteProposalRecord",
  "WriteProposalRejectRequest",
  "WriteProposalRequest",
  "WriteProposalDetailResponse",
  "WriteProposalListResponse",
  "WriteProposalResponse",
  "WriteProposalStatus",
  "WriteProposalTransitionResponse"
]);

const ontologyContractNames = new Set([
  "OntologyActionSubmitterOption",
  "OntologyActionSubmitterScope",
  "LocalizedText",
  "OntologyConfigurationFileStatus",
  "OntologyConfigurationStatus",
  "OntologyDataSourceDefinition",
  "OntologyDataSourceKind",
  "OntologyGeneratedActionKind",
  "OntologyGeneratedActionPreview",
  "OntologyGraphSummary",
  "OntologyLinkDefinition",
  "OntologyObjectCategory",
  "OntologyObjectTypeCreationPreviewRequest",
  "OntologyObjectTypeCreationPreviewResponse",
  "OntologyObjectTypeCreationProperty",
  "OntologyObjectTypeDefinition",
  "OntologyObjectTypeId",
  "OntologyPropertyDefinition",
  "OntologyPropertyType",
  "OntologyQueryPattern",
  "OntologyRegistryResponse"
]);

const contentContractNames = new Set([
  "DocumentContentBatchJobRecord",
  "DocumentContentBatchJobStatus",
  "DocumentContentBatchJobsResponse",
  "DocumentContentBatchPlanItem",
  "DocumentContentBatchRequest",
  "DocumentContentBatchResponse",
  "DocumentContentCandidate",
  "DocumentContentExtractRequest",
  "DocumentContentExtractResponse",
  "DocumentContentExtractionMethod",
  "DocumentContentExtractionOrder",
  "DocumentContentExtractionStatus",
  "DocumentContentIndexResponse",
  "DocumentContentIndexSummary",
  "DocumentContentRecord",
  "DocumentContentSearchHit",
  "DocumentContentSearchResponse"
]);

const dataConnectionContractNames = new Set([
  "DataConnectionAgent",
  "DataConnectionConfigurationFileStatus",
  "DataConnectionConfigurationStatus",
  "DataConnectionHealth",
  "DataConnectionRegistryResponse",
  "DataConnectionRuntime",
  "DataConnectionSchemaField",
  "DataConnectionSource",
  "DataConnectionSourceHealthEvidence",
  "DataConnectionSourceHealthRecord",
  "DataConnectionSourceHealthRecordsResponse",
  "DataConnectionSourceInstance",
  "DataConnectionSourceInstancesResponse",
  "DataConnectionSourceKind",
  "DataConnectionSourcePreviewRequest",
  "DataConnectionSourcePreviewResponse",
  "DataConnectionSourceSchemaResponse",
  "DataConnectionStatus",
  "DataConnectionSync",
  "DataConnectionSyncMode",
  "DataConnectionSyncRunRecord",
  "DataConnectionSyncRunRequest",
  "DataConnectionSyncRunResponse",
  "DataConnectionSyncRunsResponse",
  "DataConnectionSyncSnapshot",
  "DataConnectionSyncSnapshotsResponse",
  "DataConnectionSyncRunStatus",
  "DataConnectionWebhook",
  "DataConnectionWebhookDirection"
]);

const objectContractNames = new Set([
  "PlatformObjectLinkTraversalRequest",
  "PlatformObjectLinkTraversalResponse",
  "PlatformObjectProviderLineage",
  "PlatformObjectProviderLinkMetadata",
  "PlatformObjectProviderMetadata",
  "PlatformObjectProviderMode",
  "PlatformObjectProviderRegistryResponse",
  "PlatformObjectProperties",
  "PlatformObjectQueryRequest",
  "PlatformObjectQueryResponse",
  "PlatformObjectRecord",
  "PlatformObjectRecordResponse",
  "PlatformObjectSetAccessDecision",
  "PlatformObjectSetAccessMode",
  "PlatformObjectSetAccessRequest",
  "PlatformObjectSetLineage",
  "PlatformObjectSetPolicyDescriptor",
  "PlatformObjectSetPolicyRegistryResponse",
  "PlatformObjectSetPolicyResponse",
  "PlatformObjectSetPolicySaveRequest",
  "PlatformObjectSetPolicyStatus",
  "PlatformObjectSetPrincipal",
  "PlatformObjectSetQueryResponse",
  "PlatformObjectSetSaveRequest",
  "PlatformObjectSourceReference",
  "PlatformObjectTraversalDirection",
  "PlatformSavedObjectSetListResponse",
  "PlatformSavedObjectSetRecord",
  "PlatformSavedObjectSetResponse"
]);

const analysisContractNames = new Set([
  "AnalysisObjectMetric",
  "AnalysisObjectSetReference",
  "AnalysisRelationshipMetric",
  "AnalysisScenarioMetric",
  "AnalysisWorkspaceResponse",
  "AnalysisWorkspaceSummary"
]);

const pipelineContractNames = new Set([
  "PipelineGraphEdge",
  "PipelineGraphJoinDraft",
  "PipelineGraphJoinTransform",
  "PipelineGraphNode",
  "PipelineGraphNodePayload",
  "PipelineGraphOutputPayload",
  "PipelineGraphRequest",
  "PipelineGraphResponse",
  "PipelineJoinPreviewRequest",
  "PipelinePreviewColumn",
  "PipelinePreviewInputSide",
  "PipelinePreviewNodeKind",
  "PipelinePreviewRequest",
  "PipelinePreviewResponse"
]);

const workflowLineageContractNames = new Set([
  "WorkflowLineageBranchResource",
  "WorkflowLineageBranchState",
  "WorkflowLineageEdge",
  "WorkflowLineageHistoryItem",
  "WorkflowLineageNode",
  "WorkflowLineageNodeKind",
  "WorkflowLineageRelationshipDeleteRequest",
  "WorkflowLineageRelationshipHistoryEventType",
  "WorkflowLineageRelationshipHistoryItem",
  "WorkflowLineageRelationshipHistoryResponse",
  "WorkflowLineageRelationshipMutation",
  "WorkflowLineageRelationshipQuery",
  "WorkflowLineageRelationshipQueryRecord",
  "WorkflowLineageRelationshipRecord",
  "WorkflowLineageRelationshipSaveRequest",
  "WorkflowLineageRelationships",
  "WorkflowLineageRelationshipsResponse",
  "WorkflowLineageRelationshipState",
  "WorkflowLineageResponse",
  "WorkflowLineageSettings",
  "WorkflowLineageSettingsResponse",
  "WorkflowLineageSettingsSaveRequest",
  "WorkflowLineageStatus"
]);

const workshopBindingContractNames = new Set([
  "WORKSHOP_DEFAULT_CANVAS_SECTIONS",
  "WORKSHOP_DRAFT_SCHEMA_VERSION",
  "WORKSHOP_WIDGET_KINDS",
  "WorkshopActionBinding",
  "WorkshopActionBindingRole",
  "WorkshopBindingConfidence",
  "WorkshopBindingsResponse",
  "WorkshopCanvasSection",
  "WorkshopCanvasSectionId",
  "WorkshopCanvasSectionLabelToken",
  "WorkshopDraftListResponse",
  "WorkshopDraftLoadResponse",
  "WorkshopDraftPayload",
  "WorkshopDraftPayloadNormalizationOptions",
  "WorkshopDraftPublishedResponse",
  "WorkshopDraftPublishErrorResponse",
  "WorkshopDraftPublishRequest",
  "WorkshopDraftPublishResponse",
  "WorkshopDraftRecord",
  "WorkshopDraftSaveRequest",
  "WorkshopDraftSaveResponse",
  "WorkshopLayoutDirection",
  "WorkshopObjectBinding",
  "WorkshopObjectSetVariable",
  "WorkshopPlacedWidget",
  "WorkshopPublishedAppRecord",
  "WorkshopPublishedAppCounts",
  "WorkshopPublishedAppDetail",
  "WorkshopPublishedAppListResponse",
  "WorkshopPublishedAppReference",
  "WorkshopPublishedAppReferenceKind",
  "WorkshopPublishedAppReferences",
  "WorkshopPublishedAppResponse",
  "WorkshopPublishedAppsResponse",
  "WorkshopPublishedAppStatus",
  "WorkshopPublishedAppSummary",
  "WorkshopPublishValidationField",
  "WorkshopPublishValidationIssue",
  "WorkshopPublishValidationResult",
  "WorkshopPublishValidationSeverity",
  "WorkshopToolboxBinding",
  "WorkshopToolboxBindingSource",
  "WorkshopWidgetKind",
  "isWorkshopWidgetKind",
  "normalizeWorkshopDraftPayload"
]);

const agentContractNames = new Set([
  "PlatformAgentAppReference",
  "PlatformAgentAppReferenceKind",
  "PlatformAgentAppReferences",
  "PlatformAgentApplicationVariable",
  "PlatformAgentCreateRequest",
  "PlatformAgentDraftRecord",
  "PlatformAgentDraftResponse",
  "PlatformAgentDraftUpdateRequest",
  "PlatformAgentGovernanceSettings",
  "PlatformAgentHarnessAssertionResult",
  "PlatformAgentHarnessCase",
  "PlatformAgentHarnessCaseResult",
  "PlatformAgentHarnessExpectation",
  "PlatformAgentHarnessRunRecord",
  "PlatformAgentHarnessRunRequest",
  "PlatformAgentHarnessRunResponse",
  "PlatformAgentHarnessRunsResponse",
  "PlatformAgentHarnessSuiteRecord",
  "PlatformAgentHarnessSuiteResponse",
  "PlatformAgentHarnessSuitesResponse",
  "PlatformAgentHarnessSuiteUpsertRequest",
  "PlatformAgentJobCancelRequest",
  "PlatformAgentJobEnqueueRequest",
  "PlatformAgentJobExecutionResponse",
  "PlatformAgentJobProgress",
  "PlatformAgentJobProgressStage",
  "PlatformAgentJobProgressStep",
  "PlatformAgentJobProgressStepStatus",
  "PlatformAgentJobRecord",
  "PlatformAgentJobResponse",
  "PlatformAgentJobsDiagnostics",
  "PlatformAgentJobsResponse",
  "PlatformAgentJobStatus",
  "PlatformAgentJobType",
  "PlatformAgentListResponse",
  "PlatformAgentProviderUsageAlertRecord",
  "PlatformAgentProviderUsageAlertSummary",
  "PlatformAgentProviderUsageAlertsResponse",
  "PlatformAgentProviderUsagePressure",
  "PlatformAgentProviderUsageSnapshotResponse",
  "PlatformAgentProviderUsageWindowReason",
  "PlatformAgentProviderUsageWindowSnapshot",
  "PlatformAgentPublishedAppCounts",
  "PlatformAgentPublishedAppResponse",
  "PlatformAgentPublishedAppsResponse",
  "PlatformAgentPublishedAppSummary",
  "PlatformAgentPublishRequest",
  "PlatformAgentRuntimeBudget",
  "PlatformAgentRuntimeBudgetPolicy",
  "PlatformAgentRuntimeBudgetPolicyRecord",
  "PlatformAgentRuntimeBudgetPolicyResponse",
  "PlatformAgentRuntimeBudgetPolicyUpsertRequest",
  "PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary",
  "PlatformAgentRunFeedbackRequest",
  "PlatformAgentRunFeedbackResponse",
  "PlatformAgentRunRequest",
  "PlatformAgentRunResponse",
  "PlatformAgentRunsResponse",
  "PlatformAgentStatus",
  "PlatformAgentTestRunRequest",
  "PlatformAgentTestRunResponse",
  "PlatformAgentTypeId",
  "PlatformAgentValidationField",
  "PlatformAgentValidationIssue",
  "PlatformAgentValidationResult",
  "PlatformAgentValidationSeverity",
  "PlatformAgentVariableKind"
]);

const applicationContractNames = new Set([
  "PlatformApplicationAssetReference",
  "PlatformApplicationCounts",
  "PlatformApplicationDependency",
  "PlatformApplicationDependencyKind",
  "PlatformApplicationDependencySource",
  "PlatformApplicationDetail",
  "PlatformApplicationProducer",
  "PlatformApplicationReferenceKind",
  "PlatformApplicationReferences",
  "PlatformApplicationResponse",
  "PlatformApplicationsResponse",
  "PlatformApplicationSelectionType",
  "PlatformApplicationStatus",
  "PlatformApplicationSummary",
  "PlatformApplicationVersionRef"
]);

const identityContractNames = new Set([
  "PlatformAuthBootstrapRequest",
  "PlatformAuthChangePasswordRequest",
  "PlatformAuthCreateUserRequest",
  "PlatformAuthCredentialSource",
  "PlatformAuthLoginRequest",
  "PlatformAuthLoginResponse",
  "PlatformAuthLogoutResponse",
  "PlatformAuthPasswordChangeResponse",
  "PlatformAuthSession",
  "PlatformAuthSessionStartResponse",
  "PlatformAuthSessionResponse",
  "PlatformAuthStatusResponse",
  "PlatformAuthUpdateUserRequest",
  "PlatformAuthUser",
  "PlatformAuthUserResponse",
  "PlatformAuthUsersResponse",
  "PlatformAuthUserStatus",
  "PlatformIdentityCredentialSource",
  "PlatformIdentityProviderMode",
  "PlatformIdentitySessionDescriptor",
  "PlatformIdentitySessionTokenFormat",
  "PlatformIdentityStatusResponse",
  "PlatformPrincipal",
  "PlatformPrincipalResolutionInput",
  "PlatformPrincipalResponse",
  "PlatformPrincipalSource"
]);

const assetGraphContractNames = new Set([
  "PlatformAssetImpactItem",
  "PlatformAssetImpactRequest",
  "PlatformAssetImpactResponse",
  "PlatformAssetImpactSeverity",
  "PlatformAssetEdgeKind",
  "PlatformAssetEdgeKindDescriptor",
  "PlatformAssetGraphEdge",
  "PlatformAssetGraphLineageNode",
  "PlatformAssetGraphLineageRequest",
  "PlatformAssetGraphLineageResponse",
  "PlatformAssetGraphQueryRequest",
  "PlatformAssetGraphQueryResponse",
  "PlatformAssetGraphQueryScope",
  "PlatformAssetGraphNode",
  "PlatformAssetGraphPersistenceProvenance",
  "PlatformAssetGraphPersistenceState",
  "PlatformAssetGraphResponse",
  "PlatformAssetGraphSchemaResponse",
  "PlatformAssetGraphSource",
  "PlatformAssetGraphSummary",
  "PlatformAssetGraphTraversalDirection",
  "PlatformAssetGraphTraversalNodeDirection",
  "PlatformAssetGraphValidationIssue",
  "PlatformAssetGraphValidationResult",
  "PlatformAssetGraphVisibilityLevel",
  "PlatformAssetGraphVisibilityMode",
  "PlatformAssetGraphVisibilityRequest",
  "PlatformAssetGraphVisibilitySummary",
  "PlatformAssetGraphPrincipal",
  "PlatformAssetKindDescriptor",
  "PlatformAssetOntologyLayer",
  "PlatformAssetKind"
]);

const evidenceContractNames = new Set([
  "SearchResultKind",
  "SearchResult",
  "HybridSearchResponse",
  "EvidenceConfidence",
  "AgentEvidenceReference",
  "AgentEvidenceFact",
  "AgentEvidenceGap",
  "AgentEvidenceAffectedObjectKind",
  "AgentEvidenceAffectedObject",
  "AgentEvidencePackage"
]);

const memoryContractNames = new Set([
  "PlatformMemoryApprovalRequest",
  "PlatformMemoryConfidence",
  "PlatformMemoryEntry",
  "PlatformMemoryProposalApprovalResponse",
  "PlatformMemoryProposalCreateResponse",
  "PlatformMemoryProposalCursor",
  "PlatformMemoryProposalRecord",
  "PlatformMemoryProposalRejectResponse",
  "PlatformMemoryProposalRequest",
  "PlatformMemoryProposalResponse",
  "PlatformMemoryProposalsResponse",
  "PlatformMemoryProposalStatus",
  "PlatformMemoryRejectRequest",
  "PlatformMemoryScope",
  "PlatformMemorySearchResponse",
  "PlatformMemorySearchResult",
  "PlatformMemorySkillCursor",
  "PlatformMemorySkillDescriptor",
  "PlatformMemorySkillRecord",
  "PlatformMemorySkillResponse",
  "PlatformMemorySkillsResponse",
  "PlatformMemorySnapshot",
  "PlatformMemorySource",
  "PlatformMemorySourceType",
  "PlatformMemoryStatus",
  "PlatformMemoryStore"
]);

const aiContractNames = new Set([
  "AiDesignLayer",
  "AiDesignResponse",
  "AiReadinessStatus",
  "AiScenario",
  "AiScenarioOntologyBinding",
  "AiScenarioResponse",
  "AiScenariosResponse",
  "AiScenarioRunExecutionTarget",
  "AiScenarioRunExecutionTargetKind",
  "AiScenarioRunFreeTextTarget",
  "AiScenarioRunOntologyTrace",
  "AiScenarioRunRecord",
  "AiScenarioRunRecordResponse",
  "AiScenarioRunRequest",
  "AiScenarioRunResponse",
  "AiScenarioRunsResponse",
  "AiScenarioRunSavedObjectPreview",
  "AiScenarioRunSavedObjectSetTarget",
  "AiScenarioRunStatus",
  "AiScenarioRunStep",
  "AiScenarioRunStepOntologyTrace",
  "AiScenarioRunStepStatus",
  "AiScenarioRunTargetValidationField",
  "AiScenarioRunTargetValidationIssue",
  "AiScenarioRunTargetValidationResult",
  "AiScenarioRunTargetValidationSeverity"
]);

const splitPlatformRuntimeContractNames = new Set([
  "PlatformRuntime",
  "PlatformRuntimeMetadata",
  "PlatformRuntimePresetDescriptor",
  "PlatformRuntimePresetSummary",
  "PlatformRuntimeAssetPack",
  "PlatformRuntimeHomeAction",
  "PlatformRuntimeLocalizedText",
  "PlatformRuntimeNavigationAsset",
  "PlatformRuntimeScenarioAsset",
  "PlatformRuntimeToolModule",
  "PlatformRuntimeCapabilityCategory",
  "PlatformRuntimeCapabilityDescriptor",
  "PlatformRuntimeCapabilityRegistry",
  "PlatformRuntimeCapabilityServiceKey",
  "PlatformActionService",
  "PlatformAnalysisService",
  "PlatformAiService",
  "PlatformAssistantService",
  "PlatformCodeBuildService",
  "PlatformCodeService",
  "PlatformDataConnectionService",
  "PlatformDocumentContentService",
  "PlatformFoundryCodeService",
  "PlatformFoundryConfigService",
  "PlatformIdentityService",
  "PlatformLogicService",
  "PlatformMarketplaceService",
  "PlatformMemoryService",
  "PlatformObjectLinkTraversalRequest",
  "PlatformObjectLinkTraversalResponse",
  "PlatformObjectProperties",
  "PlatformObjectQueryRequest",
  "PlatformObjectQueryResponse",
  "PlatformObjectRecord",
  "PlatformObjectRecordResponse",
  "PlatformObjectService",
  "PlatformObjectSetQueryResponse",
  "PlatformObjectSourceReference",
  "PlatformObjectTraversalDirection",
  "PlatformOntologyService",
  "PlatformRuntimeServices",
  "PlatformSearchKind",
  "PlatformSystemService",
  "PlatformToolboxTools",
  "PlatformToolRun",
  "PlatformToolService",
  "PlatformWriteDryRunService",
  "PlatformWriteExecutionService",
  "PlatformWriteProposalService",
  "PlatformWorkshopService"
]);

const workshopRuntimeHelperNames = new Set([
  "isWorkshopWidgetKind",
  "normalizeWorkshopDraftPayload"
]);

export function checkSharedCore(file, text, errors) {
  if (file !== "packages/shared/src/index.ts") return;
  const patterns = [
    "windchill_wrs",
    "simulatedWindchillRoute",
    "windchillWriteExecuted"
  ];
  for (const pattern of patterns) {
    if (text.includes(pattern)) {
      warnings.push(`${file}: shared core still contains compatibility/domain-specific token '${pattern}'`);
    }
  }
}

function importedNamesFromShared(text) {
  const names = [];
  const patterns = [
    /\bimport\s+type\s+\{([^;]*?)\}\s+from\s+["']#shared["']/g,
    /\bimport\s+\{([^;]*?)\}\s+from\s+["']#shared["']/g
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      for (const rawName of match[1].split(",")) {
        const name = rawName
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (name) names.push(name);
      }
    }
  }
  return names;
}

function importedNamesFromPlatformRuntimeFacade(text) {
  const names = [];
  const patterns = [
    /\bimport\s+type\s+\{([^;]*?)\}\s+from\s+["'][^"']*platform_runtime\.js["']/g,
    /\bimport\s+\{([^;]*?)\}\s+from\s+["'][^"']*platform_runtime\.js["']/g
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      for (const rawName of match[1].split(",")) {
        const name = rawName
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (name) names.push(name);
      }
    }
  }
  return names;
}

export function checkSharedCompatibilityContractImports(file, text, errors) {
  if (file === "packages/shared/src/index.ts") return;
  for (const name of importedNamesFromShared(text)) {
    if (actionContractNames.has(name)) {
      errors.push(`${file}: action/governance contract '${name}' must be imported from '#shared/actions', not '#shared'`);
    }
    if (ontologyContractNames.has(name)) {
      errors.push(`${file}: ontology contract '${name}' must be imported from '#shared/ontology', not '#shared'`);
    }
    if (contentContractNames.has(name)) {
      errors.push(`${file}: document-content contract '${name}' must be imported from '#shared/content', not '#shared'`);
    }
    if (dataConnectionContractNames.has(name)) {
      errors.push(`${file}: data-connection contract '${name}' must be imported from '#shared/data-connection', not '#shared'`);
    }
    if (objectContractNames.has(name)) {
      errors.push(`${file}: object service contract '${name}' must be imported from '#shared/objects', not '#shared'`);
    }
    if (analysisContractNames.has(name)) {
      errors.push(`${file}: analysis contract '${name}' must be imported from '#shared/analysis', not '#shared'`);
    }
    if (pipelineContractNames.has(name)) {
      errors.push(`${file}: pipeline contract '${name}' must be imported from '#shared/pipeline', not '#shared'`);
    }
    if (workflowLineageContractNames.has(name)) {
      errors.push(`${file}: workflow-lineage contract '${name}' must be imported from '#shared/workflow-lineage', not '#shared'`);
    }
    if (workshopBindingContractNames.has(name)) {
      if (workshopRuntimeHelperNames.has(name) && file.startsWith("apps/api/src/")) continue;
      errors.push(`${file}: workshop contract '${name}' must be imported from '#shared/workshop', not '#shared'`);
    }
    if (agentContractNames.has(name)) {
      errors.push(`${file}: Agent Studio contract '${name}' must be imported from '#shared/agents', not '#shared'`);
    }
    if (applicationContractNames.has(name)) {
      errors.push(`${file}: application registry contract '${name}' must be imported from '#shared/applications', not '#shared'`);
    }
    if (identityContractNames.has(name)) {
      errors.push(`${file}: identity contract '${name}' must be imported from '#shared/identity', not '#shared'`);
    }
    if (assetGraphContractNames.has(name)) {
      errors.push(`${file}: platform asset graph contract '${name}' must be imported from '#shared/asset-graph', not '#shared'`);
    }
    if (evidenceContractNames.has(name)) {
      errors.push(`${file}: evidence/search contract '${name}' must be imported from '#shared/evidence', not '#shared'`);
    }
    if (memoryContractNames.has(name)) {
      errors.push(`${file}: memory contract '${name}' must be imported from '#shared/memory', not '#shared'`);
    }
    if (aiContractNames.has(name)) {
      errors.push(`${file}: AI contract '${name}' must be imported from '#shared/ai', not '#shared'`);
    }
  }
}

export function checkPlatformRuntimeSplitContractImports(file, text, errors) {
  if (!file.startsWith("apps/api/src/")) return;
  if (file === "apps/api/src/core/runtime/platform_runtime.ts") return;
  for (const name of importedNamesFromPlatformRuntimeFacade(text)) {
    if (splitPlatformRuntimeContractNames.has(name)) {
      errors.push(`${file}: '${name}' must be imported from its platform_runtime_* owner file, not the compatibility facade`);
    }
  }
}
