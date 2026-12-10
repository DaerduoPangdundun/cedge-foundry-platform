import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";
import type { PageInfo } from "./pagination.js";
export * from "./domains/drawing/drawing_document_index.js";
export * from "./domains/applications/free_application_native_operations.js";
export * from "./domains/applications/free_application_read_operations.js";
export * from "./domains/applications/free_application_logic_operations.js";
import type {PlatformFreeApplicationLogicBinding} from "./domains/applications/free_application_logic_operations.js";
export * from "./domains/applications/free_application_connector_read_operations.js";
import type {PlatformFreeApplicationNativeSelection, PlatformFreeApplicationNativeBinding} from "./domains/applications/free_application_native_operations.js";
import type {PlatformFreeApplicationReadSelection, PlatformFreeApplicationReadBinding} from "./domains/applications/free_application_read_operations.js";
import type {PlatformFreeApplicationConnectorReadSelection, PlatformFreeApplicationConnectorReadBinding} from "./domains/applications/free_application_connector_read_operations.js";
import type {
  ActionTypeDefinition,
  WriteProposalApprovalTask,
  WriteProposalApprovalTaskState,
  WriteProposalRecord,
  WriteProposalStatus
} from "./actions.js";
import type { PlatformObjectRecord } from "./objects.js";
import type { OntologyLinkDefinition, OntologyObjectTypeDefinition, OntologyQueryPattern } from "./ontology.js";
import type {
  PlatformAgentConversationSettings,
  PlatformAgentConversationTurn
} from "./domains/agents/agents_core.js";
import type { PlatformAgentRunResponse } from "./domains/agents/agents_runtime.js";
export {
  freeApplicationTextDownload, FREE_APPLICATION_MAX_EXPORT_BYTES, FREE_APPLICATION_TEXT_EXPORT_TTL_MS,
  type FreeApplicationTextMimeType, type FreeApplicationTextDownloadRequest,
  type FreeApplicationTextDownloadStarted, type FreeApplicationTextExportLease
} from "./domains/applications/free_application_text_export.js";

export type PlatformApplicationProducer = "workshop" | "agent" | "workbench";

/** Customer entry point for React code published from a project resource. */
export type PlatformApplicationExperience = "react";
export type PlatformApplicationMaturity = "controlled_trial" | "production";

export const PLATFORM_FREE_APPLICATION_RESOURCE_TYPE = "runtime-free-application" as const;

export interface PlatformFreeApplicationBridgePolicy {
  /** Exact foreground calculation provenance; never accepted from a draft. */
  logicOperationBindings?:PlatformFreeApplicationLogicBinding[];
  tools: string[];
  resourceIds: string[];
  nativeOperations?: PlatformFreeApplicationNativeSelection[];
  /** Server-minted publication bindings; draft/request data cannot establish these grants. */
  nativeOperationBindings?: PlatformFreeApplicationNativeBinding[];
  readOperations?: PlatformFreeApplicationReadSelection[];
  /** Minted by the server for an immutable publication, never accepted from a draft. */
  readOperationBindings?: PlatformFreeApplicationReadBinding[];
  connectorReadOperations?: PlatformFreeApplicationConnectorReadSelection[];
  /** Server-sealed for the exact publication; never accepted from a draft. */
  connectorReadOperationBindings?: PlatformFreeApplicationConnectorReadBinding[];
  uploadResourceId?: string;
  agent?: { agentId: string; resourceId: string; version: number; updatePolicy?: "compatible_cad_tools" };
  /** Derived from the pinned published Agent, never a caller-supplied override. */
  toolConfigurations?: Record<string, Record<string, unknown>>;
  publicConfiguration?: Record<string, unknown>;
}

export interface PlatformFreeApplicationPublishRequest {
  slug: string;
  title: string;
  description: string;
  maturity?: PlatformApplicationMaturity;
  entryPoint?: string;
  expectedUpdatedAt?: string;
  bridge?: PlatformFreeApplicationBridgePolicy;
}

export interface PlatformFreeApplicationPublication {
  schemaVersion: 1;
  version: number;
  slug: string;
  title: string;
  description: string;
  maturity: PlatformApplicationMaturity;
  entryPoint: string;
  sourceTransactionId: string;
  sourceFiles: Array<{ fileId: string; path: string; sha256: string }>;
  artifact: { fileId: string; transactionId: string; sha256: string };
  bridge: PlatformFreeApplicationBridgePolicy;
  publishedAt: string;
  publishedBy: string;
}

export interface PlatformFreeApplicationPublishResponse {
  ok: true;
  kind: "platform_free_application_publication";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  publication: PlatformFreeApplicationPublication;
  launchPath: string;
}

