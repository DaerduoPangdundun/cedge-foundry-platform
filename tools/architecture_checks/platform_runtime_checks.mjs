function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

export function checkPlatformRuntimeContractSplit(file, text, errors) {
  if (file !== "apps/api/src/core/runtime/platform_runtime.ts") return;
  const source = sourceWithoutComments(text);
  const requiredFacades = [
    "./platform_runtime_core.js",
    "./platform_runtime_metadata.js",
    "./platform_runtime_capabilities.js",
    "../plugins/platform_plugins.js",
    "./platform_runtime_services.js"
  ];
  for (const specifier of requiredFacades) {
    if (!source.includes(`from "${specifier}"`)) {
      errors.push(`${file}: platform runtime facade must re-export ${specifier}`);
    }
  }
  const forbiddenLocalContracts = [
    "export interface PlatformRuntime",
    "export interface PlatformRuntimeMetadata",
    "export interface PlatformRuntimePresetDescriptor",
    "export interface PlatformRuntimePresetSummary",
    "export interface PlatformRuntimeNavigationAsset",
    "export interface PlatformRuntimeCapabilityDescriptor",
    "export interface PlatformPluginDescriptor",
    "export interface PlatformSystemService",
    "export interface PlatformRuntimeServices"
  ];
  for (const contract of forbiddenLocalContracts) {
    if (source.includes(contract)) {
      errors.push(`${file}: ${contract.replace("export interface ", "")} belongs in a split platform_runtime_* contract file`);
    }
  }
}

export function checkPlatformRuntimeHasNoPresetRoutes(file, text, errors) {
  if (file !== "apps/api/src/core/runtime/platform_runtime_core.ts") return;
  const source = sourceWithoutComments(text);
  if (source.includes("handlePresetRoute")) {
    errors.push(`${file}: PlatformRuntime must not expose preset route hooks; plugins contribute source routes`);
  }
}

