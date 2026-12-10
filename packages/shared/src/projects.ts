import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel,
  PlatformDatasetKernelTransactionReadModel,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel.js";
import type { PageEnvelope } from "./pagination.js";
import type { CadProjectUnitPolicy, CadProjectUnitPolicyUpdate } from "./projects_cad_units.js";
export const ACCOUNT_PROJECT_FILE_QUOTA_BYTES = 300_000_000;
export const PROJECT_FILE_STORAGE_QUOTA_EXCEEDED = "project_file_storage_quota_exceeded";

export function platformAccountProjectFileQuotaBytes(storageGb?: number): number {
  if (storageGb === undefined || !Number.isFinite(storageGb) || storageGb < 0) return ACCOUNT_PROJECT_FILE_QUOTA_BYTES;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(storageGb * 1_000_000_000));
}
export { CAD_DRAWING_UNIT_SYMBOLS, cadDeclaredUnitsCode, normalizeCadProjectUnitPolicy, normalizeCadProjectUnitPolicyUpdate } from "./projects_cad_units.js";
export type { CadProjectUnitPolicy, CadProjectUnitPolicyUpdate, CadProjectDrawingUnitOverride } from "./projects_cad_units.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";

export type PlatformProjectKind = "demo" | "system" | "test" | "workspace";

export interface PlatformProjectDefinition {
  projectId: string;
  projectName: string;
  description: string;
  kind: PlatformProjectKind;
  defaultSection: string;
  tags: string[];
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  seedDatasetId?: string;
  workflowId?: string;
}

export const OFFICIAL_DEMO_PROJECT_ID = "official-demo-project";
export const OFFICIAL_DEMO_PROJECT_NAME = "official demo project";

export const OFFICIAL_DEMO_PROJECT: PlatformProjectDefinition = {
  projectId: OFFICIAL_DEMO_PROJECT_ID,
  projectName: OFFICIAL_DEMO_PROJECT_NAME,
  description: "Default built-in project for demo files, sample datasets, workshop documents, and runtime walkthrough assets.",
  kind: "demo",
  defaultSection: "files",
  tags: ["official", "demo", "files", "datasets", "workshop"],
  seedDatasetId: "official-demo-v1",
  workflowId: "official-demo-workflow"
};

export const HONG_KONG_SCHOOL_PROJECT_ID = "project-item-5d38fcb6";
export const HONG_KONG_SCHOOL_PROJECT: PlatformProjectDefinition = {
  projectId: HONG_KONG_SCHOOL_PROJECT_ID,
  projectName: "Hong Kong School Operations",
  description: "Governed school admissions, family communications, student support, and policy knowledge demonstration.",
  kind: "demo",
  defaultSection: "overview",
  tags: ["hong-kong", "school", "education", "synthetic-demo", "proposal-only"],
  createdAt: "2026-08-08T00:00:00.000Z",
  createdBy: "user_admin",
  updatedAt: "2026-08-08T00:00:00.000Z",
  updatedBy: "user_admin"
};

export const SINGAPORE_MARITIME_OPERATIONS_PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
export const SINGAPORE_MARITIME_OPERATIONS_PROJECT: PlatformProjectDefinition = {
  projectId: SINGAPORE_MARITIME_OPERATIONS_PROJECT_ID,
  projectName: "Singapore Maritime Operations",
  description: "English Singapore maritime operations project with governed OCEANS-X vessel and weather connections.",
  kind: "demo",
  defaultSection: "overview",
  tags: ["singapore", "maritime", "oceans-x", "english"],
  createdAt: "2026-08-10T16:48:29.658Z",
  createdBy: "user_admin",
  updatedAt: "2026-08-10T16:48:29.658Z",
  updatedBy: "user_admin"
};