export interface PlatformFreeApplicationArtifactResponse {
  ok: true;
  kind: "platform_free_application_artifact";
  generatedAt: string;
  version: number;
  sha256: string;
  html: string;
}

export interface PlatformFreeApplicationSourceResponse {
  ok: true;
  kind: "platform_free_application_source";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  resourceName: string;
  resourceUpdatedAt: string;
  sourceTransactionId: string | null;
  files: Array<{ fileId: string; path: string; sha256: string; content: string }>;
  publication: PlatformFreeApplicationPublication | null;
  draft: PlatformFreeApplicationPublishRequest | null;
}

/** Customer-facing catalog data deliberately omits the project/resource graph. */
export interface PlatformApplicationDirectoryEntry {
  slug: string;
  title: string;
  description: string;
  experience: PlatformApplicationExperience;
  maturity: PlatformApplicationMaturity;
  publicationStatus: "published" | "unavailable";
  availability: "available" | "unavailable";
  launchPath: string;
  unavailableReason?: "publication_unavailable" | "publication_changed" | "binding_unavailable" | "configuration_invalid" | "ambiguous_registration";
}

export interface PlatformApplicationDirectoryResponse {
  ok: true;
  kind: "platform_application_directory";
  generatedAt: string;
  apps: PlatformApplicationDirectoryEntry[];
  total: number;
  provenance: { source: "platform.application-directory" };
}

export interface PlatformApplicationLaunchResponse {
  ok: true;
  kind: "platform_application_launch";
  generatedAt: string;
  application: PlatformApplicationDirectoryEntry;
  binding: {
    applicationId: string;
    applicationVersion: number;
    producer: "free-application";
    producerAppId: string;
    projectId: string;
    resourceId: string;
    resourceType: typeof PLATFORM_FREE_APPLICATION_RESOURCE_TYPE;
  };
  artifact: { loadPath: string; sha256: string; transactionId: string; fileId: string };
  bridge: PlatformFreeApplicationBridgePolicy;
  provenance: { source: "platform.application-directory" };
}

export type PlatformApplicationStatus = "draft" | "published" | "validation_warning" | "invalid" | "archived";
export type PlatformApplicationSelectionType = "platformApplication";
export type PlatformApplicationReferenceKind =
  | "ontology_object_type"
  | "saved_object_set"
  | "action_type"
  | "tool";
export type PlatformApplicationOperationalRole =
  | "context"
  | "event"
  | "risk"
  | "focus"
  | "evidence"
  | "decision";
export type PlatformApplicationDependencyKind =
  | "producer"
  | "capability"
  | "route"
  | PlatformApplicationReferenceKind;
export type PlatformApplicationDependencySource =
  | "platform.application-registry"
  | "workshop.published"
  | "agent.published"
  | "workbench.draft"
  | "workbench.published";

export interface PlatformApplicationAssetReference {
  kind: PlatformApplicationReferenceKind;
  id: string;
  label?: string;
  source: "workshop.published" | "agent.published" | "workbench.draft" | "workbench.published";
  sourceId: string;
  bindingId?: string;
  operationalRole?: PlatformApplicationOperationalRole;
}

export interface PlatformApplicationDependency {
  kind: PlatformApplicationDependencyKind;
  id: string;
  label?: string;
  required: boolean;
  source: PlatformApplicationDependencySource;
}

export type PlatformApplicationAccessMode = "project_members" | "explicit_members";
export type PlatformApplicationAccessRole = "viewer";

export interface PlatformApplicationAccessMember {
  principalId: string;
  displayName?: string;
  role: PlatformApplicationAccessRole;
  addedAt?: string;
  addedBy?: string;
}

export interface PlatformApplicationAccessPolicy {
  mode: PlatformApplicationAccessMode;
  inheritedProjectAccess: boolean;
  members: PlatformApplicationAccessMember[];
  updatedAt: string;
  updatedBy: string;
}

export interface PlatformApplicationAuditEvent {
  eventId: string;
  eventType: string;
  at: string;
  actor: string;
  version?: number;
  draftVersion?: number;
  message?: string;
}

export interface PlatformApplicationAuditSummary {
  events: number;
  lastEventType?: string;
  lastEventAt?: string;
  lastActor?: string;
}

export interface PlatformApplicationVersionRef {
  version: number;
  publishedAt: string;
  publishedBy: string;
  producerVersion: number;
  restoredFromVersion?: number;
}

export interface PlatformApplicationReferences {
  ontologyObjectTypes: string[];
  savedObjectSets: string[];
  actionTypes: string[];
  tools: string[];
}

export interface PlatformApplicationCounts {
  objectTypes: number;
  savedObjectSets: number;
  actionTypes: number;
  tools: number;
  variables: number;
  widgets: number;
}