export function checkSharedRuntimeApiContract(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/runtime.ts") {
    for (const token of [
      "PlatformRuntimeResponse",
      "HealthResponse",
      "RuntimeCapabilitiesResponse",
      "RuntimePresetsResponse",
      "RuntimePluginsResponse",
      "RuntimeBusinessCapabilityValidationResponse",
      "RuntimeNavigationAsset",
      "RuntimeCapabilityDescriptor",
      "PlatformSystemSummaryResponse",
      "PlatformSystemSessionsResponse",
      "PlatformSearchResponse",
      "PlatformSearchDiagnosticsResponse",
      "businessCapabilityValidation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared runtime contract must own /api/runtime response DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_core.ts") {
    if (!source.includes("#shared/runtime") || !source.includes("extends Omit<PlatformRuntimeResponse")) {
      errors.push(`${file}: PlatformRuntimeMetadata must derive its public response surface from #shared/runtime`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (!source.includes("#shared/runtime") || !source.includes("health(): HealthResponse")) {
      errors.push(`${file}: PlatformSystemService.health must return the shared HealthResponse contract`);
    }
    if (!source.includes("#shared/ai")) {
      errors.push(`${file}: PlatformAiService must use the shared AI contract module`);
    }
    if (!source.includes("#shared/memory")) {
      errors.push(`${file}: PlatformMemoryService must use the shared memory contract module`);
    }
    for (const token of [
      "summary(): PlatformSystemSummaryResponse | Promise<PlatformSystemSummaryResponse>",
      "search(",
      "): PlatformSearchResponse | Promise<PlatformSearchResponse>",
      "searchDiagnostics(",
      "): PlatformSearchDiagnosticsResponse | Promise<PlatformSearchDiagnosticsResponse>",
      "listSkillsPage(options: { limit: number; cursor?: PlatformMemorySkillCursor } & PlatformTenantScope): Promise<PlatformMemorySkillsResponse>",
      "createProposal(request: PlatformMemoryProposalRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalCreateResponse>",
      "approveProposal(proposalId: string, request: PlatformMemoryApprovalRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalApprovalResponse>",
      "rejectProposal(proposalId: string, request: PlatformMemoryRejectRequest, tenant?: PlatformTenantScope): Promise<PlatformMemoryProposalRejectResponse>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform runtime services must expose shared response type ${token}`);
      }
    }
    if (source.includes("health(): Record<string, unknown>")) {
      errors.push(`${file}: PlatformSystemService.health must not use an untyped Record response`);
    }
    for (const token of [
      "summary(): unknown",
      "search(query: string, limit: number, kind?: PlatformSearchKind): unknown",
      "searchDiagnostics(query: string, limit: number, kind?: PlatformSearchKind): unknown",
      "createProposal(request: PlatformMemoryProposalRequest): Promise<unknown>",
      "approveProposal(proposalId: string, request: PlatformMemoryApprovalRequest): Promise<unknown>",
      "rejectProposal(proposalId: string, request: PlatformMemoryRejectRequest): Promise<unknown>"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: platform runtime services must not expose untyped responses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/system.ts") {
    for (const token of [
      "#shared/runtime",
      "PlatformSystemSummaryResponse",
      "PlatformSystemSessionsResponse",
      "PlatformSearchResponse",
      "PlatformSearchDiagnosticsResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: system routes must type summary/search API responses with shared runtime contracts (${token})`);
      }
    }
    if (source.includes("sendJson(response, { sessions:")) {
      errors.push(`${file}: system routes must not send anonymous successful session responses inline`);
    }
  }
  if (file === "apps/api/src/routes/ai.ts") {
    for (const token of [
      "#shared/ai",
      "AiScenarioRunsResponse",
      "AiScenarioRunRecordResponse",
      "AiScenarioRunRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AI routes must type scenario-run API requests and responses with shared AI contracts (${token})`);
      }
    }
    for (const token of [
      "sendJson(response, { runs:",
      "sendJson(response, { run:"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AI routes must not send anonymous successful scenario-run responses inline (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/runtime.ts") {
    for (const token of [
      "#shared/runtime",
      "PlatformRuntimeResponse",
      "RuntimePresetsResponse",
      "RuntimePluginsResponse",
      "RuntimeCapabilitiesResponse",
      "RuntimeBusinessCapabilityValidationResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime routes must type /api/runtime responses with shared runtime contract ${token}`);
      }
    }
    for (const token of [
      "sendJson(response, await context.runtime.metadata())",
      "sendJson(response, {\\n      ok: true",
      "sendJson(response, {\\n      ok: validation.ok"
    ]) {
      if (source.includes(token.replaceAll("\\n", "\n"))) {
        errors.push(`${file}: runtime routes must not send anonymous successful runtime responses inline (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/memory_long_turn_routes.ts") {
    for (const token of [
      "#shared/memory",
      "PlatformLongTurnMemoryProjectFilesIngestRequest",
      "PlatformLongTurnMemoryProjectFilesIngestResponse",
      "PlatformLongTurnMemoryIngestRequest",
      "PlatformLongTurnMemoryIngestJobReplayRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: long-turn memory routes must type memory API requests and responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/memory_governance_routes.ts") {
    for (const token of [
      "#shared/memory",
      "PlatformMemorySkillsResponse",
      "PlatformMemorySkillResponse",
      "PlatformMemoryProposalsResponse",
      "memory.listSkillsPage({",
      "memorySkillCursorFromUrl(url)",
      "cursorName",
      "memory.listProposalsPage({",
      "memoryProposalCursorFromUrl(url)",
      "cursorCreatedAt",
      "cursorProposalId",
      "PlatformMemoryProposalResponse",
      "PlatformMemoryProposalRequest",
      "PlatformMemoryApprovalRequest",
      "PlatformMemoryRejectRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: memory governance routes must type memory API requests and responses with shared contracts (${token})`);
      }
    }
    for (const token of [
      "sendJson(response, { skills:",
      "sendJson(response, { skill:",
      "sendJson(response, { proposals:",
      "sendJson(response, { proposal:"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: memory routes must not send anonymous successful memory responses inline (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/index.ts") {
    for (const token of ["ToolboxListResponse", "ToolboxResponse", "ToolboxToolsResponse", "ToolDescriptorResponse"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared tool runtime contract must define ${token}`);
      }
    }
    for (const token of [
      "PlatformMemoryProposalCreateResponse",
      "PlatformMemoryProposalApprovalResponse",
      "PlatformMemoryProposalRejectResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared root barrel must re-export ${token}`);
      }
    }
  }
  if (file === "packages/shared/src/memory.ts") {
    for (const token of [
      "PlatformMemorySnapshot",
      "PlatformMemorySearchResponse",
      "PlatformMemorySkillCursor",
      "PlatformMemorySkillsResponse",
      "PlatformMemorySkillResponse",
      "PlatformMemoryProposalsResponse",
      "PlatformMemoryProposalResponse",
      "PlatformMemoryProposalCreateResponse",
      "PlatformMemoryProposalApprovalResponse",
      "PlatformMemoryProposalRejectResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared memory contract must own memory API DTO ${token}`);
      }
    }
  }
  if (file === "packages/shared/src/ai.ts") {
    for (const token of [
      "AiDesignResponse",
      "AiScenariosResponse",
      "AiScenarioResponse",
      "AiScenarioRunRequest",
      "AiScenarioRunsResponse",
      "AiScenarioRunRecordResponse",
      "AiScenarioRunResponse",
      "AiScenarioRunTargetValidationResult"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared AI contract must own AI API DTO ${token}`);
      }
    }
  }
  if (file === "packages/shared/src/marketplace.ts") {
    for (const token of [
      "MarketplaceCatalogResponse",
      "MarketplaceStoresResponse",
      "MarketplaceProductsResponse",
      "MarketplaceProductResponse",
      "MarketplaceInstallationsResponse",
      "MarketplaceInstallationResponse",
      "MarketplaceInstallRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared marketplace contract must own marketplace API DTOs (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/foundry_config.ts") {
    for (const token of [
      "FoundryConfigWorkspaceResponse",
      "FoundryConfigDraftRecord",
      "FoundryConfigDraftResponse",
      "FoundryConfigDraftsResponse",
      "FoundryConfigDraftValidationResponse",
      "FoundryConfigOntologyOverlayBundle",
      "FoundryConfigOntologyOverlayImportPreview",
      "FoundryConfigOntologyOverlayApprovalResponse",
      "FoundryConfigOntologyOverlayApprovalsResponse",
      "FoundryConfigOntologyOverlayImportResult",
      "FoundryConfigOntologyProjectionRebuildResult",
      "FoundryConfigObjectTypeDeletePreflightResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared foundry config contract must own foundry config API DTOs (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/code.ts") {
    for (const token of [
      "CodeWorkspace",
      "CodeRepository",
      "CodeBuildResponse",
      "CodeRunChecksResponse",
      "CodeProposalCreateRequest",
      "FoundryCodeWorkspaceResponse",
      "FoundryCodeRepo",
      "FoundryCodeBuildRecord",
      "FoundryCodeProposal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared code contract must own code/foundry-code API DTOs (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/ontology.ts") {
    for (const token of [
      "OntologyOverlayRefreshResult",
      "OntologyConfigurationRouteResponse",
      "OntologyValidationRouteResponse",
      "OntologyObjectTypesRouteResponse",
      "OntologyObjectTypeRouteResponse",
      "OntologyLinksRouteResponse",
      "OntologyObjectTypeCreationPreviewRequest",
      "OntologyObjectTypeCreationPreviewResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared ontology contract must own ontology API DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/code/core/domain.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: code domain public DTOs must be re-exported from #shared/code`);
    }
    for (const token of [
      "export interface CodeWorkspace",
      "export interface CodeRepository",
      "export interface CodeBuildRecord",
      "export type CodeRepositoryKind"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: code domain must not duplicate shared public DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/api/src/code/core/foundry_code_model.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: foundry code model public DTOs must be re-exported from #shared/code`);
    }
    for (const token of ["activeStorageDir", "codeRoot(", "reposRoot(", "repoRoot("]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry code model must not expose local repository storage roots after the PostgreSQL repository move (${token})`);
      }
    }
    for (const token of [
      "export interface FoundryCodeRepo",
      "export interface FoundryCodeBuildRecord",
      "export interface FoundryCodeChangeSummary",
      "export interface FoundryCodeProposalRecord",
      "export type FoundryCodeBuildStatus"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry code model must not duplicate shared public DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config_types.ts") {
    if (!source.includes("#shared/foundry-config")) {
      errors.push(`${file}: foundry config public DTOs must be re-exported from #shared/foundry-config`);
    }
    if (!source.includes("OntologyOverlayRefreshResult")) {
      errors.push(`${file}: foundry config refresh hook must use the shared ontology overlay refresh contract`);
    }
    for (const token of [
      "export interface FoundryConfigDraftRecord",
      "export interface FoundryConfigDraftCreateRequest",
      "export interface FoundryConfigOntologyOverlayBundle",
      "export interface FoundryConfigOntologyOverlayImportPreview",
      "export interface FoundryConfigOntologyOverlayApprovalResponse",
      "export interface FoundryConfigOntologyOverlayImportResult",
      "export type FoundryConfigDraftStatus"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry config API module must not duplicate shared public DTOs locally (${token})`);
      }
    }
    if (source.includes("refresh?(): Promise<unknown>")) {
      errors.push(`${file}: foundry config overlay refresh hook must not return unknown`);
    }
  }
  if (file === "apps/api/src/ontology/registry_route_model.ts") {
    for (const token of [
      "#shared/ontology",
      "OntologyConfigurationRouteResponse",
      "OntologyValidationRouteResponse",
      "OntologyObjectTypesRouteResponse",
      "OntologyObjectTypeRouteResponse",
      "OntologyLinksRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology route model must type public responses with shared ontology contracts (${token})`);
      }
    }
    for (const token of [
      "export type OntologyConfigurationRouteResponse =",
      "export type OntologyValidationRouteResponse =",
      "export type OntologyObjectTypesRouteResponse =",
      "export type OntologyObjectTypeRouteResponse =",
      "export type OntologyLinksRouteResponse =",
      "export interface OntologyConfigurationRouteResponse",
      "export interface OntologyValidationRouteResponse",
      "export interface OntologyObjectTypesRouteResponse",
      "export interface OntologyObjectTypeRouteResponse",
      "export interface OntologyLinksRouteResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: ontology route model must not duplicate shared response DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/ontology/ontology_registry_routes.ts") {
    for (const token of [
      "#shared/ontology",
      "OntologyObjectTypeCreationPreviewRequest",
      "OntologyObjectTypeCreationPreviewResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology routes must type creation-preview API contracts with shared ontology DTOs (${token})`);
      }
    }
    if (/object-types\/creation-preview[\s\S]{0,600}readJsonBody<unknown>/.test(source)) {
      errors.push(`${file}: ontology creation-preview route must parse OntologyObjectTypeCreationPreviewRequest, not unknown`);
    }
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts") {
    if (!source.includes("OntologyOverlayRefreshResult")) {
      errors.push(`${file}: foundry config commit refresh result must use the shared ontology overlay refresh contract`);
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_materialization.ts") {
    if (!source.includes("#shared/marketplace")) {
      errors.push(`${file}: marketplace implementation must import and re-export public DTOs from #shared/marketplace`);
    }
    for (const token of [
      "export interface MarketplaceStore",
      "export interface MarketplaceProduct",
      "export interface MarketplaceInstallation",
      "export interface MarketplaceCatalogSeed",
      "export interface MarketplaceInstallRequest",
      "export type MarketplaceStoreKind",
      "export type MarketplaceInstallStatus"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: marketplace implementation must not duplicate shared public DTOs locally (${token})`);
      }
    }
    if (source.includes("kind: \"marketplace_catalog\";\n  root: string;")) {
      errors.push(`${file}: marketplace catalog response type must be MarketplaceCatalogResponse, not an inline anonymous DTO`);
    }
  }
  if (file === "apps/api/src/routes/tools.ts") {
    for (const token of ["ToolboxListResponse", "ToolboxToolsResponse", "ToolDescriptorResponse"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: tool routes must type toolbox API responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/marketplace.ts") {
    for (const token of [
      "MarketplaceStoresResponse",
      "MarketplaceProductsResponse",
      "MarketplaceProductResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: marketplace catalog routes must type marketplace API responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/marketplace_installation_routes.ts") {
    for (const token of [
      "MarketplaceInstallRequest",
      "MarketplaceInstallationsResponse",
      "MarketplaceInstallationResponse",
      "MarketplaceInstallationPreflightResponse",
      "MarketplaceInstallationBatchRequest",
      "MarketplaceInstallationBatchPreflightResponse",
      "MarketplaceInstallationBatchResponse",
      "MarketplaceUninstallDraftRequest",
      "MarketplaceUninstallDraftResponse",
      "MarketplaceUninstallForceDeleteRequest",
      "MarketplaceUninstallPreviewResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: marketplace routes must type marketplace API responses with shared contracts (${token})`);
      }
    }
    if (source.includes("readJsonBody<unknown>")) {
      errors.push(`${file}: marketplace install route must parse MarketplaceInstallRequest, not unknown`);
    }
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "FoundryConfigDraftCreateRequest",
      "FoundryConfigDraftsResponse",
      "FoundryConfigDraftResponse",
      "FoundryConfigTransitionRequest",
      "FoundryConfigOntologyOverlayImportRequest",
      "FoundryConfigOntologyOverlayApprovalsResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry config routes must type foundry config API requests and responses with shared contracts (${token})`);
      }
    }
    if (source.includes("readJsonBody<unknown>")) {
      errors.push(`${file}: foundry config transition routes must parse shared request DTOs, not unknown`);
    }
    if (source.includes("readJsonBody<Record<string, unknown>>")) {
      errors.push(`${file}: foundry config draft routes must parse FoundryConfigDraftCreateRequest, not an untyped record`);
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    if (!source.includes("#shared/ai")) {
      errors.push(`${file}: foundry-web AI DTOs must be re-exported from #shared/ai`);
    }
    if (!source.includes("#shared/runtime")) {
      errors.push(`${file}: foundry-web runtime DTOs must be re-exported from #shared/runtime`);
    }
    if (!source.includes("#shared/foundry-config")) {
      errors.push(`${file}: foundry-web foundry config DTOs must be re-exported from #shared/foundry-config`);
    }
    if (!source.includes("#shared/marketplace")) {
      errors.push(`${file}: foundry-web marketplace DTOs must be re-exported from #shared/marketplace`);
    }
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: foundry-web code DTOs must be re-exported from #shared/code`);
    }
    if (!source.includes("#shared/ontology")) {
      errors.push(`${file}: foundry-web ontology DTOs must be re-exported from #shared/ontology`);
    }
    for (const token of ["AiDesignResponse", "AskResponse", "AssistResponse = AskResponse"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry-web AI design and assist DTOs must be derived from shared contracts (${token})`);
      }
    }
    for (const token of [
      "OntologyConfigurationRouteResponse",
      "OntologyValidationRouteResponse",
      "OntologyObjectTypesRouteResponse",
      "OntologyObjectTypeRouteResponse",
      "OntologyLinksRouteResponse",
      "OntologyOverlayRefreshResult",
      "OntologyObjectTypeCreationPreviewRequest",
      "OntologyObjectTypeCreationPreviewResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry-web ontology DTOs must be re-exported from shared contracts (${token})`);
      }
    }
    for (const token of [
      "export type AiDesignResponse = {",
      "export type AssistResponse = {",
      "export type RuntimeNavigationAsset =",
      "export type RuntimeCapabilityDescriptor =",
      "export type RuntimeCapabilitiesResponse =",
      "export type PlatformRuntimeResponse =",
      "export type HealthResponse =",
      "export type MarketplaceStoreKind =",
      "export type MarketplaceInstallStatus =",
      "export type MarketplaceStore =",
      "export type MarketplaceProduct =",
      "export type MarketplaceInstallation =",
      "export type MarketplaceCatalogResponse =",
      "export type FoundryConfigDraftStatus =",
      "export type FoundryConfigValidation =",
      "export type FoundryConfigDraftRecord =",
      "export type FoundryConfigWorkspaceResponse =",
      "export type FoundryConfigOntologyOverlayBundle =",
      "export type FoundryConfigOntologyOverlayImportPreview =",
      "export type FoundryConfigOntologyOverlayApprovalResponse =",
      "export type FoundryConfigOntologyOverlayImportResult =",
      "export type ObjectTypeDeletePolicyItem =",
      "export type ObjectTypeDeletePreflightResponse =",
      "export type FoundryCodeWorkspaceResponse =",
      "export type FoundryCodeRepo =",
      "export type FoundryCodeRepositoryTemplate =",
      "export type FoundryCodeBuildRecord =",
      "export type FoundryCodeProposal ="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry-web must not duplicate runtime API DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (!source.includes("#shared/foundry-config")) {
      errors.push(`${file}: PlatformFoundryConfigService must use the shared foundry config contract`);
    }
    if (!source.includes("#shared/marketplace")) {
      errors.push(`${file}: PlatformMarketplaceService must use the shared marketplace contract`);
    }
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: PlatformCodeService must use the shared code contract`);
    }
    if (!source.includes("#shared/ontology") || !source.includes("refresh?(): Promise<OntologyOverlayRefreshResult>")) {
      errors.push(`${file}: PlatformOntologyService.refresh must expose the shared ontology overlay refresh result`);
    }
    if (source.includes("refresh?(): Promise<unknown>")) {
      errors.push(`${file}: PlatformOntologyService.refresh must not expose an unknown response`);
    }
    for (const token of [
      "workspace(options?: { projectId?: string; resourceId?: string; resourceType?: string }): Promise<unknown>",
      "listDrafts(options: { limit: number; status?: string; kind?: string; projectId?: string; resourceId?: string; resourceType?: string }): Promise<unknown[]>",
      "createDraft(body: Record<string, unknown>): Promise<unknown>",
      "previewObjectTypeDeleteDraft(objectTypeId: string, body: Record<string, unknown>): Promise<unknown>",
      "requestReview(draftId: string, body: unknown",
      "exportOntologyOverlays(): Promise<unknown>",
      "previewOntologyOverlayImport(body: unknown)",
      "importOntologyOverlays(body: unknown)"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: PlatformFoundryConfigService must not expose untyped foundry config responses (${token})`);
      }
    }
    for (const token of [
      "Promise<FoundryConfigWorkspaceResponse>",
      "Promise<FoundryConfigDraftRecord[]>",
      "listDrafts(options: { limit: number; cursor?: string;",
      "listPublishedDrafts?(options: { limit: number; cursor?: string;",
      "Promise<FoundryConfigDraftResponse>",
      "Promise<FoundryConfigDraftValidationResponse>",
      "Promise<FoundryConfigObjectTypeDeletePreflightResponse>",
      "Promise<FoundryConfigOntologyOverlayBundle>",
      "Promise<FoundryConfigOntologyProjectionRebuildResult>",
      "Promise<FoundryConfigOntologyOverlayImportPreview>",
      "Promise<FoundryConfigOntologyOverlayApprovalResponse>",
      "Promise<FoundryConfigOntologyOverlayImportResult>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PlatformFoundryConfigService must expose shared foundry config response type ${token}`);
      }
    }
    for (const token of [
      "catalog(filters?: PlatformProjectContextFilters): Promise<unknown>",
      "stores(): Promise<unknown[]>",
      "products(storeId?: string): Promise<unknown[]>",
      "product(productId: string): unknown",
      "install(body: unknown"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: PlatformMarketplaceService must not expose untyped marketplace responses (${token})`);
      }
    }
    for (const token of [
      "Promise<MarketplaceCatalogResponse>",
      "Promise<MarketplaceStore[]>",
      "Promise<MarketplaceProduct[]>",
      "MarketplaceProduct",
      "Promise<MarketplaceInstallation[]>",
      "Promise<MarketplaceInstallationResponse>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PlatformMarketplaceService must expose shared marketplace response type ${token}`);
      }
    }
    for (const token of [
      "listBuilds(repoId?: string, limit?: number): Promise<unknown[]>",
      "getBuild(buildId: string): Promise<unknown>",
      "createBuild(repoId: string, actor?: string): Promise<unknown>",
      "listChecks(repoId: string): Promise<unknown[]>",
      "runChecks(repoId: string, actor?: string): Promise<{ build: unknown; checks: unknown[] }>",
      "workspace(): Promise<unknown>",
      "listRepositories(projectContext?: unknown): Promise<unknown[]>",
      "getRepository(repoId: string, projectContext?: unknown): Promise<unknown>",
      "saveFile(repoId: string, request: { path?: string; content?: unknown; actor?: string }): Promise<unknown>",
      "projectContext?: unknown"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: PlatformCodeService must not expose untyped code responses (${token})`);
      }
    }
    for (const token of [
      "Promise<CodeBuildRecord[]>",
      "Promise<CodeBuildResponse>",
      "Promise<CodeRunChecksResponse>",
      "Promise<FoundryCodeWorkspaceResponse>",
      "Promise<CodeRepository[]>",
      "Promise<CodeFileSaveResult>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PlatformCodeService must expose shared code response type ${token}`);
      }
    }
  }
  if (file === "apps/api/src/routes/code.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: code routes must type code API responses with the shared code contract`);
    }
    for (const token of [
      "CodeRepositoriesResponse",
      "CodeRepositoryTemplatesResponse",
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: code routes must type code API requests and responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/code_proposal_routes.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: Code proposal routes must type API requests and responses with the shared code contract`);
    }
    for (const token of [
      "CodeProposalCommentRequest",
      "CodeProposalCreateRequest",
      "CodeProposalMergeRequest",
      "CodeProposalMergeResponse",
      "CodeProposalResponse",
      "CodeProposalReviewRequest",
      "CodeProposalsResponse",
      "CodeRepositorySettings"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code proposal routes must type API requests and responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/code_repository_file_routes.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: Code repository file routes must type API requests and responses with the shared code contract`);
    }
    for (const token of [
      "CodeFileDeleteRequest",
      "CodeFileDiscardRequest",
      "CodeFileRenameRequest",
      "CodeFileResponse",
      "CodeFileSaveRequest",
      "CodeFileSearchResult",
      "CodeResourceImportsResponse",
      "CodeResourceImportsUpdateRequest",
      "CodeTreeResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository file routes must type API requests and responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/action_registry_routes.ts") {
    if (!source.includes("#shared/actions")) {
      errors.push(`${file}: Action registry routes must type API requests and responses with the shared action contract`);
    }
    for (const token of [
      "ActionParameterOptionsRequest",
      "ActionTypeValidationRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Action registry routes must type API requests and responses with shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/code_build_debug_routes.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: Code Build and Debug routes must type API requests and responses with the shared code contract`);
    }
    for (const token of [
      "CodeBuildCreateRequest",
      "CodeBuildExecuteRequest",
      "CodeBuildResponse",
      "CodeBuildsResponse",
      "CodeChecksResponse",
      "CodeChecksRunRequest",
      "CodeRunChecksResponse",
      "CodeDebugCommandRequest",
      "CodeDebugEvaluateRequest",
      "CodeDebugEvaluateResponse",
      "CodeDebugSession",
      "CodeDebugStartRequest",
      "CodeTypescriptV2MigrationPreview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code Build and Debug routes must consume shared code request/response DTO ${token}`);
      }
    }
  }
  if (file === "apps/api/src/routes/foundry_code.ts") {
    if (!source.includes("#shared/code")) {
      errors.push(`${file}: foundry code routes must type write API requests with the shared code contract`);
    }
    for (const token of [
      "CodeChecksRunRequest",
      "CodeBuildCreateRequest",
      "CodeFileSaveRequest",
      "CodeProposalCreateRequest",
      "CodeRepositoriesResponse",
      "CodeRepositoryResponse",
      "CodeBuildsResponse",
      "CodeBuildResponse",
      "CodeBranchesResponse",
      "CodeChecksResponse",
      "CodeRunChecksResponse",
      "CodeChangeSummaryResponse",
      "CodeTreeResponse",
      "CodeFileResponse",
      "CodeFileSaveResult",
      "CodeProposalResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry code routes must consume shared code request/response DTO ${token}`);
      }
    }
    for (const token of [
      "readJsonBody<{ actor?: string }>",
      "readJsonBody<{ path?: string; content?: unknown; actor?: string }>",
      "readJsonBody<{ title?: string; description?: string; actor?: string; projectContext?: unknown }>",
      "sendJson(response, { repos:",
      "sendJson(response, { repo:",
      "sendJson(response, { builds:",
      "sendJson(response, { build:",
      "sendJson(response, { repoId, branches:",
      "sendJson(response, { repoId, checks:",
      "sendJson(response, { changes:",
      "sendJson(response, { file:"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry code routes must not duplicate inline request/response DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/logic.ts") {
    for (const token of [
      "LogicRegistryResponse",
      "LogicFunctionPreviewResponse",
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: logic routes must consume shared Logic API response DTO ${token}`);
      }
    }
  }
  if (file === "apps/api/src/routes/logic_draft_routes.ts") {
    if (!source.includes("LogicDraftDeleteRequest")) {
      errors.push(`${file}: logic draft delete route must parse the shared LogicDraftDeleteRequest DTO`);
    }
    for (const token of [
      "LogicDraftsResponse",
      "LogicDraftResponse",
      "LogicDraftDeleteResponse",
      "LogicDraftUpsertRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: logic draft routes must consume shared Logic API response DTO ${token}`);
      }
    }
    if (source.includes("readJsonBody<{ actor?: unknown }>")) {
      errors.push(`${file}: logic draft delete route must not parse an inline actor request DTO`);
    }
    for (const token of [
      "sendJson(response, {\\n      ok: true",
      "sendJson(response, {\\n      ...registry"
    ]) {
      if (source.includes(token.replaceAll("\\n", "\n"))) {
        errors.push(`${file}: logic routes must not duplicate successful response DTOs inline (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/logic_run_history_routes.ts") {
    for (const token of [
      "LogicRunsResponse",
      "LogicEvalRunsResponse",
      "LogicEvalRunResponse",
      "LogicEvalRunComparisonResponse",
      "LogicEvalSuiteRunResponse",
      "LogicFunctionRunResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: logic run history routes must consume shared Logic API response DTO ${token}`);
      }
    }
  }
  if (file === "apps/api/src/routes/projects.ts") {
    if (!source.includes("PlatformProjectResourceArchiveRequest")) {
      errors.push(`${file}: project resource archive route must parse the shared PlatformProjectResourceArchiveRequest DTO`);
    }
    if (source.includes("readJsonBody<{ actor?: string }>")) {
      errors.push(`${file}: project resource archive route must not parse an inline actor request DTO`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_logic_route_model.ts") {
    for (const token of [
      "ProjectLogicDraftRouteRequest",
      "ProjectLogicDraftResponse",
      "ProjectLogicListResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project logic route model must use the shared project-logic API contract (${token})`);
      }
    }
    if (source.includes("export type ProjectLogicDraftRouteRequest =")) {
      errors.push(`${file}: project logic route request must live in packages/shared/src/logic.ts, not the API route model`);
    }
  }
  if (file === "packages/shared/src/logic.ts") {
    for (const token of [
      "ProjectLogicDraftRouteRequest",
      "ProjectLogicDraftResponse",
      "ProjectLogicListResponse",
      "LogicEvalRunResponse",
      "LogicFunctionResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared logic contract must include project-logic API type ${token}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/toolboxes/Toolboxes.tsx") {
    for (const token of ["toolbox.name", "toolbox.description", "toolbox.readOnly", "toolbox.tools"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Toolbox UI must render the shared ToolboxDescriptor contract, not legacy local fields (${token})`);
      }
    }
    for (const token of ["toolbox.title", "toolbox.summary", "toolbox.permission", "toolbox.toolNames"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Toolbox UI must consume shared ToolboxDescriptor fields (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/runtime-capabilities.ts") {
    if (!source.includes("#shared/runtime")) {
      errors.push(`${file}: RuntimeCapabilitiesResponse must be re-exported from #shared/runtime`);
    }
    if (source.includes("export type RuntimeCapabilitiesResponse =")) {
      errors.push(`${file}: foundry-web must not duplicate RuntimeCapabilitiesResponse locally`);
    }
  }
}

export function checkPresetRegistryIncludesSourceNeutralPreset(file, text, errors) {
  if (file !== "apps/api/src/presets/index.ts") return;
  const source = sourceWithoutComments(text);
  const registryBody = source.match(/platformRuntimePresets[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? source;
  if (source.includes("./windchill_ai.js")) {
    errors.push(`${file}: Windchill preset registration must go through plugins/windchill`);
  }
  if (source.includes("../plugins/windchill") || source.includes("windchillAiRuntimePreset")) {
    errors.push(`${file}: source plugin runtime presets must be contributed through the platform plugin registry, not statically imported`);
  }
  if (!source.includes("foundryPlatformRuntimePreset")) {
    errors.push(`${file}: preset registry must include the source-neutral Foundry platform baseline preset`);
  }
  if (!source.includes("platformPluginRuntimePresets")) {
    errors.push(`${file}: preset registry must include plugin-contributed runtime presets`);
  }
  if (!source.includes("platformDemoRuntimePreset")) {
    errors.push(`${file}: preset registry must include the source-neutral platform demo preset`);
  }
  if (!source.includes("platformMinimalRuntimePreset")) {
    errors.push(`${file}: preset registry must include the system-only platform minimal preset`);
  }
  if (registryBody.indexOf("foundryPlatformRuntimePreset") < 0) {
    errors.push(`${file}: default runtime preset must be foundryPlatformRuntimePreset`);
  } else if (registryBody.trim().indexOf("foundryPlatformRuntimePreset") !== 0) {
    errors.push(`${file}: foundryPlatformRuntimePreset must be the default runtime preset`);
  }
}