export const OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID = "official-demo-workshop-documents";
export const OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_NAME = "Workshop document search PDFs";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID = "official-demo-halloween-rag-workshop";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_NAME = "Halloween Edition RAG Workshop";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID = "official-demo-halloween-rag-logic";
export const OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_NAME = "Find Best Haunted House for Monster";
export const OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID = "official-demo-flight-training-incident-logic";
export const OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_NAME = "Flight Training Incident Reporter";
export const OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID = "official-demo-school-policy-knowledge-base";
export const OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_NAME = "国际学校政策知识库";
export const OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID = "official-demo-school-policy-qa-logic";
export const OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_NAME = "International School Policy Q&A";
export const OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID = "official-demo-hauntology-houses";
export const OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME = "hauntology_houses";
export const OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE = {
  fileId: "hauntology-houses-csv",
  fileName: "hauntology_houses.csv",
  mimeType: "text/csv",
  sizeBytes: 591,
  sha256: "8f83e41e89b767d0a3ae9eaf4ce201de20cc55a3e90e2acd24373b6311fbad5e"
} as const;
export const OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID = "official-demo-hauntology-monsters";
export const OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME = "hauntology_monsters_attributes";
export const OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE = {
  fileId: "hauntology-monsters-attributes-csv",
  fileName: "hauntology_monsters_attributes.csv",
  mimeType: "text/csv",
  sizeBytes: 1856,
  sha256: "58c5f5a2b426fd51fd47b169918df46dda4c0a83cea5bb1d5d478ce2dee891e3"
} as const;
export const OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID = "official-demo-haunted-house-data-cleaning-pipeline";
export const OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_NAME = "Haunted House Data Cleaning";
export const OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES = [
  {
    sourceId: "faa-phak-ch7",
    fileId: "faa-phak-ch7-aircraft-systems",
    fileName: "faa-phak-ch7-aircraft-systems.pdf",
    title: "Pilot's Handbook of Aeronautical Knowledge - Chapter 7",
    sourceUrl: "https://www.faa.gov/sites/faa.gov/files/09_phak_ch7.pdf",
    pageCount: 64,
    mimeType: "application/pdf",
    sizeBytes: 18237698,
    sha256: "a12f61c6ba3c6ccf1b1881d530925a957c0709668d00d9371c6b5aaa5f9c8759"
  },
  {
    sourceId: "faa-thunderstorms",
    fileId: "faa-ac-00-24c-thunderstorms",
    fileName: "faa-ac-00-24c-thunderstorms.pdf",
    title: "AC 00-24C - Thunderstorms",
    sourceUrl: "https://www.faa.gov/documentlibrary/media/advisory_circular/ac%2000-24c.pdf",
    pageCount: 14,
    mimeType: "application/pdf",
    sizeBytes: 219358,
    sha256: "c46c75a25a87f078d1ae425c77c4e9937489382817c9724f1e8c6c76ccd134cc"
  }
] as const;

export function officialDemoProjectResourceFileUrl(resourceId: string, fileId: string): string {
  return `/api/projects/${encodeURIComponent(OFFICIAL_DEMO_PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(fileId)}`;
}

export const SQL_STUDIO_PROJECT: PlatformProjectDefinition = {
  projectId: "ia2-bfe8-8b690afd62b6",
  projectName: "sql-studio",
  description: "",
  kind: "workspace",
  defaultSection: "files",
  tags: ["sql-studio", "foundry", "workspace"],
  createdAt: "2026-04-27T12:29:00.000Z",
  createdBy: "Taylor Gregoire-Wright",
  updatedAt: "2026-04-27T13:04:00.000Z",
  updatedBy: "Taylor Gregoire-Wright"
};