export interface PlatformApplicationProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: string;
}

export interface PlatformApplicationSummary {
  applicationId: string;
  producer: PlatformApplicationProducer;
  producerAppId: string;
  selectionType: PlatformApplicationSelectionType;
  title: string;
  description: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  projectBinding?: PlatformApplicationProjectBinding;
  status: PlatformApplicationStatus;
  publishedAt: string;
  publishedBy: string;
  version: number;
  updatedAt?: string;
  updatedBy?: string;
  access?: PlatformApplicationAccessPolicy;
  audit?: PlatformApplicationAuditSummary;
  versionHistory?: PlatformApplicationVersionRef[];
  references: PlatformApplicationReferences;
  assetReferences: PlatformApplicationAssetReference[];
  counts: PlatformApplicationCounts;
  /** Agent Studio-owned conversation entry points exposed by a published Agent. */
  agentConversation?: PlatformAgentConversationSettings;
  source: {
    kind: "workshop_published_app" | "agent_published_app" | "workbench_app";
    route: string;
    capabilityId: "core.workshop" | "core.agents" | "core.applications";
  };
}

export interface PlatformApplicationDetail extends PlatformApplicationSummary {
  dependencies: PlatformApplicationDependency[];
  versionHistory: PlatformApplicationVersionRef[];
  producerDetailRoute: string;
  auditTrail?: PlatformApplicationAuditEvent[];
}

export interface PlatformApplicationsResponse {
  ok: true;
  kind: "platform_applications";
  generatedAt: string;
  total: number;
  apps: PlatformApplicationSummary[];
  summary: {
    apps: number;
    workshop: number;
    agents: number;
    workbench: number;
    objectTypes: number;
    savedObjectSets: number;
    actionTypes: number;
    tools: number;
  };
  provenance: {
    source: "platform.application-registry";
    producers: PlatformApplicationProducer[];
    diagnostics: string[];
  };
  storage?: PlatformApplicationStorageKernelMetadata;
}

export type PlatformApplicationWorkbenchTemplate =
  | "operations"
  | "case_management"
  | "agent_console"
  | "custom";

export type PlatformApplicationWorkbenchStatus = "draft" | "published" | "archived";

export interface PlatformApplicationWorkbenchBinding {
  kind: PlatformApplicationReferenceKind;
  id: string;
  label?: string;
  required: boolean;
  operationalRole?: PlatformApplicationOperationalRole;
}

export interface PlatformApplicationWorkbenchRecord {
  applicationId: string;
  title: string;
  description: string;
  projectId: string;
  status: PlatformApplicationWorkbenchStatus;
  icon: string;
  template: PlatformApplicationWorkbenchTemplate;
  routePath: string;
  previewUrl: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  draftVersion: number;
  version: number;
  publishedAt?: string;
  publishedBy?: string;
  unpublishedAt?: string;
  unpublishedBy?: string;
  notes?: string;
  references: PlatformApplicationReferences;
  bindings: PlatformApplicationWorkbenchBinding[];
}

export interface PlatformApplicationWorkbenchSaveRequest {
  title?: string;
  description?: string;
  projectId?: string;
  icon?: string;
  template?: PlatformApplicationWorkbenchTemplate;
  routePath?: string;
  actor?: string;
  notes?: string;
  references?: Partial<PlatformApplicationReferences>;
  bindings?: PlatformApplicationWorkbenchBinding[];
}

export interface PlatformApplicationWorkbenchPublishRequest {
  actor?: string;
  notes?: string;
}

export interface PlatformApplicationWorkbenchListResponse {
  ok: true;
  kind: "platform_application_workbench";
  generatedAt: string;
  total: number;
  apps: PlatformApplicationWorkbenchRecord[];
  summary: {
    draft: number;
    published: number;
    archived: number;
  };
}

export interface PlatformApplicationWorkbenchResponse {
  ok: true;
  kind: "platform_application_workbench_app";
  generatedAt: string;
  app: PlatformApplicationWorkbenchRecord | null;
}

export interface PlatformApplicationResponse {
  ok: true;
  kind: "platform_application";
  generatedAt: string;
  app: PlatformApplicationDetail | null;
  provenance: {
    source: "platform.application-registry";
    producer?: PlatformApplicationProducer;
    diagnostics: string[];
  };
  temporal?: PlatformApplicationTemporalResolution;
  storage?: PlatformApplicationStorageKernelMetadata;
}

export type PlatformApplicationTemporalCoverage = "available" | "unavailable";

