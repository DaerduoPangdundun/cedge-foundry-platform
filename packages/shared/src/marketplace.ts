import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel.js";
import type { PlatformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";
import type { ActionTypeDefinition } from "./actions.js";
import type { OntologyLinkDefinition, OntologyObjectTypeDefinition } from "./ontology.js";
import type { FoundryConfigDraftRecord } from "./foundry_config.js";
import type { PageEnvelope, PageInfo } from "./pagination.js";

export const MARKETPLACE_OPERATION = {
  readLocalStore: "marketplace:read-local-marketplace",
  linkToLocalStore: "marketplace:link-to-local-marketplace",
  installFromLocalStore: "marketplace:install-from-local-marketplace",
  useResourceAsInput: "marketplace:use-resource-as-input",
  installIn: "marketplace:install-in",
  createLocalStore: "marketplace:create-local-marketplace",
  createProduct: "marketplace:create-block",
  editProduct: "marketplace:edit-block-set",
  uploadAttachment: "marketplace:upload-attachment",
  exportProduct: "marketplace:export-block-set",
  importProduct: "marketplace:import-blockset-with-provenance",
  editLocalStore: "marketplace:edit-local-marketplace",
  finalizeProduct: "marketplace:finalize-block-set",
  manageFoundryProducts: "marketplace:manage-foundry-products",
  getResourceFiles: "foundry-data-proxy:get-files",
} as const;

export type MarketplaceOperation = typeof MARKETPLACE_OPERATION[keyof typeof MARKETPLACE_OPERATION];
import type { CodeBuildAliases, CodeBuildArtifact, CodeRepositoryKind } from "./code.js";
import type { LogicFunctionDefinition } from "./logic.js";
import type {
  AipEmbeddingRequestFormat,
  AipModelCapability,
  AipRegisteredModelKind,
  AipRegisteredModelPricing,
  AipRegisteredModelProvider,
  AipRegisteredModelRateLimits,
  AipSpeechModelOptions
} from "./aip_control.js";
import type {
  PlatformAgentConversationSettings,
  PlatformAgentGovernanceSettings,
  PlatformAgentParameterAccessMode,
  PlatformAgentToolBindingMode,
  PlatformAgentTypeId
} from "./agents.js";
import type { WorkshopDraftPayload } from "./workshop.js";
import type { SimulationProfile } from "./simulation.js";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectSetDerivation
} from "./objects.js";
import type { VertexGraphDocumentEnvelope } from "./vertex.js";
import type { PipelinePreviewColumn, PipelineWorkspaceState } from "./pipeline.js";
import type { DeveloperApplicationMarketplacePackage } from "./developer_applications.js";

export type MarketplaceStoreKind = "local" | "remote";
export type MarketplaceReleaseChannel = "release" | "pre-stable" | "stable";
export type MarketplaceInstallStatus =
  | "installing"
  | "installed"
  | "superseded"
  | "uninstalling"
  | "uninstalled"
  | "failed";
export type MarketplaceProductInstallationMode = "production" | "singleton" | "bootstrap";
export type MarketplaceInstallationOperation = "install" | "upgrade" | "downgrade" | "edit" | "retry";
export type MarketplaceInstallationJobPhase =
  | "creating_outputs"
  | "materializing_folders"
  | "awaiting_review"
  | "building_outputs"
  | "completed"
  | "failed";
export type MarketplaceResourceTransactionStatus =
  | "prepared"
  | "awaiting_review"
  | "committed"
  | "failed";
export type MarketplaceResourceTransactionArtifactStatus =
  | "staged"
  | "referenced"
  | "rolled_back";
export type MarketplaceProductVersionStatus = "available" | "recalled";
export type MarketplaceProductLifecycleStatus = "deprecated";
export type MarketplaceMaintenanceDay =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";
export type MarketplaceActivationMode = "immediate" | "draft_only" | "single_operator";
export type MarketplaceActivationStatus = "active" | "draft_only" | "pending_runtime_activation" | "failed";
export type MarketplaceActivationDraftStatus = "active" | "pending_review" | "failed";
export type MarketplaceRuntimeActivationStatus =
  | "not_required"
  | "active"
  | "failed_registry_activation"
  | "requires_registry_activation";

export interface MarketplaceStore {
  storeId: string;
  projectId?: string;
  name: string;
  description: string;
  kind: MarketplaceStoreKind;
  owner: string;
  productCount: number;
  tags: string[];
  tagCategories?: MarketplaceStoreTagCategory[];
  /** Ordered product IDs promoted by product builders or store owners. */
  featuredProductIds?: string[];
  requireApprovalForNewVersions?: boolean;
  /**
   * Enrollment URL, namespace, and store-derived Maven group used for
   * connected-hub publication. The product ID is the artifact ID.
   */
  mavenGroup?: string;
  /** One-way links from this downstream store to eligible upstream local stores. */
  linkedStoreIds?: string[];
  updatedAt: string;
  remote?: {
    provider: string;
    sourceEnrollment?: string;
    syncStatus: "ready" | "stale" | "failed";
    lastSyncedAt?: string;
    failureReason?: string;
  };
}

export type MarketplaceStoreSeed = Omit<MarketplaceStore, "productCount"> & {
  productCount?: number;
};

export interface MarketplaceStoreAuthoringRequest {
  storeId?: string;
  name?: string;
  description?: string;
  tags?: string[];
  tagCategories?: MarketplaceStoreTagCategory[];
  requireApprovalForNewVersions?: boolean;
}