export const CODE_REPOSITORY_RESOURCE_TYPE = "code-repository";
export const MAP_LAYER_RESOURCE_TYPE = "runtime-map-layer";
export const MAP_TEMPLATE_RESOURCE_TYPE = "runtime-map-template";
export { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "./notepad_resource.js";
export { VERTEX_GRAPH_RESOURCE_TYPE } from "./vertex_resource.js";
export { DATA_PIPELINE_RESOURCE_TYPE } from "./domains/pipeline/pipeline_resource.js";
export { MACHINERY_RESOURCE_TYPE } from "./domains/machinery/machinery_resource.js";
export {
  MODEL_RESOURCE_TYPE,
  MODEL_STUDIO_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE
} from "./model_resource.js";

export type PlatformProjectRole = "owner" | "member" | "viewer";
export const PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES = [
  "ontology.edit",
  "ontology.review",
  "ontology.publish",
  "ontology.object-security.manage"
] as const;
export type PlatformProjectOntologyCapability = typeof PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES[number];
export const PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS = [
  "ontology",
  "object_type",
  "action_type",
  "link_type",
  "data_source",
  "source_mapping",
  "query_pattern",
  "shared_property",
  "group",
  "interface",
  "value_type",
  "ontology_code_repository"
] as const;
export type PlatformProjectOntologyResourceKind = typeof PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS[number];
export function isPlatformProjectOntologyResourceKind(value: unknown): value is PlatformProjectOntologyResourceKind {
  return typeof value === "string"
    && (PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS as readonly string[]).includes(value);
}
export const PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES = [
  "view",
  ...PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES
] as const;
export type PlatformProjectOntologyResourceCapability = typeof PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES[number];

export interface PlatformProjectOntologyResourceGrant {
  principalId: string;
  capabilities: PlatformProjectOntologyResourceCapability[];
}

export interface PlatformProjectOntologyResourceAccessPolicy {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
  inheritance: "project" | "restricted";
  grants: PlatformProjectOntologyResourceGrant[];
}

export interface PlatformProjectOntologyResourceAccessUpdateRequest {
  inheritance: "project" | "restricted";
  grants?: unknown;
  /** Exact normalized policy revision. Null means the policy has not been materialized yet. */
  expectedPolicyRevision?: number | null;
  /** @deprecated Legacy embedded-project concurrency token. */
  expectedProjectUpdatedAt?: string;
}

export interface PlatformProjectOntologyResourceAccessResponse {
  ok: true;
  kind: "platform_project_ontology_resource_access";
  generatedAt: string;
  projectId: string;
  projectUpdatedAt: string;
  /** Null while the policy still comes only from legacy embedded project JSON. */
  policyRevision: number | null;
  policyUpdatedAt?: string;
  policy: PlatformProjectOntologyResourceAccessPolicy;
}
export type PlatformProjectStatus = "active" | "archived";
export type PlatformProjectResourceKind = "folder" | "file" | "repository" | "workspace" | "link";
export type PlatformProjectResourceStatus = "draft" | "active" | "archived" | "deleted";
export type PlatformProjectResourceTypeCategory = "all" | "analytics" | "application" | "data" | "models" | "ontology" | "security" | "support";
export type PlatformProjectResourceCreateMode = "folder" | "file" | "navigate";
export type PlatformProjectResourceAction = "create" | "update" | "archive" | "delete" | "read";
export type PlatformProjectPrincipalType = "user" | "group";
export type PlatformProjectAccessSource = "membership" | "platform_permission" | "public_read";

export interface PlatformProjectEffectiveAccess {
  /** Effective role derived from the current user and all current group memberships. */
  role: PlatformProjectRole | null;
  source: PlatformProjectAccessSource;
  matchedMemberPrincipalIds: string[];
  canReadResources: boolean;
  canWriteResources: boolean;
  canManageProject: boolean;
  canManageMembers: boolean;
}

export interface PlatformProjectPrincipalRecord {
  principalId: string;
  principalType: PlatformProjectPrincipalType;
  displayName: string;
  status: "active" | "disabled";
  /** Present only on explicitly resolved user principals for governed effective-access analysis. */
  groups?: string[];
  /** Present only on explicitly resolved user principals for governed effective-access analysis. */
  permissions?: string[];
}

export type PlatformProjectOntologyAccessReason =
  | "allowed_by_dual_grant"
  | "missing_account_permission"
  | "missing_project_capability"
  | "missing_project_membership"
  | "principal_disabled"
  | "project_viewer_read_only";

export interface PlatformProjectOntologyAccessDecision {
  capability: PlatformProjectOntologyCapability;
  allowed: boolean;
  accountPermission: boolean;
  projectCapability: boolean;
  projectCapabilityPrincipalIds: string[];
  reason: PlatformProjectOntologyAccessReason;
}

export type PlatformProjectOntologyResourceAccessReason =
  | PlatformProjectOntologyAccessReason
  | "allowed_by_project_inheritance"
  | "allowed_by_resource_grant"
  | "missing_resource_capability";

export interface PlatformProjectOntologyResourceAccessDecision {
  capability: PlatformProjectOntologyResourceCapability;
  allowed: boolean;
  projectAllowed: boolean;
  resourceCapability: boolean;
  resourceCapabilityPrincipalIds: string[];
  reason: PlatformProjectOntologyResourceAccessReason;
}

export interface PlatformProjectOntologyResourceEffectiveAccess {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
  inheritance: "project" | "restricted";
  effectiveCapabilities: PlatformProjectOntologyResourceCapability[];
  decisions: PlatformProjectOntologyResourceAccessDecision[];
}

export interface PlatformProjectOntologyAccessResponse {
  ok: true;
  kind: "platform_project_ontology_access";
  generatedAt: string;
  projectId: string;
  principal: PlatformProjectPrincipalRecord;
  projectRole: PlatformProjectRole | null;
  matchedMemberPrincipalIds: string[];
  platformAdmin: boolean;
  effectiveCapabilities: PlatformProjectOntologyCapability[];
  decisions: PlatformProjectOntologyAccessDecision[];
  resourceAccess?: PlatformProjectOntologyResourceEffectiveAccess;
}

export interface PlatformProjectOntologyResourceInventoryRecord {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
  label: string;
}

export interface PlatformProjectOntologyResourceInventoryResponse {
  ok: true;
  kind: "platform_project_ontology_resource_inventory";
  generatedAt: string;
  projectId: string;
  resources: PlatformProjectOntologyResourceInventoryRecord[];
}

export interface PlatformProjectMemberRecord {
  principalId: string;
  displayName?: string;
  role: PlatformProjectRole;
  capabilities?: PlatformProjectOntologyCapability[];
  addedAt: string;
  addedBy: string;
}

export interface PlatformProjectMemberUpdateRequest {
  displayName?: string | null;
  role?: string;
  capabilities?: string[];
  actor?: string;
}

export interface PlatformProjectMemberDeleteRequest {
  actor?: string;
}

export interface PlatformProjectResourceTypeActions {
  create: boolean;
  rename: boolean;
  archive: boolean;
  delete: boolean;
}

export interface PlatformProjectResourceTypeDescriptor {
  id: string;
  category: PlatformProjectResourceTypeCategory;
  icon: string;
  titleKey: string;
  descriptionKey: string;
  createMode: PlatformProjectResourceCreateMode;
  resourceKind?: PlatformProjectResourceKind;
  section?: string;
  codeHomeCardId?: string;
  fileNameKey?: string;
  keywords?: string[];
  actions: PlatformProjectResourceTypeActions;
}

/** Canonical project payload owned by storage. Request-principal access never belongs here. */
export interface PlatformProjectStorageRecord {
  projectId: string;
  name: string;
  description?: string;
  status: PlatformProjectStatus;
  icon: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  tags: string[];
  members: PlatformProjectMemberRecord[];
  ontologyResourceAccess?: PlatformProjectOntologyResourceAccessPolicy[];
  /** Resource restrictions intersect project membership; an omitted resource inherits project access. */
  resourceReadAccess?: PlatformProjectResourceReadAccessPolicy[];
  /** Confirmed through project management; never inferred from an assistant message. */
  cadUnitPolicy?: CadProjectUnitPolicy;
  metadata?: Record<string, unknown>;
}

export interface PlatformProjectResourceReadAccessPolicy {
  resourceId: string;
  /** Verified user and group principal IDs. An empty list denies ordinary readers. */
  principalIds: string[];
}

/** API/service project view. Authorization must use effectiveAccess or explicit membership checks. */
export interface PlatformProjectRecord extends PlatformProjectStorageRecord {
  /** @deprecated Compatibility display field. Never use as an authorization decision. */
  role: PlatformProjectRole;
  /** Server-derived request-principal access. Never persist or accept this as authority. */
  effectiveAccess?: PlatformProjectEffectiveAccess;
}

export interface PlatformProjectResourceFileMetadata {
  projectId: string;
  resourceId: string;
  fileId: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  createdBy: string;
}

export interface PlatformProjectResourceFileLookupResponse {
  ok: true;
  kind: "platform_project_resource_file_lookup";
  generatedAt: string;
  sha256: string;
  item: PlatformProjectResourceFileMetadata | null;
}

export type PlatformProjectResourceFileRecord = PlatformProjectResourceFileMetadata;

export type PlatformProjectResourceFileTransactionType = "SNAPSHOT" | "APPEND" | "UPDATE" | "DELETE";
export type PlatformProjectResourceFileTransactionStatus = "open" | "committed" | "aborted";

export interface PlatformProjectResourceFileTransactionRecord {
  projectId: string;
  resourceId: string;
  transactionId: string;
  transactionType: PlatformProjectResourceFileTransactionType;
  status: PlatformProjectResourceFileTransactionStatus;
  committedAt: string;
  createdAt: string;
  createdBy: string;
  fileCount: number;
  kernel?: PlatformDatasetKernelTransaction;
}

export interface PlatformProjectResourceFileBranchRecord {
  projectId: string;
  resourceId: string;
  branchName: string;
  transactionId?: string;
  transactionCommittedAt?: string;
  parentBranchName?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  kernel?: PlatformDatasetKernelMetadata;
}

export type PlatformProjectResourceFileStorageReadSurfaceSource =
  | "project_resource_file_active_view"
  | "project_resource_file_transaction_log"
  | "project_resource_file_branch_lineage"
  | "project_resource_file_branch_view"
  | "project_resource_file_compaction_transaction";

export interface PlatformProjectResourceFileStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: PlatformProjectResourceFileStorageReadSurfaceSource;
}