export interface PlatformApplicationTemporalResolution {
  mode: "historical";
  requestedAt: string;
  coverage: PlatformApplicationTemporalCoverage;
  source: "workshop_version_history" | "resource_kernel_versions" | "unavailable";
  resolvedAt?: string;
  resolvedVersion?: number;
  diagnostics: string[];
}

export type PlatformOperationalApplicationDependencyStatus =
  | "available"
  | "declared"
  | "unavailable";

export type PlatformOperationalApplicationDependencyResolverId =
  | "platform.application-registry"
  | "core.ontology"
  | "core.objects"
  | "core.actions"
  | "core.tools"
  | (string & {});

export interface PlatformOperationalApplicationDependencyResolution {
  resolver: PlatformOperationalApplicationDependencyResolverId;
  resolvedAt: string;
  version?: string;
}

export interface PlatformOperationalApplicationDependency extends PlatformApplicationDependency {
  status: PlatformOperationalApplicationDependencyStatus;
  diagnostic?: string;
  resolution?: PlatformOperationalApplicationDependencyResolution;
}

export type PlatformOperationalApplicationReadinessState = "ready" | "degraded" | "blocked";

export interface PlatformOperationalApplicationSceneReadPolicy {
  mode: "bounded_cursor_pages";
  pageSize: number;
  maxObjects: number;
  maxPages: number;
}

export const DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY: PlatformOperationalApplicationSceneReadPolicy = Object.freeze({
  mode: "bounded_cursor_pages",
  pageSize: 100,
  maxObjects: 500,
  maxPages: 5
});

export interface PlatformOperationalApplicationRuntimeManifest {
  schemaVersion: "platform.operational-application/v1";
  applicationId: string;
  applicationVersion: number;
  producer: PlatformApplicationProducer;
  producerAppId: string;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  entrypoint: {
    capabilityId: PlatformApplicationSummary["source"]["capabilityId"];
    route: string;
  };
  assets: PlatformApplicationReferences;
  refreshPolicy?: {
    mode: "poll";
    intervalMs: number;
    pauseWhenHidden: boolean;
  };
  sceneReadPolicy?: PlatformOperationalApplicationSceneReadPolicy;
}

export interface PlatformOperationalApplicationBootstrapResponse {
  ok: true;
  kind: "platform_operational_application_bootstrap";
  generatedAt: string;
  application: PlatformApplicationDetail | null;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  manifest: PlatformOperationalApplicationRuntimeManifest | null;
  readiness: {
    state: PlatformOperationalApplicationReadinessState;
    required: number;
    available: number;
    declared: number;
    unavailable: number;
  };
  dependencies: PlatformOperationalApplicationDependency[];
  diagnostics: string[];
}

export type PlatformOperationalApplicationSituationState = "ready" | "degraded" | "blocked";
export type PlatformOperationalApplicationSituationSourceStatus = "available" | "unavailable";
export type PlatformOperationalApplicationProjectionMode = "current" | "historical";
export type PlatformOperationalApplicationProjectionCoverage = "available" | "partial" | "unavailable";

export interface PlatformOperationalApplicationSituationProjection {
  mode: PlatformOperationalApplicationProjectionMode;
  source: "saved_object_set_current" | "object_index_snapshots";
  coverage: PlatformOperationalApplicationProjectionCoverage;
  requestedAt?: string;
  ontology: "current" | "historical" | "unavailable";
  diagnostics: string[];
}

export interface PlatformOperationalApplicationOntologyDefinitionTemporalResolution {
  mode: "historical";
  requestedAt: string;
  coverage: "available" | "unavailable";
  source: "foundry_config_published_draft" | "unavailable";
  draftId?: string;
  recordId?: string;
  publishedAt?: string;
  publishedVersion?: string;
}

export interface PlatformOperationalApplicationOntologyDefinition {
  objectTypeId: string;
  label: string;
  required: boolean;
  status: "available" | "unavailable";
  definition?: OntologyObjectTypeDefinition;
  temporal?: PlatformOperationalApplicationOntologyDefinitionTemporalResolution;
  diagnostic?: string;
}

export interface PlatformOperationalApplicationOntologyProjection {
  mode: PlatformOperationalApplicationProjectionMode;
  coverage: PlatformOperationalApplicationProjectionCoverage;
  requestedAt?: string;
  source: "current_registry" | "foundry_config_published_draft" | "unavailable";
  version?: string;
  definitions: PlatformOperationalApplicationOntologyDefinition[];
  links: Array<{
    definition: OntologyLinkDefinition;
    temporal?: PlatformOperationalApplicationOntologyDefinitionTemporalResolution;
  }>;
  queryPatterns: Array<{
    definition: OntologyQueryPattern;
    temporal?: PlatformOperationalApplicationOntologyDefinitionTemporalResolution;
  }>;
  diagnostics: string[];
}

