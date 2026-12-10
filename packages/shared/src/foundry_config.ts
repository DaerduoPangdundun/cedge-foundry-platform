import type {
  OntologyRegistryResponse,
  OntologyActiveVersion,
  OntologyProjectBinding,
  OntologyWorkingStateMetadata,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateResourceReview
} from "./ontology.js";
import type { PageEnvelope } from "./pagination.js";

export type FoundryConfigDraftKind =
  | "ontology_object_type"
  | "ontology"
  | "action_type"
  | "governance"
  | "workspace";

export type FoundryConfigDraftStatus = "draft" | "validated" | "in_review" | "published" | "rejected";

export type FoundryConfigOntologyPromotionDraftKind = "ontology_object_type" | "ontology";

export type FoundryConfigOntologyPromotionValidationField =
  | "draft"
  | "objectTypes"
  | "links"
  | "dataSources"
  | "sourceMappings"
  | "queryPatterns"
  | "sharedProperties"
  | "groups"
  | "interfaces"
  | "valueTypes"
  | "ontologyCodeRepositories"
  | "properties"
  | "governance";

export interface FoundryConfigOntologyPromotionValidationIssue {
  severity: "error" | "warning";
  field: FoundryConfigOntologyPromotionValidationField;
  value: string;
  message: string;
  resource?: OntologyWorkingStateResourceRef;
}

export interface FoundryConfigOntologyPromotionPromoted {
  objectTypeIds: string[];
  linkIds: string[];
  dataSourceIds: string[];
  sourceMappingIds: string[];
  queryPatternIds: string[];
  sharedPropertyIds: string[];
  groupIds: string[];
  interfaceIds: string[];
  valueTypeIds: string[];
  ontologyCodeRepositoryIds: string[];
}

export interface FoundryConfigOntologyPromotionValidationResult {
  ok: boolean;
  generatedAt: string;
  draftId?: string;
  draftKind: string;
  summary: {
    objectTypes: number;
    links: number;
    dataSources: number;
    sourceMappings: number;
    queryPatterns: number;
    sharedProperties: number;
    groups: number;
    interfaces: number;
    valueTypes: number;
    ontologyCodeRepositories: number;
    errors: number;
    warnings: number;
  };
  promoted: FoundryConfigOntologyPromotionPromoted;
  issues: FoundryConfigOntologyPromotionValidationIssue[];
}

export interface FoundryConfigValidation {
  ok: boolean;
  checkedAt: string;
  errors: string[];
  warnings: string[];
  promotion?: FoundryConfigOntologyPromotionValidationResult;
}

export interface FoundryConfigProjectBinding {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
}

export interface FoundryConfigDraftRecord {
  draftId: string;
  kind: FoundryConfigDraftKind;
  title: string;
  status: FoundryConfigDraftStatus;
  revision?: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: FoundryConfigProjectBinding;
  payload: Record<string, unknown>;
  ontologyWorkingState?: OntologyWorkingStateMetadata;
  notes: string[];
  validation?: FoundryConfigValidation;
  review?: {
    requestedBy?: string;
    requestedAt?: string;
    reviewer?: string;
    changeTicket?: string;
    notes?: string[];
    rejectedBy?: string;
    rejectedAt?: string;
    approvedBy?: string;
    approvedAt?: string;
    resourceReviews?: OntologyWorkingStateResourceReview[];
  };
  publishedAt?: string;
  publishedBy?: string;
  publishedVersion?: string;
}

export interface FoundryConfigDraftCreateRequest {
  kind?: FoundryConfigDraftKind;
  title?: string;
  payload?: unknown;
  objectType?: unknown;
  createdBy?: string;
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: FoundryConfigProjectBinding;
  notes?: string[];
  impact?: unknown;
  deletionImpact?: unknown;
}

export interface FoundryConfigTransitionRequest {
  actor?: string;
  reviewer?: string;
  approvedBy?: string;
  changeTicket?: string;
  notes?: string[];
  expectedStatus?: FoundryConfigDraftStatus;
  expectedUpdatedAt?: string;
  expectedRevision?: number;
}