export interface PlatformProjectResourceFileStorageKernelMetadata {
  readSurface: PlatformProjectResourceFileStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformProjectResourceFileDatasetKernelReadDiagnostic;
}

export interface PlatformProjectResourceFileDatasetKernelReadDiagnostic {
  kind: "project_resource_file_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export type PlatformProjectResourcePlacement = "files" | "autosaved" | "reference";

export type PlatformProjectResourceReference =
  | {
      kind: "file";
      projectId: string;
      resourceId: string;
    }
  | {
      kind: "external";
      url: string;
    };

export interface PlatformProjectResourceRecord {
  resourceId: string;
  projectId: string;
  name: string;
  kind: PlatformProjectResourceKind;
  resourceType: string;
  status: PlatformProjectResourceStatus;
  icon: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  tags: string[];
  placement?: PlatformProjectResourcePlacement;
  reference?: PlatformProjectResourceReference;
  section?: string;
  sourceUrl?: string;
  fileCount?: number;
  fileNames?: string[];
  files?: PlatformProjectResourceFileMetadata[];
  metadata?: Record<string, unknown>;
}

export interface PlatformProjectCreateRequest {
  idempotencyKey?: string;
  name?: string;
  description?: string;
  actor?: string;
  tags?: unknown;
  members?: unknown;
  ontologyResourceAccess?: unknown;
  resourceReadAccess?: unknown;
  metadata?: unknown;
}

export interface PlatformProjectUpdateRequest {
  expectedUpdatedAt?: string;
  /** Replace confirmed project units, or null to withdraw; requires expectedUpdatedAt. */
  cadUnitPolicy?: CadProjectUnitPolicyUpdate | null;
  name?: string;
  description?: string | null;
  status?: string;
  actor?: string;
  tags?: unknown;
  ontologyResourceAccess?: unknown;
  resourceReadAccess?: unknown;
  metadata?: unknown;
}

export interface PlatformProjectResourceCreateRequest {
  resourceId?: string;
  name?: string;
  kind?: string;
  resourceType?: string;
  icon?: string;
  status?: string;
  section?: string;
  sourceUrl?: string;
  fileCount?: number;
  fileNames?: unknown;
  files?: unknown;
  actor?: string;
  tags?: unknown;
  placement?: string;
  reference?: unknown;
  metadata?: unknown;
}

export interface PlatformProjectResourceUpdateRequest {
  expectedUpdatedAt?: string;
  name?: string;
  kind?: string;
  resourceType?: string;
  status?: string;
  icon?: string;
  section?: string | null;
  sourceUrl?: string | null;
  fileCount?: number | null;
  fileNames?: unknown;
  actor?: string;
  tags?: unknown;
  placement?: string;
  reference?: unknown;
  metadata?: unknown;
  metadataPatch?: unknown;
}

export type PlatformProjectResourceReleaseIssueSeverity = "error" | "warning";

export interface PlatformProjectResourceReleaseIssue {
  code:
    | "duplicate_resource"
    | "resource_not_found"
    | "resource_not_draft"
    | "dependency_not_found"
    | "dependency_not_active"
    | "resource_changed"
    | "approval_not_approved"
    | "release_not_published"
    | "rollback_already_requested"
    | "resource_not_released"
    | "active_dependent"
    | "execution_lock_timeout"
    | "execution_lock_overloaded";
  severity: PlatformProjectResourceReleaseIssueSeverity;
  message: string;
  resourceId?: string;
  dependencyResourceId?: string;
}

export interface PlatformProjectResourceReleaseSnapshot {
  resourceId: string;
  resourceType: string;
  name: string;
  status: PlatformProjectResourceStatus;
  updatedAt: string;
  dependencyResourceIds: string[];
}

export interface PlatformProjectResourceReleaseValidationRequest {
  resourceIds?: unknown;
  actor?: string;
}

export interface PlatformProjectResourceReleaseCreateRequest extends PlatformProjectResourceReleaseValidationRequest {
  title?: string;
  summary?: string;
  notes?: unknown;
}

export interface PlatformProjectResourceReleasePublishRequest {
  actor?: string;
}

export interface PlatformProjectResourceReleaseRollbackRequest {
  actor?: string;
  reason?: string;
  title?: string;
  summary?: string;
}

export interface PlatformProjectResourceReleaseRollbackRecord {
  approvalId: string;
  status: "pending" | "approved" | "rejected" | "rolled_back";
  requestedAt: string;
  reason?: string;
}

export type PlatformProjectResourceReleaseExecutionAction = "publish" | "rollback";
export type PlatformProjectResourceReleaseExecutionOutcome = "committed" | "conflict" | "failed";

export interface PlatformProjectResourceReleaseExecutionRecord {
  transactionId: string;
  releaseId: string;
  projectId: string;
  action: PlatformProjectResourceReleaseExecutionAction;
  outcome: PlatformProjectResourceReleaseExecutionOutcome;
  mode: "atomic";
  actor: string;
  approvalId: string;
  resourceIds: string[];
  resourceCount: number;
  operationCount: number;
  startedAt: string;
  completedAt: string;
  issues?: PlatformProjectResourceReleaseIssue[];
  error?: string;
  sequence?: number;
}

export interface PlatformProjectResourceReleaseTransactionRecord extends PlatformProjectResourceReleaseExecutionRecord {
  outcome: "committed";
  mode: "atomic";
  committedAt: string;
}

export interface PlatformProjectResourceReleaseValidationResponse {
  ok: true;
  kind: "platform_project_resource_release_validation";
  generatedAt: string;
  projectId: string;
  valid: boolean;
  snapshots: PlatformProjectResourceReleaseSnapshot[];
  issues: PlatformProjectResourceReleaseIssue[];
}

export interface PlatformProjectResourceReleaseResponse {
  ok: true;
  kind: "platform_project_resource_release";
  generatedAt: string;
  releaseId: string;
  approvalId: string;
  projectId: string;
  status: "pending" | "approved" | "rejected" | "published" | "rolled_back";
  snapshots: PlatformProjectResourceReleaseSnapshot[];
  issues: PlatformProjectResourceReleaseIssue[];
  resources?: PlatformProjectResourceRecord[];
  rollback?: PlatformProjectResourceReleaseRollbackRecord;
  transaction?: PlatformProjectResourceReleaseTransactionRecord;
  executions?: PlatformProjectResourceReleaseExecutionRecord[];
}

export interface PlatformProjectResourceReleaseListResponse {
  ok: true;
  kind: "platform_project_resource_releases";
  generatedAt: string;
  projectId: string;
  total: number;
  executionSummary: {
    total: number;
    committed: number;
    conflict: number;
    failed: number;
    requiresReview: number;
    lastCompletedAt?: string;
  };
  releases: PlatformProjectResourceReleaseResponse[];
}

export interface PlatformProjectResourceArchiveRequest {
  actor?: string;
}

export interface PlatformProjectResourceFileAppendRequest {
  actor?: string;
  files?: unknown;
}

export interface PlatformProjectResourceFileReplaceRequest {
  actor?: string;
  expectedUpdatedAt?: string;
  transactionId?: string;
  files?: unknown;
  activationEvidence?: Record<string, unknown>;
}

export interface PlatformProjectResourceFileStageRequest {
  actor?: string;
  expectedUpdatedAt?: string;
  files?: unknown;
}

export interface PlatformProjectResourceFileCandidateResponse {
  ok: true;
  kind: "platform_project_resource_file_candidate";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  baseUpdatedAt: string;
  branchName: string;
  transaction: PlatformProjectResourceFileTransactionRecord;
  files: PlatformProjectResourceFileRecord[];
}

export interface PlatformProjectResourceFileCompactionRequest {
  actor?: string;
}

export interface PlatformProjectResourceFileBranchCreateRequest {
  actor?: string;
  branchName?: string;
  transactionId?: string | null;
  parentBranchName?: string | null;
}

export interface PlatformProjectListResponse extends PageEnvelope<PlatformProjectRecord> {
  ok: true;
  kind: "platform_projects";
  generatedAt: string;
  total: number;
}

export interface PlatformProjectResponse {
  ok: true;
  kind: "platform_project";
  generatedAt: string;
  project: PlatformProjectRecord | null;
}

export interface PlatformProjectActivityItem {
  eventId: string;
  eventType: string;
  createdAt: string;
  actor?: string;
  resourceId?: string;
  resourceType?: string;
  resourceKind?: PlatformProjectResourceKind;
  status?: PlatformProjectStatus | PlatformProjectResourceStatus;
}

export interface PlatformProjectActivityResponse extends PageEnvelope<PlatformProjectActivityItem> {
  ok: true;
  kind: "platform_project_activity";
  generatedAt: string;
  projectId: string;
}

export interface PlatformProjectMemberListResponse {
  ok: true;
  kind: "platform_project_members";
  generatedAt: string;
  total: number;
  members: PlatformProjectMemberRecord[];
}

export interface PlatformProjectPrincipalDirectoryResponse extends PageEnvelope<PlatformProjectPrincipalRecord> {
  ok: true;
  kind: "platform_project_principals";
  generatedAt: string;
  total: number;
}

export interface PlatformProjectPrincipalDirectoryQuery {
  limit?: number;
  cursor?: string;
  search?: string;
  principalType?: PlatformProjectPrincipalType;
  status?: PlatformProjectPrincipalRecord["status"];
}

export interface PlatformProjectResourceListResponse extends PageEnvelope<PlatformProjectResourceRecord> {
  ok: true;
  kind: "platform_project_resources";
  generatedAt: string;
  total: number;
}

export interface PlatformProjectResourceTypeListResponse {
  ok: true;
  kind: "platform_project_resource_types";
  generatedAt: string;
  total: number;
  resourceTypes: PlatformProjectResourceTypeDescriptor[];
}

export interface PlatformProjectResourceResponse {
  ok: true;
  kind: "platform_project_resource";
  generatedAt: string;
  resource: PlatformProjectResourceRecord;
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: PlatformDatasetKernelActiveView;
}

export interface PlatformProjectResourceFileResponse extends PageEnvelope<PlatformProjectResourceFileRecord> {
  ok: true;
  kind: "platform_project_resource_files";
  generatedAt: string;
  total: number;
  totalMode?: "exact" | "lower_bound";
  branchName?: string;
  fallbackBranchNames?: string[];
  resolvedBranchName?: string;
  kernel?: PlatformDatasetKernelActiveViewReadModel;
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}

export type PlatformProjectResourceFileListResponse = PlatformProjectResourceFileResponse;

export interface PlatformProjectResourceFileWriteResponse extends PlatformProjectResourceFileResponse {
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface PlatformProjectResourceFileTransactionResponse extends PageEnvelope<PlatformProjectResourceFileTransactionRecord> {
  ok: true;
  kind: "platform_project_resource_file_transactions";
  generatedAt: string;
  total: number;
  totalMode?: "exact" | "lower_bound";
  kernel?: PlatformDatasetKernelTransactionReadModel;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}

export interface PlatformProjectResourceFileBranchListResponse extends PageEnvelope<PlatformProjectResourceFileBranchRecord> {
  ok: true;
  kind: "platform_project_resource_file_branches";
  generatedAt: string;
  total: number;
  totalMode?: "exact" | "lower_bound";
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}

export interface PlatformProjectResourceFileBranchResponse {
  ok: true;
  kind: "platform_project_resource_file_branch";
  generatedAt: string;
  branch: PlatformProjectResourceFileBranchRecord;
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}

export interface PlatformProjectResourceFileCompactionResponse {
  ok: true;
  kind: "platform_project_resource_file_compaction";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  transactionId: string;
  fileCount: number;
  kernel?: PlatformDatasetKernelTransaction;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}

export function stringProjectId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
export * from "./tabular_file_schema.js";