export interface PlatformOperationalApplicationSituationSourceHistory {
  requestedAt: string;
  coverage: PlatformOperationalApplicationProjectionCoverage;
  snapshot?: {
    snapshotId: string;
    indexedAt: string;
  };
  membershipVersion: string;
  loadedMembers: number;
  totalMembers: number;
  present: number;
  absent: number;
  unknown: number;
  page: PageInfo<string>;
}

export interface PlatformOperationalApplicationSituationItem {
  objectSetId: string;
  bindingId?: string;
  operationalRole: PlatformApplicationOperationalRole;
  title: string;
  record: PlatformObjectRecord;
}

export interface PlatformOperationalApplicationSituationSource {
  objectSetId: string;
  bindingId?: string;
  label: string;
  operationalRole: PlatformApplicationOperationalRole;
  objectTypeId?: string;
  required: boolean;
  status: PlatformOperationalApplicationSituationSourceStatus;
  total: number;
  totalMode?: import("./objects.js").PlatformObjectTotalMode;
  returned: number;
  membershipVersion?: string;
  history?: PlatformOperationalApplicationSituationSourceHistory;
  page?: PageInfo<string>;
  /** A bounded membership read may lack a usable continuation token. */
  pagingStatus?: "available" | "unavailable";
  diagnostic?: string;
  items: PlatformOperationalApplicationSituationItem[];
}

export { buildOperationalSituationAwareness } from "./domains/applications/operational_situation_awareness.js";
export interface PlatformOperationalApplicationSituationResponse {
  /** Authorized business signals; absence is supported for older servers. */
  awareness?: import("./domains/applications/operational_situation_awareness.js").OperationalSituationAwareness;
  ok: true;
  kind: "platform_operational_application_situation";
  generatedAt: string;
  applicationId: string;
  applicationVersion: number | null;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  projection: PlatformOperationalApplicationSituationProjection;
  ontology: PlatformOperationalApplicationOntologyProjection;
  state: PlatformOperationalApplicationSituationState;
  summary: {
    sources: number;
    available: number;
    unavailable: number;
    total: number;
    returned: number;
  };
  performance: {
    totalMs: number;
    applicationLookupMs: number;
    ontologyProjectionMs: number;
    sourceLoadMs: number;
    sourceReferences: number;
    uniqueSourceReads: number;
    sourceCacheHits: number;
    maxConcurrentSourceReads: number;
    limitPerSource: number;
  };
  sources: PlatformOperationalApplicationSituationSource[];
  diagnostics: string[];
}

export interface PlatformOperationalApplicationAwarenessFocus {
  objectTypeId: string;
  objectId: string;
  objectSetId?: string;
}

export interface PlatformOperationalApplicationSituationScopeAnchorProvenance {
  kind: "saved_object_set_member";
  objectSetId: string;
  membershipVersion: string;
}

export interface PlatformOperationalApplicationSituationScopeAnchor {
  objectTypeId: string;
  objectId: string;
  provenance: PlatformOperationalApplicationSituationScopeAnchorProvenance;
}

export interface PlatformOperationalApplicationSituationScope {
  schemaVersion: "platform.situation-scope/v2";
  anchors: PlatformOperationalApplicationSituationScopeAnchor[];
  expansion: {
    mode: "application_declared_relationships";
    maxDepth: 2;
    maxObjects: number;
  };
}

export interface PlatformOperationalApplicationSituationScopePreviewRequest {
  scope: PlatformOperationalApplicationSituationScope;
  focus?: never;
}

export type PlatformOperationalApplicationSituationScopeRejectionReason =
  | "application_unavailable"
  | "application_drift"
  | "ontology_drift"
  | "object_type_not_declared"
  | "object_set_not_declared"
  | "source_unavailable"
  | "membership_drift"
  | "membership_unproven";

export interface PlatformOperationalApplicationSituationScopeResolvedAnchor {
  objectTypeId: string;
  objectId: string;
  objectSetId: string;
  membershipVersion: string;
}

export interface PlatformOperationalApplicationSituationScopeRejectedAnchor {
  anchor: PlatformOperationalApplicationSituationScopeAnchor;
  reason: PlatformOperationalApplicationSituationScopeRejectionReason;
  diagnostic: string;
}

export interface PlatformOperationalApplicationSituationScopeObject {
  objectTypeId: string;
  objectId: string;
  anchor: boolean;
  minimumDepth: 0 | 1 | 2;
  paths: PlatformOperationalApplicationSituationScopePath[];
  objectSetIds: string[];
  operationalRoles: PlatformApplicationOperationalRole[];
  record: PlatformObjectRecord;
}

