import type { PageEnvelope } from "./pagination.js";

export type ControlPanelModuleCategory =
  | "ai"
  | "identity"
  | "runtime"
  | "data"
  | "governance"
  | "plugins"
  | "system";

export type ControlPanelModuleStatus = "ready" | "preview" | "disabled";

export interface ControlPanelModuleDescriptor {
  moduleId: string;
  title: string;
  description: string;
  category: ControlPanelModuleCategory;
  icon: string;
  route: string;
  capabilityIds: string[];
  tags: string[];
  status: ControlPanelModuleStatus;
  order: number;
  readPermission?: string;
  managePermission?: string;
}

export interface ControlPanelModulesResponse {
  ok: true;
  kind: "control_panel_modules";
  generatedAt: string;
  modules: ControlPanelModuleDescriptor[];
}

export interface ControlPanelSettingsResponse<TSettings = unknown, TEffective = unknown> {
  ok: true;
  kind: "control_panel_settings";
  generatedAt: string;
  module: ControlPanelModuleDescriptor;
  settings: TSettings;
  effective?: TEffective;
}

export interface ControlPanelSettingsUpdateRequest<TSettings = unknown> {
  settings: TSettings;
  actor?: string;
}

export type MapUnitSystem = "metric" | "imperial" | "nautical";
export type MapDefaultTimeSelectionMode = "latest" | "relative";

export const DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD = 1_500;

export interface ControlPanelMapSettings {
  schemaVersion: 1;
  defaultViewport: {
    longitude: number;
    latitude: number;
    zoom: number;
  };
  defaultTimeSelection: {
    mode: MapDefaultTimeSelectionMode;
    relativeDurationHours: number;
  };
  defaultUnitSystem: MapUnitSystem;
  dataLoading: {
    defaultPollingIntervalSeconds: number;
    minimumPollingIntervalSeconds: number;
    defaultTimeSeriesPointCount: number;
    maximumTimeSeriesPointCount: number;
    objectSearchLimit: number;
    searchAroundLimit: number;
    objectTileAutoThreshold: number;
    automaticObjectSearch: boolean;
  };
  baseMaps: {
    platformManagedEnabled: boolean;
  };
  updatedAt?: string;
  updatedBy?: string;
}

export interface ControlPanelMapSettingsResponse
  extends ControlPanelSettingsResponse<ControlPanelMapSettings, ControlPanelMapSettings> {}

export type ControlPanelApprovalStatus = "pending" | "approved" | "rejected";

export interface ControlPanelApprovalReviewException {
  kind: "platform_admin_self_approval";
  actorPrincipalId: string;
  reason: string;
}

export interface ControlPanelApprovalRecord {
  approvalId: string;
  kind: "control_panel_approval";
  moduleId: string;
  title: string;
  status: ControlPanelApprovalStatus;
  createdAt: string;
  updatedAt: string;
  requestedAt: string;
  requestedBy?: string;
  requestedByPrincipalId?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedByPrincipalId?: string;
  reviewedByRoles?: string[];
  reviewedByGroups?: string[];
  reviewException?: ControlPanelApprovalReviewException;
  summary?: string;
  notes?: string[];
  payload?: Record<string, unknown>;
  consumption?: ControlPanelApprovalConsumption;
}

export interface ControlPanelApprovalConsumption {
  consumer: string;
  idempotencyKey: string;
  consumedAt: string;
  consumedBy: string;
  evidence?: Record<string, unknown>;
}

export interface ControlPanelApprovalListCursor {
  createdAt: string;
  approvalId: string;
}

export interface ControlPanelApprovalListQuery {
  projectId?: string;
  limit?: number;
  status?: ControlPanelApprovalStatus;
  moduleId?: string;
  cursor?: ControlPanelApprovalListCursor;
}

export interface ControlPanelApprovalsResponse extends PageEnvelope<ControlPanelApprovalRecord, ControlPanelApprovalListCursor> {
  ok: true;
  kind: "control_panel_approvals";
  generatedAt: string;
  summary: {
    total: number;
    byStatus: Record<ControlPanelApprovalStatus, number>;
  };
}

export interface ControlPanelApprovalCreateRequest {
  moduleId: string;
  title: string;
  requestedBy?: string;
  requestedByPrincipalId?: string;
  summary?: string;
  notes?: string[];
  payload?: Record<string, unknown>;
}

export interface ControlPanelApprovalDecisionRequest {
  actor?: string;
  actorPrincipalId?: string;
  actorAliases?: string[];
  actorRoles?: string[];
  actorGroups?: string[];
  actorIsPlatformAdmin?: boolean;
  allowSelfApproval?: boolean;
  selfApprovalReason?: string;
  notes?: string[];
  expectedStatus?: ControlPanelApprovalStatus;
  expectedUpdatedAt?: string;
}

export interface ControlPanelApprovalConsumeRequest {
  consumer: string;
  idempotencyKey: string;
  actor?: string;
  evidence?: Record<string, unknown>;
  expectedUpdatedAt?: string;
}

export interface ControlPanelApprovalResponse {
  ok: true;
  kind: "control_panel_approval";
  generatedAt: string;
  approval: ControlPanelApprovalRecord;
}

/**
 * A retention request is deliberately a read-only proposal.  The Control
 * Panel creates the approval record from this server-generated shape; the
 * browser never supplies the policy or its selectors.
 */
export interface ControlPanelDataConnectionRetentionRequest {
  requestId: string;
  status: "pending_approval";
  policy: Record<string, unknown>;
  policyDigest: string;
  scope: {
    organizationId: string;
    spaceId: string;
    namespace: string;
    projectId?: string;
    sourceId?: string;
    targetDatasetId: string;
    scheduleId?: string;
    syncName?: string;
    sourceName?: string;
  };
  selectors: {
    dataset: { mode: "select"; datasetIds: string[] };
    transaction: { mode: "select"; transactionTypes: string[] };
    latestView: "protected";
  };
  officialAlignment: {
    policyScope: "space";
    datasetSelectorMode: "select";
    latestViewProtection: "protected_by_default";
    customPolicyLimitPerSpace: number;
  };
  approvalRequest: {
    moduleId: "data-connection-retention";
    title: string;
    summary: string;
    notes: string[];
    payload: Record<string, unknown>;
  };
  sourceEvidence: Record<string, unknown>;
  existingApprovalId?: string;
  existingApprovalStatus?: ControlPanelApprovalStatus;
}

export interface ControlPanelDataConnectionRetentionRequestsResponse {
  ok: true;
  kind: "control_panel_data_connection_retention_requests";
  generatedAt: string;
  source: {
    diagnostic: "db:storage:status";
    diagnosticStatus?: string;
    readOnly: true;
    archiveOrDeletePerformed: false;
  };
  summary: {
    inputCandidates: number;
    ignoredCandidates: number;
    proposedRequests: number;
    blockedCandidates: number;
    spaces: number;
  };
  requests: ControlPanelDataConnectionRetentionRequest[];
  blockedCandidates: Array<Record<string, unknown>>;
}