export interface FoundryConfigDraftResponse {
  draft: FoundryConfigDraftRecord;
  ontologyVersion?: OntologyActiveVersion;
  writeProjection?: import("./platform_dataset_kernel.js").PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: import("./platform_dataset_kernel.js").PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: import("./platform_dataset_kernel.js").PlatformDatasetKernelActiveView;
  materializationStatus?: "ready" | "refresh_pending" | "not_required";
  warnings?: string[];
}

export interface FoundryConfigDraftValidationResponse {
  draft: FoundryConfigDraftRecord;
  validation: FoundryConfigValidation;
}

export type FoundryConfigDraftsResponse = PageEnvelope<FoundryConfigDraftRecord>;

export interface FoundryConfigWorkspaceOptions {
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface FoundryConfigWorkspaceResponse {
  ok: true;
  kind: "foundry_config_workspace";
  generatedAt: string;
  root: string;
  summary: Record<FoundryConfigDraftStatus | "total", number>;
  latestPublished?: Record<string, unknown>;
  drafts: FoundryConfigDraftRecord[];
  capabilities: string[];
  nextActions: string[];
}

export interface FoundryConfigOntologyOverlayPromotionMetadata {
  artifactId: string;
  digestAlgorithm: "sha256";
  digest: string;
  signature?: {
    algorithm: "hmac-sha256";
    keyId: string;
    signedAt: string;
    signedBy: string;
    signature: string;
  };
}

export interface FoundryConfigOntologyOverlayArtifactEvaluation {
  artifactId: string;
  digestAlgorithm: "sha256";
  digest: string;
  digestVerified: boolean;
  signaturePolicy: "optional" | "required";
  signatureConfigured: boolean;
  signatureProvided: boolean;
  signatureVerified: boolean;
  keyId?: string;
  signedAt?: string;
  signedBy?: string;
}

export interface FoundryConfigOntologyOverlayBundle {
  ok: true;
  kind: "foundry_config_ontology_overlay_bundle";
  version: "foundry-config-ontology-overlays-v1";
  generatedAt: string;
  namespace: string;
  source: "foundry-config";
  promotion: FoundryConfigOntologyOverlayPromotionMetadata;
  summary: {
    overlays: number;
    ontologyObjectTypeDrafts: number;
    ontologyDrafts: number;
    latestPublishedAt?: string;
    latestPublishedVersion?: string;
  };
  overlays: FoundryConfigDraftRecord[];
}

export interface FoundryConfigOntologyOverlayImportRequest {
  bundle?: unknown;
  actor?: string;
  approvedBy?: string;
  approvalId?: string;
  changeTicket?: string;
  notes?: string[];
  requireSignature?: boolean;
  requireApproval?: boolean;
  requireChangeTicket?: boolean;
  requireSeparateImporter?: boolean;
  approvalTtlSeconds?: number;
  expiresAt?: string;
  approvalExpiresAt?: string;
  sourceRuntimeId?: string;
  targetRuntimeId?: string;
  environment?: string;
}

export interface FoundryConfigOntologyOverlayApprovalRecord {
  approvalId: string;
  kind: "foundry_config_ontology_overlay_approval";
  status: "approved" | "imported";
  createdAt: string;
  updatedAt: string;
  approvedAt: string;
  approvedBy: string;
  expiresAt?: string;
  changeTicket?: string;
  notes: string[];
  artifact: FoundryConfigOntologyOverlayArtifactEvaluation;
  policy?: {
    requireSignature: boolean;
    requireChangeTicket?: boolean;
    requireSeparateImporter?: boolean;
    sourceRuntimeId?: string;
    targetRuntimeId?: string;
    environment?: string;
  };
  preview: {
    generatedAt: string;
    targetOntology?: FoundryConfigOntologyOverlayImportPreview["targetOntology"];
    overlays: number;
    promoted: FoundryConfigOntologyPromotionPromoted;
    diff: FoundryConfigOntologyOverlayImportPreview["diff"]["summary"];
    warnings: string[];
  };
  importedAt?: string;
  importedBy?: string;
  imported?: number;
}

export interface FoundryConfigOntologyOverlayApprovalResponse {
  ok: boolean;
  kind: "foundry_config_ontology_overlay_approval";
  approvedAt: string;
  approvedBy: string;
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  preview: FoundryConfigOntologyOverlayImportPreview;
  errors: string[];
  warnings: string[];
}

export interface FoundryConfigOntologyOverlayApprovalsResponse {
  approvals: FoundryConfigOntologyOverlayApprovalRecord[];
}

interface FoundryConfigOntologyOverlayImportResultBase {
  kind: "foundry_config_ontology_overlay_import";
  importedAt: string;
  importedBy: string;
  imported: number;
  skipped: number;
  artifact?: FoundryConfigOntologyOverlayArtifactEvaluation;
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  errors: string[];
  warnings: string[];
  latestPublishedAt?: string;
  latestPublishedVersion?: string;
  refresh?: unknown;
}

export interface FoundryConfigOntologyOverlayImportSuccessResult extends FoundryConfigOntologyOverlayImportResultBase {
  ok: true;
  errors: [];
  writeProjection: import("./platform_dataset_kernel.js").PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: import("./platform_dataset_kernel.js").PlatformDatasetKernelProjectionPublishReceipt;
  activeView: import("./platform_dataset_kernel.js").PlatformDatasetKernelActiveView;
}

export interface FoundryConfigOntologyOverlayImportFailureResult extends FoundryConfigOntologyOverlayImportResultBase {
  ok: false;
}

export interface FoundryConfigOntologyOverlayImportSkippedResult extends FoundryConfigOntologyOverlayImportResultBase {
  ok: true;
  imported: 0;
  errors: [];
}

export type FoundryConfigOntologyOverlayImportResult =
  | FoundryConfigOntologyOverlayImportSuccessResult
  | FoundryConfigOntologyOverlayImportSkippedResult
  | FoundryConfigOntologyOverlayImportFailureResult;

export interface FoundryConfigOntologyOverlayImportConflictRecordSummary {
  draftId: string;
  kind: FoundryConfigDraftKind;
  title: string;
  publishedAt?: string;
  publishedVersion?: string;
}

export interface FoundryConfigOntologyOverlayImportConflict {
  kind: "draft" | "published";
  source: "bundle" | "store";
  id: string;
  draftId: string;
  publishedRecordId?: string;
  publishedVersion?: string;
  existing: FoundryConfigOntologyOverlayImportConflictRecordSummary;
  candidate: FoundryConfigOntologyOverlayImportConflictRecordSummary;
}

export type FoundryConfigOntologyOverlayDiffChange = "added" | "updated" | "deleted" | "unchanged";

export interface FoundryConfigOntologyOverlayDiffEntry {
  id: string;
  change: FoundryConfigOntologyOverlayDiffChange;
}

export interface FoundryConfigOntologyOverlayDiffSection {
  added: number;
  updated: number;
  deleted: number;
  unchanged: number;
  total: number;
  entries: FoundryConfigOntologyOverlayDiffEntry[];
}

export interface FoundryConfigOntologyOverlayImportPreview {
  ok: boolean;
  kind: "foundry_config_ontology_overlay_import_preview";
  generatedAt: string;
  targetOntology?: {
    version: string;
    configured: boolean;
    mode: OntologyRegistryResponse["configuration"]["mode"];
  };
  overlays: number;
  artifact: FoundryConfigOntologyOverlayArtifactEvaluation;
  approvalPolicy?: {
    requireApproval: boolean;
    requireChangeTicket: boolean;
    requireSeparateImporter: boolean;
    requireRuntimeBinding: boolean;
    approvalTtlSeconds?: number;
    sourceRuntimeId?: string;
    targetRuntimeId?: string;
    environment?: string;
  };
  errors: string[];
  warnings: string[];
  promoted: FoundryConfigOntologyPromotionPromoted;
  diff: {
    objectTypes: FoundryConfigOntologyOverlayDiffSection;
    links: FoundryConfigOntologyOverlayDiffSection;
    dataSources: FoundryConfigOntologyOverlayDiffSection;
    queryPatterns: FoundryConfigOntologyOverlayDiffSection;
    sharedProperties: FoundryConfigOntologyOverlayDiffSection;
    groups: FoundryConfigOntologyOverlayDiffSection;
    interfaces: FoundryConfigOntologyOverlayDiffSection;
    valueTypes: FoundryConfigOntologyOverlayDiffSection;
    ontologyCodeRepositories: FoundryConfigOntologyOverlayDiffSection;
    summary: {
      added: number;
      updated: number;
      deleted: number;
      unchanged: number;
      total: number;
    };
  };
}

export interface FoundryConfigOntologyProjectionRebuildResult {
  ok: true;
  kind: "foundry_config_ontology_projection_rebuild";
  generatedAt: string;
  namespace: string;
  persistence: "postgres";
  writeProjection: import("./platform_dataset_kernel.js").PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: import("./platform_dataset_kernel.js").PlatformDatasetKernelProjectionPublishReceipt;
  activeView: import("./platform_dataset_kernel.js").PlatformDatasetKernelActiveView;
  overlays: number;
  projectedDefinitions: number;
  warnings: string[];
  refresh?: unknown;
}

export interface FoundryConfigObjectTypeDeletePolicyItem {
  kind?: string;
  id?: string;
  label?: unknown;
  reason?: string;
  action?: string;
  producer?: string;
}

export interface FoundryConfigObjectTypeDeleteImpact extends Record<string, unknown> {
  objectCount?: number;
  objectCountStatus?: "ready" | "indexing" | "stale" | "unavailable";
  deletionPolicy?: {
    canPublish?: boolean;
    blockingDependencies?: FoundryConfigObjectTypeDeletePolicyItem[];
    transitionTasks?: FoundryConfigObjectTypeDeletePolicyItem[];
  };
}

export interface FoundryConfigObjectTypeDeletePreflightResponse {
  ok: true;
  kind: "foundry_config_object_type_delete_preflight";
  generatedAt: string;
  objectTypeId: string;
  objectTypeLabel: string;
  canCreateDraft: boolean;
  deletionImpact: FoundryConfigObjectTypeDeleteImpact;
  validation: FoundryConfigValidation;
}

export interface FoundryConfigObjectTypeDeleteBinding {
  objectTypeId: string;
  resourceId?: string;
  resourceType?: string;
}

export interface FoundryConfigObjectTypesDeleteRequest extends FoundryConfigDraftCreateRequest {
  objectTypeIds: string[];
  objectTypeBindings?: FoundryConfigObjectTypeDeleteBinding[];
}

export interface FoundryConfigObjectTypesDeletePreflightItem {
  objectTypeId: string;
  objectTypeLabel: string;
  deletionImpact: FoundryConfigObjectTypeDeleteImpact;
  projectBinding?: OntologyProjectBinding;
}

export interface FoundryConfigObjectTypesDeletePreflightResponse {
  ok: true;
  kind: "foundry_config_object_types_delete_preflight";
  generatedAt: string;
  objectTypes: FoundryConfigObjectTypesDeletePreflightItem[];
  canCreateDraft: boolean;
  deletionImpact: FoundryConfigObjectTypeDeleteImpact & {
    objectTypeIds: string[];
    objectTypeCount: number;
    linkTypeCount: number;
    queryPatternCount: number;
  };
  validation: FoundryConfigValidation;
}

export interface FoundryConfigOntologyResourcesDeleteRequest extends FoundryConfigObjectTypesDeleteRequest {
  actionTypeIds: string[];
  linkTypeIds?: string[];
}

export interface FoundryConfigOntologyResourceDeleteActionItem {
  actionTypeId: string;
  actionTypeLabel: string;
  objectTypeIds: string[];
}

export interface FoundryConfigOntologyResourcesDeletePreflightResponse {
  ok: true;
  kind: "foundry_config_ontology_resources_delete_preflight";
  generatedAt: string;
  objectTypes: FoundryConfigObjectTypesDeletePreflightItem[];
  actionTypes: FoundryConfigOntologyResourceDeleteActionItem[];
  canCreateDraft: boolean;
  deletionImpact: FoundryConfigObjectTypeDeleteImpact & {
    objectTypeIds: string[];
    actionTypeIds: string[];
    linkTypeIds: string[];
    objectTypeCount: number;
    actionTypeCount: number;
    linkTypeCount: number;
    resourceCount: number;
    queryPatternCount: number;
  };
  validation: FoundryConfigValidation;
}