export interface PlatformOperationalApplicationSituationScopePathStep {
  linkTypeId: string;
  direction: "outgoing" | "incoming";
  fromObjectTypeId: string;
  fromObjectId: string;
  toObjectTypeId: string;
  toObjectId: string;
}

export interface PlatformOperationalApplicationSituationScopePath {
  anchorObjectTypeId: string;
  anchorObjectId: string;
  depth: 0 | 1 | 2;
  steps: PlatformOperationalApplicationSituationScopePathStep[];
}

export interface PlatformOperationalApplicationSituationScopeEdge {
  linkTypeId: string;
  sourceObjectTypeId: string;
  sourceObjectId: string;
  targetObjectTypeId: string;
  targetObjectId: string;
  minimumDepth: 1 | 2;
  traversalDirections: Array<"outgoing" | "incoming">;
  paths: PlatformOperationalApplicationSituationScopePath[];
}

export interface PlatformOperationalApplicationSituationScopePreviewResponse {
  ok: true;
  kind: "platform_operational_application_situation_scope_preview";
  generatedAt: string;
  applicationId: string;
  applicationVersion: number | null;
  ontologyVersion: string;
  scope: PlatformOperationalApplicationSituationScope;
  resolvedScope: {
    acceptedAnchors: PlatformOperationalApplicationSituationScopeResolvedAnchor[];
    rejectedAnchors: PlatformOperationalApplicationSituationScopeRejectedAnchor[];
    objects: PlatformOperationalApplicationSituationScopeObject[];
    edges: PlatformOperationalApplicationSituationScopeEdge[];
    membershipVersions: Array<{
      objectSetId: string;
      bindingId?: string;
      membershipVersion?: string;
      status: PlatformOperationalApplicationSituationSourceStatus;
    }>;
    coverage: {
      state: "ready" | "partial" | "blocked";
      requestedAnchors: number;
      acceptedAnchors: number;
      rejectedAnchors: number;
      objects: number;
      edges: number;
      ignoredRelationships: number;
      unsupportedIncomingLinkTypes: number;
      truncated: boolean;
      objectBudget: {
        limit: number;
        distinctObjects: number;
        exhausted: boolean;
      };
      traversal: {
        complete: boolean;
        calls: number;
        perCallLimit: number;
        saturatedCalls: number;
        missingRecords: number;
        membershipUnproven: number;
      };
    };
    diagnostics: string[];
    scopeHash: string;
    executionEvidenceDigest: string;
  };
  applicableActionTypeIds: [];
}

export interface PlatformOperationalApplicationMapContext {
  resourceId?: string;
  resourceType?: "runtime-map";
  selectedTime?: string;
  activeLayerObjectTypeIds?: string[];
  viewport?: {
    west: number;
    south: number;
    east: number;
    north: number;
  };
}

export interface PlatformOperationalApplicationSituationScopeRunEnvelope {
  scope: PlatformOperationalApplicationSituationScope;
  expectedApplicationVersion: number;
  expectedOntologyVersion: string;
  expectedScopeHash: string;
  expectedEvidenceDigest: string;
}

interface PlatformOperationalApplicationAwarenessRunRequestBase {
  mapContext?: PlatformOperationalApplicationMapContext;
  input?: string;
}

export type PlatformOperationalApplicationAwarenessRunRequest =
  | (PlatformOperationalApplicationAwarenessRunRequestBase & {
      focus: PlatformOperationalApplicationAwarenessFocus;
      situationScope?: never;
      conversationId?: string;
      conversationHistory?: PlatformAgentConversationTurn[];
    })
  | (PlatformOperationalApplicationAwarenessRunRequestBase & {
      focus?: never;
      situationScope: PlatformOperationalApplicationSituationScopeRunEnvelope;
      conversationId?: never;
      conversationHistory?: never;
    });

interface PlatformOperationalApplicationAwarenessRunResponseBase {
  ok: true;
  kind: "platform_operational_application_awareness_run";
  generatedAt: string;
  applicationId: string;
  applicationVersion: number;
  agentId: string;
  run: PlatformAgentRunResponse;
}

export type PlatformOperationalApplicationAwarenessRunResponse =
  | (PlatformOperationalApplicationAwarenessRunResponseBase & {
      focus: PlatformOperationalApplicationAwarenessFocus;
      situationScope?: never;
      situation: PlatformOperationalApplicationSituationResponse;
      applicableActionTypeIds: string[];
    })
  | (PlatformOperationalApplicationAwarenessRunResponseBase & {
      focus?: never;
      situationScope: PlatformOperationalApplicationSituationScopePreviewResponse;
      situation?: never;
      applicableActionTypeIds: [];
    });