export interface MarketplaceStoreDraftResponse {
  store: MarketplaceStoreSeed;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceStoreTag {
  tagId: string;
  name: string;
}

export interface MarketplaceStoreTagCategory {
  categoryId: string;
  name: string;
  tags: MarketplaceStoreTag[];
}

export interface MarketplaceStoreSettingsRequest {
  name?: string;
  description?: string;
  featuredProductIds?: string[];
  tagCategories?: MarketplaceStoreTagCategory[];
  requireApprovalForNewVersions?: boolean;
  mavenGroup?: string | null;
  linkedStoreIds?: string[];
}

export interface MarketplaceStoreSettingsDraftResponse {
  store: MarketplaceStoreSeed;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceProductPublicationPolicy {
  schemaVersion: "marketplace-product-publication-policy/v1";
  storeId: string;
  requireSeparateApprover: boolean;
}

export interface MarketplaceAutoUpgradePolicy {
  productId: string;
  projectId: string;
  /** Exact installation whose release channel and maintenance policy are governed. */
  installationId?: string;
  enabled: boolean;
  releaseChannel: string;
  maintenanceWindow: MarketplaceMaintenanceWindow;
  requestedAt: string;
  requestedBy: string;
}

export interface MarketplaceAutoUpgradePolicyRequest {
  installationId?: string;
  enabled?: boolean;
  releaseChannel?: string;
  maintenanceWindow?: {
    mode?: "always_open" | "scheduled";
    day?: MarketplaceMaintenanceDay;
    startTime?: string;
    endTime?: string;
    timeZone?: string;
  };
}

export type MarketplaceMaintenanceWindow =
  | {
      mode: "always_open";
    }
  | {
      /** Legacy policies without a mode are interpreted as scheduled. */
      mode?: "scheduled";
      day: MarketplaceMaintenanceDay;
      startTime: string;
      endTime: string;
      timeZone: string;
    };

export interface MarketplaceAutoUpgradePolicyDraftResponse {
  policy: MarketplaceAutoUpgradePolicy;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceUninstallDraftRequest {
  reason?: string;
  confirmation?: string;
}

export type MarketplaceUninstallResourceKind =
  | "folder"
  | "ontology_object_type"
  | "ontology_link"
  | "action_type"
  | "workshop_module"
  | "model"
  | "data_source"
  | "scenario"
  | "code_template"
  | "media"
  | "document"
  | "data_pipeline"
  | "developer_application"
  | "function"
  | "agent"
  | "chatbot"
  | "runtime_plugin";

export type MarketplaceUninstallResourceStatus =
  | "pending"
  | "deleted"
  | "failed"
  | "retained";

export interface MarketplaceUninstallResource {
  kind: MarketplaceUninstallResourceKind;
  resourceId: string;
  resourceName: string;
  sourceDraftId?: string;
  status: MarketplaceUninstallResourceStatus;
  reason?: string;
}

export type MarketplaceUninstallStatus =
  | "awaiting_authorization"
  | "creating_cleanup_drafts"
  | "awaiting_cleanup_review"
  | "completed"
  | "failed";

export interface MarketplaceOntologyEditAuthorization {
  principalId: string;
  source: "verified_session" | "api_key";
  authorizedAt: string;
}

export interface MarketplaceUninstallJob {
  uninstallId: string;
  installationId: string;
  projectId: string;
  status: MarketplaceUninstallStatus;
  attempt?: number;
  authorizationDraftId: string;
  cleanupDraftIds: string[];
  resources: MarketplaceUninstallResource[];
  requestedAt: string;
  requestedBy: string;
  ontologyEditAuthorization?: MarketplaceOntologyEditAuthorization;
  updatedAt: string;
  lastRetriedAt?: string;
  lastRetriedBy?: string;
  forced?: boolean;
  forcedAt?: string;
  forcedBy?: string;
  forceReason?: string;
  completedAt?: string;
  failureReason?: string;
}

export interface MarketplaceUninstallForceDeleteRequest {
  reason?: string;
  confirmation?: string;
}

export interface MarketplaceUninstallRequest {
  uninstallId: string;
  installationId: string;
  productId: string;
  productName: string;
  version: string;
  projectId: string;
  generatedDraftIds: string[];
  resources: MarketplaceUninstallResource[];
  reason: string;
  requestedAt: string;
  requestedBy: string;
  ontologyEditAuthorization?: MarketplaceOntologyEditAuthorization;
  status: "requested";
}

export interface MarketplaceUninstallDraftResponse {
  uninstall: MarketplaceUninstallRequest;
  job: MarketplaceUninstallJob;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceUninstallPreviewResponse {
  installationId: string;
  productId: string;
  productName: string;
  version: string;
  projectId: string;
  resources: MarketplaceUninstallResource[];
  dependencyBlockers?: MarketplaceUninstallDependencyBlocker[];
  confirmationPhrase: "delete installation";
  irreversible: true;
}

export interface MarketplaceUninstallDependencyBlocker {
  downstreamInstallationId: string;
  downstreamProductId: string;
  downstreamProductName: string;
  downstreamVersion: string;
  source: MarketplaceLinkedProduct["source"] | "unknown";
  required: boolean;
  reason: string;
}

export interface MarketplaceProductLifecyclePolicy {
  productId: string;
  storeId: string;
  status: MarketplaceProductLifecycleStatus;
  reason: string;
  replacementProductId?: string;
  requestedAt: string;
  requestedBy: string;
}

export interface MarketplaceProductDeprecationRequest {
  reason?: string;
  replacementProductId?: string;
}

export interface MarketplaceProductDeprecationDraftResponse {
  policy: MarketplaceProductLifecyclePolicy;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceRemoteStorePolicy {
  storeId: string;
  enabled: boolean;
  allowedGroupIds: string[];
  organizationId?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MarketplaceRemoteStorePolicyRequest {
  enabled?: boolean;
  allowedGroupIds?: string[];
}

export interface MarketplaceRemoteStorePolicyDraftResponse {
  policy: MarketplaceRemoteStorePolicy;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceRemoteStoreGovernanceRecord {
  store: MarketplaceStore;
  policy?: MarketplaceRemoteStorePolicy;
  effectiveEnabled: boolean;
  effectiveAudience: "all-groups" | "selected-groups";
}

export interface MarketplaceRemoteStoreGovernanceResponse {
  stores: MarketplaceRemoteStoreGovernanceRecord[];
  organizationId?: string;
}

export interface MarketplaceProductContent {
  ontologyObjects: MarketplaceOntologyObjectTypePackage[];
  ontologyLinks?: MarketplaceOntologyLinkPackage[];
  actionTypes: MarketplaceActionTypePackage[];
  workshopModules?: string[];
  workshopModulePackages?: MarketplaceWorkshopModulePackage[];
  dataSourcePackages?: MarketplaceDataSourcePackage[];
  scenarioPackages?: MarketplaceScenarioPackage[];
  vertexGraphPackages?: MarketplaceVertexGraphPackage[];
  codeTemplatePackages?: MarketplaceCodeTemplatePackage[];
  mediaPackages?: MarketplaceMediaPackage[];
  documentPackages?: MarketplaceDocumentPackage[];
  pipelinePackages?: MarketplacePipelinePackage[];
  developerApplicationPackages?: MarketplaceDeveloperApplicationPackage[];
  toolboxes: string[];
  scenarios: string[];
  codeTemplates: string[];
  dataSources: string[];
  media?: string[];
  documents?: string[];
  functions?: MarketplaceFunctionPackage[];
}

/** Portable Developer Console application, including OAuth configuration and optional website assets. */
export interface MarketplaceDeveloperApplicationPackage {
  applicationId: string;
  package: DeveloperApplicationMarketplacePackage;
}

/**
 * Portable Pipeline Builder workspace carried by a Marketplace product.
 *
 * The target project binding and runtime deployment evidence are installation
 * outputs. They are deliberately forbidden in the portable product package.
 */
export interface MarketplacePipelinePackage {
  pipelineId: string;
  name: string;
  description?: string;
  /**
   * Portable target-project dataset sockets. The package graph refers to the
   * declared nodeId; installation resolves inputValues[inputId] and replaces
   * that socket with a governed local-upload node in the target project.
   */
  datasetInputs?: MarketplacePipelineDatasetInput[];
  workspace: Omit<PipelineWorkspaceState, "projectBinding" | "deployment"> & {
    projectBinding?: never;
    deployment?: never;
  };
}

export interface MarketplacePipelineDatasetInput {
  inputId: string;
  nodeId: string;
  label: string;
  /** Exact empty-dataset schema used for compatibility checks and placeholder generation. */
  columns: PipelinePreviewColumn[];
}

/**
 * Portable ObjectSet definition owned by a packaged Vertex graph. Membership,
 * source-project scope, authorization digests, cursors, and object identifiers
 * are deliberately excluded. Installation evaluates the declarative query in
 * the target project under the target user's current object security.
 */
export interface MarketplaceVertexObjectSetPackage {
  objectSetId: string;
  name: string;
  description?: string;
  query: PlatformObjectQueryRequest;
  derivation?: PlatformObjectSetDerivation;
}

/**
 * Portable Vertex system graph. Layer ObjectSet IDs refer to objectSets in the
 * same package and are deterministically rewritten during installation.
 */
export interface MarketplaceVertexGraphPackage {
  graphId: string;
  title: string;
  description?: string;
  document: VertexGraphDocumentEnvelope;
  objectSets: MarketplaceVertexObjectSetPackage[];
}

/**
 * Portable published Workshop snapshot. Legacy products may still carry only
 * workshopModules IDs; those remain metadata-only until a payload package is
 * present and validated.
 */
export interface MarketplaceWorkshopModulePackage {
  moduleId: string;
  appId: string;
  title: string;
  purpose: string;
  version: number;
  payload: WorkshopDraftPayload;
}

/**
 * Portable discovered Data Connection source metadata. Credentials, project
 * bindings, and runtime secrets are intentionally excluded; installation
 * creates a target-project source resource from this connector/object scope.
 */
export interface MarketplaceDataSourcePackage {
  dataSourceId: string;
  sourceId?: string;
  sourceTypeId: string;
  objectRef: string;
  name: string;
  type?: string;
  path?: string;
  description?: string;
  childCount?: number;
  metadata?: Record<string, string>;
}

/**
 * Portable detached Simulation scenario metadata. Project/resource bindings,
 * saved ObjectSets, credentials, and runtime timestamps are intentionally not
 * part of a Marketplace package; installation creates a target-project
 * scenario with the platform isolation policy.
 */
export interface MarketplaceScenarioPackage {
  scenarioId: string;
  name: string;
  description?: string;
  profile: SimulationProfile;
  ontologyVersion?: string;
  rulePackId?: string;
  allowedActionTypeIds: string[];
  parameters: Record<string, unknown>;
}

/**
 * Portable reference to a governed Code repository template. The template
 * source remains platform-owned; the package carries its expected metadata so
 * installation can fail closed when the target runtime exposes a different
 * template contract.
 */
export interface MarketplaceCodeTemplatePackage {
  templateId: string;
  kind: CodeRepositoryKind;
  name: string;
  description: string;
  defaultName: string;
  languages: string[];
  capabilities: string[];
  tags: string[];
  entrypoint?: string;
  /**
   * Optional immutable source snapshot. When present, installation materializes
   * these files instead of regenerating a platform-owned starter template.
   */
  source?: MarketplaceCodeSourcePackage;
}

export interface MarketplaceCodeSourcePackage {
  schemaVersion: 1;
  files: MarketplaceCodeSourceFile[];
  templating?: {
    enabled: true;
    /** Maps a {{PARAMETER_NAME}} token to a Marketplace product input id. */
    parameters?: Record<string, string>;
  };
}

export interface MarketplaceCodeSourceFile {
  path: string;
  content: string;
  sha256: string;
}

/**
 * Portable document file package. The file bytes are carried in the product
 * package; project bindings, tenant identifiers, and external URLs are not.
 */
export interface MarketplaceDocumentPackage {
  documentId: string;
  name: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
  description?: string;
}

export type MarketplaceDocumentPackageDescriptor = Omit<MarketplaceDocumentPackage, "contentBase64">;

/**
 * Portable media file package. Installation creates a governed target-project
 * file resource and never reuses the source project binding.
 */
export interface MarketplaceMediaPackage {
  mediaId: string;
  name: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
  mediaKind?: "image" | "audio" | "video";
  description?: string;
}

export type MarketplaceMediaPackageDescriptor = Omit<MarketplaceMediaPackage, "contentBase64">;

/**
 * Canonical resource kinds used by Marketplace product manifests.
 *
 * The legacy content arrays remain part of the wire contract for compatibility,
 * but new resources should be represented by this typed manifest so authoring,
 * dependency validation, and installation can share one contract.
 */
export type MarketplaceResourceKind =
  | "ontology_object_type"
  | "ontology_link"
  | "action_type"
  | "workshop_module"
  | "toolbox"
  | "scenario"
  | "vertex_graph"
  | "code_template"
  | "data_source"
  | "function"
  | "runtime_plugin"
  | "agent"
  | "chatbot"
  | "model"
  | "media"
  | "document"
  | "data_pipeline"
  | "developer_application";

export type MarketplaceResourceInstallStrategy =
  | "foundry_config_draft"
  | "workshop_draft_registry"
  | "data_connection_source_registry"
  | "simulation_scenario_registry"
  | "vertex_graph_registry"
  | "code_repository_template_registry"
  | "project_resource_file_registry"
  | "pipeline_project_resource_registry"
  | "developer_application_registry"
  | "function_resolution"
  | "runtime_plugin_registry"
  | "model_resource_registry"
  | "agent_draft_registry"
  | "metadata_only"
  | "unsupported";

export type MarketplaceProductResourceIssueSeverity = "error" | "warning";

export type MarketplaceProductResourceIssueCode =
  | "invalid_manifest_schema"
  | "missing_resource_id"
  | "duplicate_resource"
  | "invalid_resource_strategy"
  | "unsupported_resource"
  | "metadata_only_resource"
  | "invalid_model_definition"
  | "model_resource_credentials_forbidden"
  | "invalid_agent_definition"
  | "agent_resource_bindings_forbidden"
  | "invalid_workshop_module_definition"
  | "workshop_module_bindings_forbidden"
  | "invalid_data_source_definition"
  | "data_source_credentials_forbidden"
  | "data_source_bindings_forbidden"
  | "invalid_scenario_definition"
  | "scenario_bindings_forbidden"
  | "invalid_code_template_definition"
  | "invalid_media_definition"
  | "invalid_document_definition"
  | "invalid_pipeline_definition"
  | "pipeline_project_binding_forbidden"
  | "invalid_ontology_link_definition"
  | "ontology_link_bindings_forbidden"
  | "invalid_developer_application_definition"
  | "unknown_resource_dependency"
  | "cyclic_resource_dependency";

/**
 * Portable model metadata carried by a Marketplace product.
 *
 * Credentials, secret references, and activation status intentionally do not
 * belong in a product package. Installation registers the model in disabled
 * state unless an existing governed model already authorizes it.
 */
export interface MarketplaceModelResourceDefinition {
  id: string;
  kind: AipRegisteredModelKind;
  displayName: string;
  provider: AipRegisteredModelProvider;
  providerConnectionId?: string;
  model: string;
  apiBase?: string;
  apiPath?: string;
  requestFormat?: AipEmbeddingRequestFormat;
  speech?: AipSpeechModelOptions;
  capabilities: AipModelCapability[];
  contextWindow?: number;
  maxOutputTokens?: number;
  temperature?: number;
  thinkingMode?: "enabled" | "disabled";
  pricing?: AipRegisteredModelPricing;
  rateLimits?: AipRegisteredModelRateLimits;
  experimental?: boolean;
  notes?: string;
}

/**
 * Portable Agent/Chatbot metadata carried by a Marketplace product.
 *
 * Project bindings, ObjectSets, knowledge sources, retrieval contexts, Logic
 * functions, and tool configuration are intentionally excluded. Installation
 * creates a target-project draft and leaves project-local governance and
 * publication to Agent Studio.
 */
export interface MarketplaceAgentResourceVariable {
  variableId: string;
  kind: "string";
  name: string;
  description?: string;
  defaultValue?: string;
  llmVisible?: boolean;
  accessMode?: PlatformAgentParameterAccessMode;
}

export interface MarketplaceAgentResourceToolBinding {
  toolName: string;
  mode?: PlatformAgentToolBindingMode;
  description?: string;
}

export interface MarketplaceAgentResourceDefinition {
  id: string;
  agentType: PlatformAgentTypeId;
  displayName: string;
  description: string;
  model: string;
  speechModel?: string;
  temperature?: number;
  instructions: string;
  variables?: MarketplaceAgentResourceVariable[];
  tools?: MarketplaceAgentResourceToolBinding[];
  governance?: PlatformAgentGovernanceSettings;
  conversation?: PlatformAgentConversationSettings;
}

export interface MarketplaceProductResource {
  kind: MarketplaceResourceKind;
  resourceId: string;
  label: string;
  required: boolean;
  strategy: MarketplaceResourceInstallStrategy;
  dependencies: string[];
  model?: MarketplaceModelResourceDefinition;
  agent?: MarketplaceAgentResourceDefinition;
  source?: {
    projectId?: string;
    resourceType?: string;
    version?: string;
  };
}

export interface MarketplaceProductResourceManifest {
  schemaVersion: 1;
  resources: MarketplaceProductResource[];
}

export interface MarketplaceProductResourceIssue {
  code: MarketplaceProductResourceIssueCode;
  severity: MarketplaceProductResourceIssueSeverity;
  resourceKey?: string;
  message: string;
}

export type MarketplaceInstallationResourceStateStatus =
  | "materialized"
  | "resolved"
  | "registered"
  | "metadata_only"
  | "pending"
  | "failed"
  | "blocked";

export interface MarketplaceInstallationResourceState {
  resourceKey: string;
  kind: MarketplaceResourceKind;
  resourceId: string;
  status: MarketplaceInstallationResourceStateStatus;
  generatedDraftId?: string;
  resolvedResourceId?: string;
  reason?: string;
}

export type MarketplaceInstallationFolderStatus =
  | "pending"
  | "materialized"
  | "failed";

export interface MarketplaceInstallationFolderState {
  folderKey: string;
  sourceFolderId: string;
  targetFolderId: string;
  name: string;
  relativePath: string;
  parentTargetFolderId?: string;
  status: MarketplaceInstallationFolderStatus;
  reason?: string;
}

export type MarketplaceInstallationBuildOutputKind = "dataset" | "model";
export type MarketplaceInstallationBuildOutputStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "blocked";

export interface MarketplaceInstallationBuildOutputState {
  outputKey: string;
  kind: MarketplaceInstallationBuildOutputKind;
  sourceResourceKey: string;
  sourceOutputId: string;
  targetResourceId: string;
  status: MarketplaceInstallationBuildOutputStatus;
  executionId?: string;
  startedAt?: string;
  completedAt?: string;
  reason?: string;
}

export interface MarketplaceInstallationBuildState {
  status: "not_required" | "pending" | "running" | "succeeded" | "failed" | "blocked";
  attempt: number;
  outputs: MarketplaceInstallationBuildOutputState[];
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
}

export type MarketplaceFunctionVersionMode = "deduplication" | "stable";

export interface MarketplaceFunctionPackage {
  definition: LogicFunctionDefinition;
  versionMode: MarketplaceFunctionVersionMode;
  includeSourceCode: boolean;
  artifact: {
    metadata: CodeBuildArtifact;
    contentBase64: string;
  };
  aliases?: CodeBuildAliases;
}

export interface MarketplaceOntologyObjectTypePackage {
  definition: OntologyObjectTypeDefinition;
  datasourceMode: "batch" | "streaming" | "none";
}

/** Portable Ontology link definition installed through a governed Ontology draft. */
export interface MarketplaceOntologyLinkPackage {
  definition: OntologyLinkDefinition;
}

export interface MarketplaceActionTypeDependencies {
  ontologyObjectTypeIds: string[];
  interfaceIds: string[];
  structTypeIds: string[];
  functionIds: string[];
  scheduleRids: string[];
  workshopModuleIds: string[];
}

export interface MarketplaceActionTypePackage {
  definition: ActionTypeDefinition;
  dependencies: MarketplaceActionTypeDependencies;
}

export interface MarketplaceProductInput {
  id: string;
  label: string;
  type: "string" | "project" | "project_dataset" | "ontology_object" | "data_source" | "marketplace_resource" | "url";
  required: boolean;
  defaultValue?: string;
  presetPolicy?: MarketplaceInputPresetPolicy;
  description?: string;
  dataSourceDependency?: MarketplaceDataSourceDependency;
  ontologyObjectDependency?: MarketplaceOntologyObjectInputDependency;
  resourceDependency?: MarketplaceResourceInputDependency;
  /** Resource-manifest keys that consume this input, retained for install impact review. */
  downstreamResourceKeys?: string[];
}

export interface MarketplaceInputPreset {
  id: string;
  label: string;
  value: string;
  /** Portable lookup identity used when a resource must be resolved in the target environment. */
  locator?: {
    kind: "resource_id" | "api_name";
    value: string;
  };
}

export interface MarketplaceInputPresetPolicy {
  method: "source" | "overrides";
  presets: MarketplaceInputPreset[];
  defaultPresetId?: string;
  allowCustomValues: boolean;
}

export interface MarketplaceInputPresetSelection {
  presetId?: string;
  trackDefault?: boolean;
}

export interface MarketplaceOntologyObjectInputDependency {
  sourceObjectTypeId: string;
  requiredProperties: Array<{
    id: string;
    type: string;
  }>;
}

export interface MarketplaceResourceInputDependency {
  sourceResourceKey: string;
  requiredKind?: MarketplaceResourceKind;
}

export interface MarketplaceDataSourceDependency {
  sourceDataSourceId: string;
  objectMappings: MarketplaceDataSourceObjectMappingRequirement[];
}

export interface MarketplaceDataSourceObjectMappingRequirement {
  objectTypeId: string;
  sourceMappingId: string;
  columns: MarketplaceDataSourceColumnRequirement[];
}

export interface MarketplaceDataSourceColumnRequirement {
  propertyId: string;
  propertyType: string;
  sourceField: string;
  sourceType?: string;
  nullable?: boolean;
}

export interface MarketplaceDataSourceBinding {
  dataSourceId: string;
  sourceMappingId?: string;
  columnMappings?: Record<string, string>;
}

export type MarketplaceInstallationPreflightIssueCode =
  | "ontology_entity_limit_exceeded"
  | "missing_data_source_dependency"
  | "missing_data_source_binding"
  | "missing_ontology_object_binding"
  | "target_registry_unavailable"
  | "target_ontology_object_not_found"
  | "target_ontology_object_incompatible"
  | "target_data_source_not_found"
  | "target_data_source_not_ready"
  | "target_data_source_incompatible"
  | "target_source_mapping_not_found"
  | "target_source_mapping_ambiguous"
  | "target_source_mapping_not_ready"
  | "target_column_not_found"
  | "target_column_type_unknown"
  | "target_column_type_conflict"
  | "invalid_resource_manifest"
  | "unsupported_resource_output"
  | "model_registry_unavailable"
  | "model_resource_conflict"
  | "agent_registry_unavailable"
  | "agent_resource_conflict"
  | "workshop_module_registry_unavailable"
  | "workshop_module_definition_invalid"
  | "workshop_module_resource_conflict"
  | "data_source_registry_unavailable"
  | "data_source_definition_invalid"
  | "data_source_resource_conflict"
  | "data_source_connector_unavailable"
  | "toolbox_registry_unavailable"
  | "toolbox_not_found"
  | "scenario_registry_unavailable"
  | "scenario_definition_invalid"
  | "scenario_resource_conflict"
  | "vertex_graph_registry_unavailable"
  | "vertex_graph_definition_invalid"
  | "vertex_graph_resource_conflict"
  | "code_template_registry_unavailable"
  | "code_template_definition_invalid"
  | "code_template_resource_conflict"
  | "project_resource_file_registry_unavailable"
  | "project_resource_file_definition_invalid"
  | "project_resource_file_resource_conflict"
  | "pipeline_registry_unavailable"
  | "pipeline_definition_invalid"
  | "pipeline_dataset_binding_missing"
  | "pipeline_dataset_binding_invalid"
  | "pipeline_resource_conflict"
  | "folder_structure_registry_unavailable"
  | "dataset_build_runtime_unavailable"
  | "model_build_runtime_unavailable"
  | "model_output_not_buildable"
  | "developer_application_registry_unavailable"
  | "developer_application_definition_invalid"
  | "developer_application_host_missing"
  | "developer_application_custom_domain_missing"
  | "installation_target_registry_unavailable"
  | "installation_target_folder_not_found"
  | "installation_target_ontology_invalid"
  | "installation_target_security_marking_forbidden"
  | "installation_target_suffix_invalid"
  | "ontology_install_prefix_invalid"
  | "ontology_install_prefix_conflict"
  | "function_registry_unavailable"
  | "function_resource_conflict"
  | "function_artifact_invalid";

export interface MarketplaceInstallationPreflightIssue {
  code: MarketplaceInstallationPreflightIssueCode;
  message: string;
  entityKind?: MarketplaceOntologyEntityKind;
  count?: number;
  limit?: number;
  inputId?: string;
  objectTypeId?: string;
  propertyId?: string;
  sourceField?: string;
}

export type MarketplaceOntologyEntityKind =
  | "object_type"
  | "shared_property_type"
  | "link_type"
  | "action_type"
  | "interface";

export type MarketplaceOntologyEntityCounts = Record<MarketplaceOntologyEntityKind, number>;

export interface MarketplaceOntologyEntityBudget {
  counts: MarketplaceOntologyEntityCounts;
  limits: MarketplaceOntologyEntityCounts;
}

export interface MarketplaceDataSourceResolution {
  inputId: string;
  sourceDataSourceId: string;
  targetDataSourceId: string;
  objectMappings: MarketplaceDataSourceObjectMappingResolution[];
}

export interface MarketplaceDataSourceObjectMappingResolution {
  objectTypeId: string;
  sourceMappingId: string;
  columns: MarketplaceDataSourceColumnResolution[];
}

export interface MarketplaceDataSourceColumnResolution {
  propertyId: string;
  propertyType: string;
  packagedSourceField: string;
  targetSourceField: string;
  targetSourceType: string;
}

export interface MarketplaceInstallationPreflightResponse {
  ok: boolean;
  status: "ready" | "blocked";
  productId: string;
  projectId: string;
  transition: MarketplaceInstallationTransition;
  issues: MarketplaceInstallationPreflightIssue[];
  dataSourceOptions: MarketplaceDataSourceInputOptions[];
  ontologyObjectOptions: MarketplaceOntologyObjectInputOptions[];
  dataSourceResolutions: MarketplaceDataSourceResolution[];
  resourceManifest?: MarketplaceProductResourceManifest;
  resourceIssues?: MarketplaceProductResourceIssue[];
  target?: MarketplaceResolvedInstallationTarget;
}

/** User-selected destination controls resolved against the authenticated tenant. */
export interface MarketplaceInstallationTarget {
  folderId?: string;
  ontologyId?: string;
  securityMarkingIds?: string[];
  installationSuffix?: string;
  ontologyInstallPrefix?: string;
  ontologyInstallPrefixMode?: "display_name" | "display_and_api_name";
  lockProject?: boolean;
  preserveSourceOntologyApiNames?: boolean;
}

/** Immutable destination snapshot retained with an installation for upgrades and recovery. */
export interface MarketplaceResolvedInstallationTarget extends MarketplaceInstallationTarget {
  projectId: string;
  organizationId?: string;
  spaceId?: string;
}

export interface MarketplaceInstallationBatchPreflightResponse {
  ok: boolean;
  status: "ready" | "blocked";
  projectId: string;
  projectIds?: string[];
  productIds: string[];
  items: MarketplaceInstallationPreflightResponse[];
  /** Aggregate job-level validation that cannot be attributed to only one product. */
  issues?: MarketplaceInstallationPreflightIssue[];
  ontologyEntityBudget?: MarketplaceOntologyEntityBudget;
  dependencyGraph?: MarketplaceDependencyGraph;
}

export interface MarketplaceOntologyObjectInputOptions {
  inputId: string;
  candidates: Array<{
    objectTypeId: string;
    label: string;
    status: "ready" | "incompatible";
  }>;
}

export interface MarketplaceDataSourceInputOptions {
  inputId: string;
  candidates: MarketplaceDataSourceCandidate[];
}

export interface MarketplaceDataSourceCandidate {
  dataSourceId: string;
  label: string;
  status: "ready" | "partial" | "blocked";
  sourceMappingIds: string[];
}

export interface MarketplaceProduct {
  productId: string;
  storeId: string;
  capabilityIds?: string[];
  runtimePlugin?: MarketplaceRuntimePluginPackage;
  name: string;
  summary: string;
  description: string;
  category: string;
  version: string;
  releaseChannel: string;
  installationMode?: MarketplaceProductInstallationMode;
  foundryProduct?: MarketplaceFoundryProductDescriptor;
  devops?: MarketplaceProductDevOpsMetadata;
  icon: string;
  tags: string[];
  updatedAt: string;
  builder: string;
  content: MarketplaceProductContent;
  resourceManifest?: MarketplaceProductResourceManifest;
  inputs: MarketplaceProductInput[];
  linkedProducts?: MarketplaceLinkedProduct[];
  changelog: string[];
}

export interface MarketplaceFoundryProductDescriptor {
  provider: "apollo";
  distributionId: string;
  portability: "cross_enrollment";
  sourceEnrollment?: string;
  markingReferences?: MarketplaceProductMarkingReferences;
}

/** DevOps release metadata required before a connected hub can accept a product. */
export interface MarketplaceProductDevOpsMetadata {
  folderTracking: "strict" | "loose";
  sourceFolder?: MarketplaceProductSourceFolderSnapshot;
  /** Portable folder topology installed below the target project or selected target folder. */
  folderStructure?: MarketplaceProductFolderStructure;
  /** Installation-job build policy for buildable Dataset and Model outputs. */
  buildSettings?: MarketplaceProductBuildSettings;
  mavenCoordinate?: {
    groupId: string;
    artifactId: string;
  };
}

export interface MarketplaceProductFolderStructure {
  schemaVersion: 1;
  enabled: boolean;
  /** The source common ancestor is replaced by the target project/folder and is not recreated. */
  sourceCommonAncestorFolderId?: string;
  folders: MarketplaceProductFolderDefinition[];
  placements: MarketplaceProductFolderPlacement[];
}

export interface MarketplaceProductFolderDefinition {
  folderKey: string;
  sourceFolderId: string;
  name: string;
  parentFolderKey?: string;
  relativePath: string;
}

export interface MarketplaceProductFolderPlacement {
  sourceResourceId: string;
  folderKey?: string;
}

export interface MarketplaceProductBuildSettings {
  buildDatasets: boolean;
  buildModels: boolean;
}

export interface MarketplaceProductSourceFolderSnapshot {
  projectId: string;
  /** Omitted when the whole source project is tracked. */
  folderId?: string;
  ignoredFolderIds: string[];
  discoveredResourceIds: string[];
  /** Server-expanded packaged outputs and transitive resource identities from the tracked source. */
  trackedResourceIds?: string[];
  snapshotDigest: string;
  capturedAt: string;
}

export interface MarketplaceProductSourceFolderOption {
  /** Omitted for the whole-project tracking option. */
  folderId?: string;
  name: string;
  path: string;
  depth: number;
  parentFolderId?: string;
}

export interface MarketplaceClassificationMarkingReference {
  markingId: string;
  /** Enrollment-defined monotonic rank; zero is unmarked. */
  rank: number;
}

export interface MarketplaceProductMarkingReferences {
  classification?: MarketplaceClassificationMarkingReference[];
  organization?: string[];
  mandatory?: string[];
}

export type MarketplaceConnectedHubConnectionStatus = "unverified" | "valid" | "invalid";
export type MarketplaceConnectedHubSpaceRestriction =
  | { mode: "any" }
  | { mode: "allowlist" | "denylist"; spaceIds: string[] };

export interface MarketplaceConnectedHubInstallationPolicy {
  deniedResourceKinds: MarketplaceResourceKind[];
  spaceRestriction: MarketplaceConnectedHubSpaceRestriction;
  /** Omit to enforce the official default of unmarked content only. */
  highestClassification?: MarketplaceClassificationMarkingReference;
  organizationMarkingIds: string[];
  mandatoryMarkingIds: string[];
}

export interface MarketplaceConnectedHub {
  hubId: string;
  name: string;
  hubUrl: string;
  apolloSpaceId: string;
  clientId: string;
  clientSecretRef: string;
  connection: {
    status: MarketplaceConnectedHubConnectionStatus;
    checkedAt?: string;
    message?: string;
  };
  publishingStoreIds: string[];
  attachedEnvironmentId?: string;
  thirdPartyInstallationsEnabled: boolean;
  installationPolicy: MarketplaceConnectedHubInstallationPolicy;
  updatedAt: string;
  updatedBy: string;
}

export interface MarketplaceConnectedHubUpsertRequest {
  hubId: string;
  name: string;
  hubUrl: string;
  apolloSpaceId: string;
  clientId: string;
  clientSecret?: string;
  publishingStoreIds?: string[];
  attachedEnvironmentId?: string;
  thirdPartyInstallationsEnabled?: boolean;
  installationPolicy?: Partial<MarketplaceConnectedHubInstallationPolicy>;
}

export interface MarketplaceConnectedHubsResponse {
  hubs: MarketplaceConnectedHub[];
  infrastructure: {
    persistence: boolean;
    secretStore: boolean;
    providerAdapter: boolean;
  };
}

export type MarketplaceConnectedHubPublicationStatus =
  | "pending"
  | "publishing"
  | "retrying"
  | "published";

export interface MarketplaceConnectedHubPublication {
  publicationId: string;
  idempotencyKey: string;
  hubId: string;
  storeId: string;
  productId: string;
  version: string;
  status: MarketplaceConnectedHubPublicationStatus;
  attempts: number;
  updatedAt: string;
  nextAttemptAt?: string;
  leaseUntil?: string;
  publishedAt?: string;
  providerReleaseId?: string;
  lastError?: string;
}

export interface MarketplaceConnectedHubPublishRunResult {
  configured: boolean;
  scanned: number;
  eligible: number;
  ineligible: number;
  attempted: number;
  published: number;
  retrying: number;
  skipped: number;
}

export type MarketplaceFoundryProductDeliveryMode = "managed" | "artifact";
export type MarketplaceFoundryProductChangeKind = "install" | "upgrade" | "uninstall";
export type MarketplaceFoundryProductChangeStatus = "pending" | "running" | "succeeded" | "failed";
export type MarketplaceFoundryProductReportStatus = "pending" | "reporting" | "retrying" | "reported";

export interface MarketplaceFoundryProductReportState {
  reportId: string;
  status: MarketplaceFoundryProductReportStatus;
  attempts: number;
  updatedAt: string;
  nextAttemptAt?: string;
  leaseUntil?: string;
  reportedAt?: string;
  lastError?: string;
}

export interface MarketplaceFoundryProductManagement {
  provider: "apollo";
  distributionId: string;
  deliveryMode: MarketplaceFoundryProductDeliveryMode;
  maintenanceAuthority: "provider" | "enrollment";
  providerInstallationId?: string;
  lastChange: {
    changeId: string;
    kind: MarketplaceFoundryProductChangeKind;
    status: MarketplaceFoundryProductChangeStatus;
    changedAt: string;
    message?: string;
  };
  /** Durable, coalescing Apollo status-report state for managed installations. */
  reporting?: MarketplaceFoundryProductReportState;
}

export interface MarketplaceFoundryProductStatusReport {
  schemaVersion: "marketplace-foundry-product-status-report/v1";
  reportId: string;
  provider: "apollo";
  providerInstallationId: string;
  distributionId: string;
  installationId: string;
  productId: string;
  productName: string;
  version: string;
  projectId: string;
  projectName: string;
  change: MarketplaceFoundryProductManagement["lastChange"];
}

export interface MarketplaceFoundryProductReportRunResult {
  configured: boolean;
  scanned: number;
  attempted: number;
  reported: number;
  retrying: number;
  skipped: number;
}

export interface MarketplaceLinkedProduct {
  source: "same_store" | "cross_store" | "installation";
  upstreamProductId: string;
  upstreamProductName: string;
  upstreamStoreId: string;
  versionRange: string;
  required?: boolean;
  sourceInstallationId?: string;
  mappings: Array<{
    inputId: string;
    sourceObjectTypeId: string;
    upstreamObjectTypeId: string;
  }>;
  resourceMappings?: Array<{
    inputId: string;
    sourceResourceKey: string;
    upstreamResourceKey: string;
  }>;
}

/** Explicit, immutable selection of an existing linked-product installation. */
export interface MarketplaceLinkedProductInstallationReference {
  upstreamProductId: string;
  upstreamStoreId: string;
  installationId: string;
  projectId: string;
}

export type MarketplaceDependencyGraphResolution = "batch" | "installed";

export interface MarketplaceDependencyGraphNode {
  productId: string;
  productName: string;
  storeId: string;
  version: string;
  resolution: MarketplaceDependencyGraphResolution;
  sourceInstallationId?: string;
  sourceProjectId?: string;
}

export interface MarketplaceDependencyGraphEdge {
  downstreamProductId: string;
  upstreamProductId: string;
  upstreamStoreId: string;
  source: MarketplaceLinkedProduct["source"];
  versionRange: string;
  required: boolean;
  resolution: MarketplaceDependencyGraphResolution;
  sourceInstallationId?: string;
  sourceProjectId?: string;
  objectMappingCount: number;
  resourceMappingCount: number;
}

export interface MarketplaceDependencyGraph {
  schemaVersion: 1;
  nodes: MarketplaceDependencyGraphNode[];
  edges: MarketplaceDependencyGraphEdge[];
}

export interface MarketplaceProductVersion {
  productId: string;
  version: string;
  releaseChannel: string;
  status: MarketplaceProductVersionStatus;
  publishedAt: string;
  publishedBy?: string;
  sourceDraftId?: string;
  sourcePublishedVersion?: string;
  recalledAt?: string;
  recalledBy?: string;
  recallReason?: string;
  product: MarketplaceProduct;
}

export interface MarketplaceProductTransferProvenance {
  sourceStoreId: string;
  sourceProductId: string;
  sourceVersion: string;
  sourceOrganizationId?: string;
  sourceSpaceId?: string;
  exportedAt: string;
  importedFrom?: MarketplaceProductTransferProvenance;
}

export interface MarketplaceProductTransferArtifact {
  schemaVersion: "marketplace-product-transfer/v1";
  version: MarketplaceProductVersion;
  provenance: MarketplaceProductTransferProvenance;
  signature: {
    algorithm: "ed25519" | "hmac-sha256";
    keyId: string;
    digest: string;
  };
}

export interface MarketplaceStoreContentTransferArtifact {
  schemaVersion: "marketplace-store-content-transfer/v1";
  sourceStoreId: string;
  exportedAt: string;
  products: MarketplaceProductTransferArtifact[];
  signature: {
    algorithm: "ed25519" | "hmac-sha256";
    keyId: string;
    digest: string;
  };
}

export type MarketplaceProductTransferFile =
  | MarketplaceProductTransferArtifact
  | MarketplaceStoreContentTransferArtifact;

export interface MarketplaceStoreContentProductSelection {
  productId: string;
  version: string;
}

export interface MarketplaceStoreContentExportRequest {
  products: MarketplaceStoreContentProductSelection[];
}

export interface MarketplaceProductExportResponse {
  downloadUrl: string;
  fileName: string;
  downloadExpiresAt: string;
  contentType: "application/json";
  encrypted: false;
  oneTime: true;
}

export interface MarketplaceProductImportRequest {
  artifact: MarketplaceProductTransferArtifact;
}

export interface MarketplaceStoreContentImportRequest {
  artifact: MarketplaceStoreContentTransferArtifact;
}

export interface MarketplaceProductImportPreviewResponse {
  source: MarketplaceProductTransferProvenance;
  product: MarketplaceProduct;
  recalled: boolean;
  targetStoreId: string;
  validation: MarketplaceProductAuthoringValidation;
}

export interface MarketplaceProductImportDraftResponse
  extends MarketplaceProductImportPreviewResponse {
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceStoreContentImportPreviewResponse {
  sourceStoreId: string;
  targetStoreId: string;
  productCount: number;
  products: MarketplaceProductImportPreviewResponse[];
  validation: MarketplaceProductAuthoringValidation;
}

export interface MarketplaceStoreContentImportDraftResponse
  extends MarketplaceStoreContentImportPreviewResponse {
  drafts: FoundryConfigDraftRecord[];
}

export interface MarketplaceProductTransferReadinessResponse {
  ready: boolean;
  checkedAt: string;
  keyId?: string;
  algorithm?: "ed25519" | "hmac-sha256";
  trustedKeyIds?: string[];
  checks: Array<{
    id: "signing" | "foundry_config" | "catalog_projection" | "blob_store";
    status: "ready" | "blocked";
    message: string;
  }>;
}

export interface MarketplaceReleaseReadinessResponse {
  ready: boolean;
  checkedAt: string;
  checks: Array<{
    id:
      | "persistence"
      | "catalog_projection"
      | "installation_ledger"
      | "foundry_config"
      | "blob_store"
      | "transfer_signing"
      | "package_hydration"
      | "supported_resources"
      | "foundry_product_lifecycle"
      | "connected_hubs"
      | "product_settings"
      | "reconciliation_scheduler";
    status: "ready" | "blocked" | "warning";
    message: string;
    details?: Record<string, string | number | boolean>;
  }>;
  summary: {
    stores: number;
    products: number;
    versions: number;
  };
}

export interface MarketplaceProductVersionRecallRequest {
  reason?: string;
}

export interface MarketplaceProductVersionRecallPolicy {
  productId: string;
  storeId: string;
  version: string;
  status: "recalled";
  reason: string;
  requestedAt: string;
  requestedBy: string;
}

export interface MarketplaceProductVersionRecallDraftResponse {
  policy: MarketplaceProductVersionRecallPolicy;
  draft: FoundryConfigDraftRecord;
}

export interface MarketplaceProductAuthoringRequest {
  productId: string;
  storeId: string;
  name: string;
  summary: string;
  description: string;
  category: string;
  version: string;
  releaseChannel: string;
  installationMode?: MarketplaceProductInstallationMode;
  devops?: MarketplaceProductDevOpsMetadata;
  productSettings?: {
    preserveFolderStructure: boolean;
    buildDatasets: boolean;
    buildModels: boolean;
  };
  sourceFolderTracking?: {
    /** Tracked mode combines discovered resources with manual outputs; strict disallows manual outputs. */
    mode: "manual" | "tracked" | "strict";
    /** Omitted to track the entire project. */
    folderId?: string;
    ignoredFolderIds?: string[];
  };
  icon: string;
  tags: string[];
  builder: string;
  workshopAppIds: string[];
  manualActionTypeIds?: string[];
  /** Explicit portable Action packages for host-authored products without a source-project registry binding. */ actionTypePackages?: MarketplaceActionTypePackage[];
  ontologyObjectTypeIds?: string[];
  externalOntologyObjectTypeIds?: string[];
  actionTypeIds?: string[];
  toolboxes?: string[];
  scenarios?: string[];
  vertexGraphs?: string[];
  codeTemplates?: string[];
  dataSources?: string[];
  dataSourcePackages?: MarketplaceDataSourcePackage[];
  scenarioPackages?: MarketplaceScenarioPackage[];
  vertexGraphPackages?: MarketplaceVertexGraphPackage[];
  codeTemplatePackages?: MarketplaceCodeTemplatePackage[];
  codeSourceTemplating?: {
    enabled: boolean;
    /** Shared PARAMETER_NAME -> product input id mapping for selected source repositories. */
    parameters: Record<string, string>;
  };
  mediaPackages?: MarketplaceMediaPackage[];
  documentPackages?: MarketplaceDocumentPackage[];
  pipelinePackages?: MarketplacePipelinePackage[];
  /** Explicit immutable Function packages referenced by portable Action packages. */ functionPackages?: MarketplaceFunctionPackage[];
  developerApplicationIds?: string[];
  developerApplicationPackages?: MarketplaceDeveloperApplicationPackage[];
  media?: string[];
  documents?: string[];
  resourceManifest?: MarketplaceProductResourceManifest;
  inputs?: MarketplaceProductInput[];
  changelog?: string[];
}

export interface MarketplaceProductDependencyApplication {
  appId: string;
  draftId: string;
  title: string;
  version: number;
  actionTypeIds: string[];
}

export interface MarketplaceProductResourceOutputOption {
  id: string;
  kind: "action_type" | "ontology_object_type" | "model" | "agent" | "chatbot" | "data_source" | "scenario" | "vertex_graph" | "code_template" | "media" | "document" | "data_pipeline" | "developer_application";
  label: string;
  description: string;
  sourceCode?: boolean;
  icon: string;
  ontologyObjectTypeIds?: string[];
  model?: MarketplaceModelResourceDefinition;
  agent?: MarketplaceAgentResourceDefinition;
  dataSource?: MarketplaceDataSourcePackage;
  scenario?: MarketplaceScenarioPackage;
  vertexGraph?: MarketplaceVertexGraphPackage;
  codeTemplate?: MarketplaceCodeTemplatePackage;
  media?: MarketplaceMediaPackageDescriptor;
  document?: MarketplaceDocumentPackageDescriptor;
  pipeline?: MarketplacePipelinePackage;
  developerApplication?: MarketplaceDeveloperApplicationPackage;
}

export interface MarketplaceProductDependencyPanel {
  applications: MarketplaceProductDependencyApplication[];
  discoveredActionTypeIds: string[];
  selectedActionTypeIds: string[];
  ontologyObjectTypeIds: string[];
  externalOntologyObjectTypeIds: string[];
}

export interface MarketplaceProductAuthoringValidation {
  ok: boolean;
  issues: string[];
  resourceIssues?: MarketplaceProductResourceIssue[];
}

export interface MarketplaceProductAuthoringPreviewResponse {
  product: MarketplaceProduct;
  dependencies: MarketplaceProductDependencyPanel;
  validation: MarketplaceProductAuthoringValidation;
}

export interface MarketplaceProductAuthoringOptionsResponse {
  applications: MarketplaceProductDependencyApplication[];
  actionTypes: MarketplaceProductResourceOutputOption[];
  ontologyObjectTypes: MarketplaceProductResourceOutputOption[];
  models?: MarketplaceProductResourceOutputOption[];
  agents?: MarketplaceProductResourceOutputOption[];
  chatbots?: MarketplaceProductResourceOutputOption[];
  dataSources?: MarketplaceProductResourceOutputOption[];
  scenarios?: MarketplaceProductResourceOutputOption[];
  vertexGraphs?: MarketplaceProductResourceOutputOption[];
  codeTemplates?: MarketplaceProductResourceOutputOption[];
  media?: MarketplaceProductResourceOutputOption[];
  documents?: MarketplaceProductResourceOutputOption[];
  pipelines?: MarketplaceProductResourceOutputOption[];
  developerApplications?: MarketplaceProductResourceOutputOption[];
  sourceFolders?: MarketplaceProductSourceFolderOption[];
  stores?: MarketplaceStore[];
}

export interface MarketplaceProductDraftResponse extends MarketplaceProductAuthoringPreviewResponse {
  draft: FoundryConfigDraftRecord;
}

/** A server-governed collection of product drafts packaged and published together. */
export interface MarketplaceProductDraftGroupRequest {
  /** Optional client identity used to make retries address the same draft group. */
  groupId?: string;
  storeId: string;
  title: string;
  products: MarketplaceProductAuthoringRequest[];
  /** Promote an input into another draft's outputs before dependency resolution. */
  inputMoves?: MarketplaceProductDraftGroupInputMove[];
}

export interface MarketplaceProductDraftGroupInputMove {
  downstreamProductId: string;
  inputId: string;
  upstreamProductId: string;
}

export type MarketplaceProductDraftGroupStatus =
  | "draft"
  | "partially_published"
  | "published"
  | "failed";

export interface MarketplaceProductDraftGroupNode {
  productId: string;
  productName: string;
  version: string;
  storeId: string;
  scope: "group" | "published";
  draftId?: string;
  draftStatus?: FoundryConfigDraftRecord["status"];
}

export interface MarketplaceProductDraftGroupEdge {
  downstreamProductId: string;
  upstreamProductId: string;
  upstreamStoreId: string;
  scope: "group" | "published";
  status: "ready" | "broken";
  inputIds: string[];
  objectMappingCount: number;
  resourceMappingCount: number;
}

export interface MarketplaceProductDraftGroupValidation {
  ok: boolean;
  issues: string[];
  warnings: string[];
}

export interface MarketplaceProductDraftGroup {
  schemaVersion: 1;
  groupId: string;
  storeId: string;
  title: string;
  projectId: string;
  status: MarketplaceProductDraftGroupStatus;
  productIds: string[];
  publishOrder: string[];
  nodes: MarketplaceProductDraftGroupNode[];
  edges: MarketplaceProductDraftGroupEdge[];
  validation: MarketplaceProductDraftGroupValidation;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface MarketplaceProductDraftGroupPreviewResponse {
  group: MarketplaceProductDraftGroup;
  products: MarketplaceProductAuthoringPreviewResponse[];
  resolvedProducts: MarketplaceProductAuthoringRequest[];
}

export interface MarketplaceProductDraftGroupDraftResponse
  extends MarketplaceProductDraftGroupPreviewResponse {
  drafts: FoundryConfigDraftRecord[];
}

export interface MarketplaceProductDraftGroupsResponse {
  groups: MarketplaceProductDraftGroup[];
  truncated: boolean;
}

export interface MarketplaceProductDraftGroupPublishRequest {
  changeTicket?: string;
  notes?: string[];
}

export interface MarketplaceProductDraftGroupPublishItem {
  productId: string;
  draftId: string;
  status: "published" | "already_published" | "failed" | "not_attempted";
  error?: string;
}

export interface MarketplaceProductDraftGroupPublishResponse {
  ok: boolean;
  group: MarketplaceProductDraftGroup;
  items: MarketplaceProductDraftGroupPublishItem[];
}

export interface MarketplaceRuntimePluginPackage {
  pluginId: string;
  module: string;
  exportName?: string;
}

export interface MarketplaceInstallation {
  installationId: string;
  idempotencyKey?: string;
  requestFingerprint?: string;
  productId: string;
  productName: string;
  version: string;
  /** Immutable product package used for governed reconciliation and recovery. */
  productSnapshot?: MarketplaceProduct;
  installationMode?: MarketplaceProductInstallationMode;
  projectId: string;
  projectName: string;
  target?: MarketplaceResolvedInstallationTarget;
  status: MarketplaceInstallStatus;
  transition?: MarketplaceInstallationTransition;
  installedAt: string;
  completedAt?: string;
  supersededByInstallationId?: string;
  supersededAt?: string;
  installedBy: string;
  failureReason?: string;
  job?: {
    phase: MarketplaceInstallationJobPhase;
    startedAt: string;
    updatedAt: string;
    completedOutputs?: number;
    totalOutputs?: number;
    attempt?: number;
    lastCheckpoint?: string;
    recoveredAt?: string;
  };
  resourceTransaction?: MarketplaceResourceInstallationTransaction;
  inputValues: Record<string, string>;
  linkedProductReferences?: MarketplaceLinkedProductInstallationReference[];
  inputPresetSelections?: Record<string, MarketplaceInputPresetSelection>;
  dataSourceBindings?: Record<string, MarketplaceDataSourceBinding>;
  dataSourceResolutions?: MarketplaceDataSourceResolution[];
  resourceManifest?: MarketplaceProductResourceManifest;
  resourceStates?: MarketplaceInstallationResourceState[];
  folderStates?: MarketplaceInstallationFolderState[];
  build?: MarketplaceInstallationBuildState;
  generatedDraftIds: string[];
  functionResolutions?: MarketplaceFunctionResolution[];
  activation?: MarketplaceInstallationActivation;
  uninstall?: MarketplaceUninstallJob;
  batch?: MarketplaceInstallationBatchReference;
  foundryProduct?: MarketplaceFoundryProductManagement;
}

export interface MarketplaceFoundryProductManagedInstallRequest
  extends MarketplaceInstallRequest {
  provider: "apollo";
  providerInstallationId: string;
  changeId: string;
  changedAt: string;
  /** Present only for third-party installation plans originating from a configured connected hub. */
  hubId?: string;
  apolloEnvironmentId?: string;
}

export interface MarketplaceFoundryProductInstallationRecord {
  installation: MarketplaceInstallation;
  management: MarketplaceFoundryProductManagement;
  health: "healthy" | "in_progress" | "failed";
  diagnostic?: string;
}

export interface MarketplaceFoundryProductInstallationsResponse
  extends PageEnvelope<MarketplaceFoundryProductInstallationRecord, MarketplaceInstallationPageCursor> {
  summary: {
    /** Counts describe this page; clients aggregate cursor pages for enrollment-wide totals. */
    pageTotal: number;
    managed: number;
    artifact: number;
    healthy: number;
    inProgress: number;
    failed: number;
  };
}

export interface MarketplaceResourceInstallationTransaction {
  protocolVersion: "marketplace-resource-installation-v1";
  transactionId: string;
  status: MarketplaceResourceTransactionStatus;
  attempt: number;
  preparedAt: string;
  updatedAt: string;
  operationCount?: number;
  externalArtifacts?: MarketplaceResourceTransactionArtifact[];
}

export interface MarketplaceResourceTransactionArtifact {
  kind: "function_build";
  blobRef: string;
  buildId: string;
  status: MarketplaceResourceTransactionArtifactStatus;
}

export interface MarketplaceInstallationBatchReference {
  batchId: string;
  position: number;
  total: number;
  productIds: string[];
}

export interface MarketplaceFunctionResolution {
  packagedFunctionId: string;
  installedFunctionId: string;
  version: string;
  apiName?: string;
  versionMode: MarketplaceFunctionVersionMode;
  artifactSha256: string;
  customAliases: Record<string, string>;
  sourceAliases: Record<string, string>;
}

export interface MarketplaceInstallRequest {
  idempotencyKey?: string;
  productId?: string;
  version?: string;
  installationMode?: MarketplaceProductInstallationMode;
  operation?: MarketplaceInstallationOperation;
  sourceInstallationId?: string;
  projectId?: string;
  projectName?: string;
  target?: MarketplaceInstallationTarget;
  installedBy?: string;
  inputValues?: Record<string, string>;
  linkedProductReferences?: MarketplaceLinkedProductInstallationReference[];
  inputPresetSelections?: Record<string, MarketplaceInputPresetSelection>;
  dataSourceBindings?: Record<string, MarketplaceDataSourceBinding>;
  activationMode?: MarketplaceActivationMode;
}

export interface MarketplaceInstallationBatchRequest {
  idempotencyKey?: string;
  projectId?: string;
  projectName?: string;
  items: MarketplaceInstallRequest[];
}

export interface MarketplaceInstallationDraftProductSelection {
  productId: string;
  storeId: string;
  version: string;
}

/**
 * Durable installation-job configuration. Preflight results are deliberately
 * excluded: every resumed draft must be checked again against current
 * permissions, catalog versions, inputs, and target infrastructure.
 */
export interface MarketplaceInstallationDraft {
  schemaVersion: "marketplace-installation-draft/v1";
  draftId: string;
  status: "active" | "archived";
  idempotencyKey: string;
  projectId: string;
  projectName: string;
  productSelections: MarketplaceInstallationDraftProductSelection[];
  currentProductId: string;
  remainingProductIds: string[];
  items: MarketplaceInstallRequest[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MarketplaceInstallationDraftSaveRequest {
  draftId?: string;
  expectedUpdatedAt?: string;
  idempotencyKey?: string;
  projectId?: string;
  projectName?: string;
  productSelections: MarketplaceInstallationDraftProductSelection[];
  currentProductId: string;
  remainingProductIds: string[];
  items: MarketplaceInstallRequest[];
}

export interface MarketplaceInstallationDraftResponse {
  draft: MarketplaceInstallationDraft;
}

export interface MarketplaceInstallationDraftsResponse {
  drafts: MarketplaceInstallationDraft[];
  truncated: boolean;
}

export type MarketplaceLinkedInstallationCandidateStatus =
  | "compatible"
  | "upgrade_available"
  | "upgrade_required"
  | "unavailable";

export interface MarketplaceLinkedInstallationCandidate {
  installation: MarketplaceInstallation;
  status: MarketplaceLinkedInstallationCandidateStatus;
  referenceAllowed: boolean;
  upgradeAllowed: boolean;
  upgradeVersion?: string;
  upgradeMissingInputIds: string[];
}

export interface MarketplaceLinkedProductAvailability {
  upstreamProductId: string;
  upstreamProductName: string;
  upstreamStoreId: string;
  versionRange: string;
  required: boolean;
  newInstallationAllowed: boolean;
  newInstallationVersion?: string;
  newInstallationMissingInputIds: string[];
  candidates: MarketplaceLinkedInstallationCandidate[];
}

export interface MarketplaceLinkedInstallationCandidatesResponse {
  downstreamProductId: string;
  downstreamVersion: string;
  linkedProducts: MarketplaceLinkedProductAvailability[];
}

export type MarketplaceInstallationBatchStatus =
  | "completed"
  | "awaiting_review"
  | "failed";

export interface MarketplaceInstallationBatch {
  batchId: string;
  idempotencyKey?: string;
  projectId: string;
  projectName: string;
  /** Every target project participating in this dependency-ordered job. */
  projectIds?: string[];
  productIds: string[];
  status: MarketplaceInstallationBatchStatus;
  startedAt: string;
  updatedAt: string;
  installations: MarketplaceInstallation[];
  dependencyGraph?: MarketplaceDependencyGraph;
  failedProductId?: string;
  failureReason?: string;
}

export interface MarketplaceInstallationBatchResponse {
  batch: MarketplaceInstallationBatch;
  storage?: MarketplaceStorageKernelMetadata;
}

export interface MarketplaceInstallationTransition {
  operation: MarketplaceInstallationOperation;
  sourceInstallationId?: string;
  fromVersion?: string;
  toVersion: string;
}

export interface MarketplaceActivationDraft {
  draftId: string;
  kind: string;
  status: MarketplaceActivationDraftStatus;
  reason?: string;
  publishedVersion?: string;
  kernel?: MarketplaceActivationDraftKernel;
}

export interface MarketplaceActivationDraftKernel {
  provider: PlatformDatasetKernelProvider;
  datasetId: string;
  transactionId: string;
  ledgerTransactionId?: string;
  activeViewTransactionId?: string;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
}

export interface MarketplaceRuntimeActivation {
  status: MarketplaceRuntimeActivationStatus;
  capabilityIds: string[];
  reason: string;
  plugin?: MarketplaceRuntimePluginPackage;
  registrySource?: string;
  configuredPluginIds?: string[];
  loadedPluginIds?: string[];
}

export interface MarketplaceInstallationActivation {
  mode: MarketplaceActivationMode;
  status: MarketplaceActivationStatus;
  activatedAt?: string;
  activatedBy?: string;
  activeDraftIds: string[];
  pendingDraftIds: string[];
  failedDraftIds: string[];
  drafts: MarketplaceActivationDraft[];
  runtime: MarketplaceRuntimeActivation;
}

export interface MarketplaceCatalogSeed {
  stores: MarketplaceStoreSeed[];
  products: MarketplaceProduct[];
  productVersions?: MarketplaceProductVersion[];
  autoUpgradePolicies?: MarketplaceAutoUpgradePolicy[];
  productLifecyclePolicies?: MarketplaceProductLifecyclePolicy[];
  remoteStorePolicies?: MarketplaceRemoteStorePolicy[];
  defaultProject?: {
    projectId: string;
    projectName: string;
  };
}

export interface MarketplaceCatalogResponse {
  ok: true;
  kind: "marketplace_catalog";
  root: string;
  generatedAt: string;
  stores: MarketplaceStore[];
  products: MarketplaceProduct[];
  productVersions?: MarketplaceProductVersion[];
  autoUpgradePolicies?: MarketplaceAutoUpgradePolicy[];
  productLifecyclePolicies?: MarketplaceProductLifecyclePolicy[];
  installations: MarketplaceInstallation[];
  installationPage?: MarketplaceInstallationPageInfo;
  storage?: MarketplaceStorageKernelMetadata;
}

export interface MarketplaceCatalogOptions {
  includeInstallations?: boolean;
  installationPage?: MarketplaceInstallationPageOptions;
}

export interface MarketplaceStoresResponse {
  stores: MarketplaceStore[];
}

export interface MarketplaceProductsResponse {
  products: MarketplaceProduct[];
}

export interface MarketplaceProductResponse {
  product: MarketplaceProduct;
}

export interface MarketplaceInstallationPageCursor {
  installedAt: string;
  installationId: string;
}

export interface MarketplaceInstallationPageOptions {
  limit?: number;
  cursor?: MarketplaceInstallationPageCursor;
  status?: MarketplaceInstallStatus;
  statuses?: MarketplaceInstallStatus[];
  productId?: string;
  installationId?: string;
  foundryProductOnly?: boolean;
}

export type MarketplaceInstallationPageInfo = PageInfo<MarketplaceInstallationPageCursor>;

export interface MarketplaceInstallationsResponse
  extends PageEnvelope<MarketplaceInstallation, MarketplaceInstallationPageCursor> {
  storage?: MarketplaceStorageKernelMetadata;
}

export interface MarketplaceInstallationResponse {
  installation: MarketplaceInstallation;
  idempotencyReplay?: boolean;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
  storage?: MarketplaceStorageKernelMetadata;
}

export interface MarketplaceProjectUnlockRequest {
  confirmation: "unlock project";
  reason: string;
}

export interface MarketplaceProjectLockResponse {
  installationId: string;
  projectId: string;
  lockedAt: string;
  lockedBy: string;
}

export interface MarketplaceProjectUnlockResponse {
  installationId: string;
  projectId: string;
  reason: string;
  unlockedAt: string;
  unlockedBy: string;
}

export interface MarketplacePlaceholderInputsRequest {
  idempotencyKey: string;
  productId: string;
  version?: string;
  projectId: string;
  folderId: string;
  inputIds: string[];
}

export interface MarketplacePlaceholderInputResult {
  inputId: string;
  resourceId: string;
  resourceName: string;
  created: boolean;
}

export interface MarketplacePlaceholderInputsResponse {
  idempotencyKey: string;
  productId: string;
  version: string;
  projectId: string;
  folderId: string;
  inputs: MarketplacePlaceholderInputResult[];
}

export type MarketplaceStorageReadSurfaceSource =
  | "marketplace_catalog"
  | "marketplace_installations";

export type MarketplaceDatasetKernelReadStatus =
  | "ready"
  | "missing_active_view"
  | "active_view_identity_mismatch"
  | "missing_dataset_transaction"
  | "dataset_transaction_identity_mismatch"
  | "dataset_transaction_not_committed"
  | "dataset_transaction_temporal_mismatch"
  | "missing_projection_ledger"
  | "projection_ledger_mismatch"
  | "missing_schema_governance"
  | "schema_governance_identity_mismatch"
  | "missing_lineage_contract"
  | "lineage_contract_identity_mismatch"
  | "missing_row_events"
  | "row_event_count_mismatch"
  | "row_event_identity_mismatch"
  | "row_event_source_mismatch"
  | "row_event_payload_mismatch"
  | "row_event_operation_mismatch"
  | "row_event_schema_governance_mismatch"
  | "row_event_content_digest_mismatch"
  | "row_event_key_mismatch"
  | "row_event_temporal_mismatch"
  | "row_event_relation_mismatch"
  | "active_view_commit_mismatch"
  | "active_view_content_digest_mismatch"
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
  | "active_view_row_count_mismatch"
  | "lineage_contract_mismatch";

export type MarketplaceDatasetKernelReadAction =
  | "serve_current_view"
  | "refresh_materialization"
  | "repair_projection"
  | "repair_governance"
  | "inspect_ledger";

export type MarketplaceDatasetKernelReadProofStep =
  | "active_view"
  | "dataset_transaction"
  | "projection_ledger"
  | "schema_governance"
  | "lineage_contract"
  | "row_event"
  | "current_view";

export interface MarketplaceDatasetKernelReadDiagnostic {
  kind: "marketplace_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: MarketplaceDatasetKernelReadStatus;
  recommendedAction: MarketplaceDatasetKernelReadAction;
  failedProofStep?: MarketplaceDatasetKernelReadProofStep;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export interface MarketplaceStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: MarketplaceStorageReadSurfaceSource;
}

export interface MarketplaceStorageKernelMetadata {
  readSurface: MarketplaceStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: MarketplaceDatasetKernelReadDiagnostic;
}