export type PlatformOperationalApplicationDecisionState = "ready" | "degraded" | "blocked";
export type PlatformOperationalApplicationDecisionActionStatus = "available" | "unavailable";

export interface PlatformOperationalApplicationDecisionProjection {
  mode: PlatformOperationalApplicationProjectionMode;
  coverage: PlatformOperationalApplicationProjectionCoverage;
  requestedAt?: string;
  actions: "current" | "historical" | "unavailable";
  proposals: "current" | "historical" | "unavailable";
  diagnostics: string[];
}

export interface PlatformOperationalApplicationDecisionActionTemporalResolution {
  mode: "historical";
  requestedAt: string;
  coverage: "available" | "unavailable";
  source: "foundry_config_published_draft" | "unavailable";
  draftId?: string;
  recordId?: string;
  publishedAt?: string;
  publishedVersion?: string;
}

export interface PlatformOperationalApplicationDecisionTransition {
  eventId: string;
  eventType: string;
  at: string;
  proposalId: string;
  actionTypeId: string;
  status?: WriteProposalStatus;
  actor?: string;
  outboxId?: string;
  outboxStatus?: string;
  resourceId?: string;
  resourceType?: string;
  shadowExecutionId?: string;
  shadowInputDigest?: string;
  externalWriteSubmitted?: boolean;
  actualOutcomeStatus?: "not_observed" | "observed" | "reviewed";
  outcomeObservationId?: string;
  outcomeObservationCount?: number;
  decisionReviewId?: string;
  decisionReviewCount?: number;
  decisionReviewAssessment?: "confirmed" | "partially_confirmed" | "not_confirmed" | "inconclusive";
}

export interface PlatformOperationalApplicationHistoricalProposal {
  proposalId: string;
  actionTypeId: string;
  status: WriteProposalStatus;
  firstAt: string;
  lastAt: string;
  lastEventType: string;
  actor?: string;
  outboxId?: string;
  outboxStatus?: string;
  shadowExecutionId?: string;
  shadowInputDigest?: string;
  externalWriteSubmitted?: boolean;
  actualOutcomeStatus?: "not_observed" | "observed" | "reviewed";
  outcomeObservationId?: string;
  outcomeObservationCount?: number;
  decisionReviewId?: string;
  decisionReviewCount?: number;
  decisionReviewAssessment?: "confirmed" | "partially_confirmed" | "not_confirmed" | "inconclusive";
}

export interface PlatformOperationalApplicationDecisionHistory {
  requestedAt: string;
  coverage: PlatformOperationalApplicationProjectionCoverage;
  scannedEvents: number;
  truncated: boolean;
  proposals: PlatformOperationalApplicationHistoricalProposal[];
  transitions: PlatformOperationalApplicationDecisionTransition[];
  diagnostics: string[];
}

export interface PlatformOperationalApplicationDecisionAction {
  actionTypeId: string;
  bindingId?: string;
  label: string;
  operationalRole?: PlatformApplicationOperationalRole;
  required: boolean;
  status: PlatformOperationalApplicationDecisionActionStatus;
  definition?: ActionTypeDefinition;
  temporal?: PlatformOperationalApplicationDecisionActionTemporalResolution;
  diagnostic?: string;
}

export type PlatformOperationalApplicationApprovalTaskState = WriteProposalApprovalTaskState;

export interface PlatformOperationalApplicationApprovalTask extends WriteProposalApprovalTask {}

export interface PlatformOperationalApplicationApprovalQueue {
  mode: "current" | "unavailable";
  principal: {
    id?: string;
    verified: boolean;
  };
  summary: {
    pending: number;
    ready: number;
    blocked: number;
    requesterConflicts: number;
  };
  tasks: PlatformOperationalApplicationApprovalTask[];
  diagnostics: string[];
}

export interface PlatformOperationalApplicationDecisionsResponse {
  ok: true;
  kind: "platform_operational_application_decisions";
  generatedAt: string;
  applicationId: string;
  applicationVersion: number | null;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  focus?: PlatformOperationalApplicationAwarenessFocus;
  projection: PlatformOperationalApplicationDecisionProjection;
  history?: PlatformOperationalApplicationDecisionHistory;
  state: PlatformOperationalApplicationDecisionState;
  summary: {
    actions: number;
    availableActions: number;
    unavailableActions: number;
    proposals: number;
    draft: number;
    approved: number;
    rejected: number;
    withdrawn: number;
    executed: number;
    failed: number;
    evidenceSources: number;
    decisionSources: number;
  };
  actions: PlatformOperationalApplicationDecisionAction[];
  proposals: WriteProposalRecord[];
  approvalQueue: PlatformOperationalApplicationApprovalQueue;
  diagnostics: string[];
}

export type PlatformOperationalApplicationActivityState = "ready" | "degraded" | "blocked";
export type PlatformOperationalApplicationActivityCoverage = "available" | "degraded" | "unavailable";
export type PlatformOperationalApplicationReplayState = "available" | "partial" | "empty";
export type PlatformOperationalApplicationActivityKind =
  | "application_audit"
  | "governance_audit"
  | "object_snapshot";
export type PlatformOperationalApplicationActivitySource =
  | "platform.application-registry"
  | "core.objects"
  | "governed-write";

export interface PlatformOperationalApplicationActivityItem {
  activityId: string;
  kind: PlatformOperationalApplicationActivityKind;
  source: PlatformOperationalApplicationActivitySource;
  eventType: string;
  at: string;
  title: string;
  detail?: string;
  actor?: string;
  status?: string;
  operationalRole?: PlatformApplicationOperationalRole;
  applicationVersion?: number;
  proposalId?: string;
  actionTypeId?: string;
  objectFocus?: {
    objectTypeId: string;
    objectId: string;
    objectSetId: string;
  };
}

export interface PlatformOperationalApplicationActivityResponse {
  ok: true;
  kind: "platform_operational_application_activity";
  generatedAt: string;
  applicationId: string;
  applicationVersion: number | null;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  state: PlatformOperationalApplicationActivityState;
  summary: {
    total: number;
    historicalAuditEvents: number;
    applicationAuditEvents: number;
    governanceAuditEvents: number;
    objectSnapshots: number;
  };
  coverage: {
    applicationAudit: PlatformOperationalApplicationActivityCoverage;
    governanceAudit: PlatformOperationalApplicationActivityCoverage;
    objectSnapshots: PlatformOperationalApplicationActivityCoverage;
  };
  replay: {
    mode: "audit_only";
    state: PlatformOperationalApplicationReplayState;
    loadedEvents: number;
    availableEvents: number;
    firstAt?: string;
    lastAt?: string;
    objectHistory: "unavailable";
    excludedCurrentSnapshots: number;
  };
  query: {
    from?: string;
    to?: string;
    cursor?: string;
  };
  page: PageInfo<string>;
  items: PlatformOperationalApplicationActivityItem[];
  diagnostics: string[];
}

export type PlatformApplicationStorageReadSurfaceSource =
  | "platform_applications_catalog"
  | "platform_application_detail";

export interface PlatformApplicationStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: PlatformApplicationStorageReadSurfaceSource;
}

export interface PlatformApplicationStorageKernelMetadata {
  readSurface: PlatformApplicationStorageReadSurfaceContract;
}
export {parseCadReviewDocument, cadReviewMeasurement, cadReviewPointFromScreen, CAD_REVIEW_LIMITS,cadReviewMeasurements,cadReviewGeometryValid,cadReviewNativeRow} from "./domains/drawing/cad_review.js";
export type {CadReviewDocument, CadReviewSnapshot, CadReviewMark, CadReviewCategory, CadReviewKind, CadReviewPoint, CadReviewCalibration,CadReviewSource,CadReviewCoordinateFrame,CadReviewMeasurementRow} from "./domains/drawing/cad_review.js";
export type {
  FreeApplicationHistoryDrawing, FreeApplicationTaskSummary, FreeApplicationTaskResult,
  FreeApplicationTaskHistory, FreeApplicationSaveTaskRequest, FreeApplicationTaskPage, FreeApplicationOpenedTask, FreeApplicationTaskQuery
} from "./domains/applications/free_application_history.js";
export {assertFreeApplicationStateKey,assertFreeApplicationStateValue,FREE_APPLICATION_STATE_LIMITS} from "./domains/applications/free_application_state.js";
export type {FreeApplicationJsonValue,FreeApplicationStateScope,FreeApplicationStateEntry,FreeApplicationSaveStateRequest} from "./domains/applications/free_application_state.js";
export * from "./domains/drawing/drawing_georeference.js";
export { FREE_APPLICATION_SOURCE_LIMITS, type FreeApplicationSourceLimits } from "./domains/applications/free_application_source_limits.js";
export * from "./domains/drawing/drawing_document_measurement.js";
export * from "./domains/drawing/drawing_document_revision.js";

export type * from "./domains/drawing/drawing_document_text_matches.js";
export type * from "./domains/drawing/drawing_document_hybrid.js";
export type * from "./domains/drawing/drawing_document_visual_comparison.js";
export {readFreeApplicationGovernedActionBindings} from "./domains/applications/free_application_governed_actions.js";
export type {FreeApplicationGovernedActionBinding} from "./domains/applications/free_application_governed_actions.js";
