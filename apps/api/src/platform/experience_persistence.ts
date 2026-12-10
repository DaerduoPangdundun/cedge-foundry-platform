import type { ControlPanelApprovalRecord, ControlPanelApprovalStatus } from "#shared/control-panel";
import type {
  MarketplaceInstallation,
  MarketplaceInstallationPageCursor,
  MarketplaceInstallStatus
} from "#shared/marketplace";
import type { PlatformDatasetKernelMarketplaceInstallationViewSummary } from "#shared/platform-dataset-kernel";
import type { WorkshopDraftRecord, WorkshopPublishedAppRecord } from "#shared/workshop";
import type { PlatformProjectContextFilters } from "./projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "./tenancy/platform_tenant_scope.js";

export type ExperienceListFilters = PlatformProjectContextFilters & PlatformTenantScope;

export interface MarketplaceInstallationUpsertOperation extends PlatformTenantScope {
  kind: "marketplace-installation.upsert";
  namespace: string;
  installation: MarketplaceInstallation;
}

export type MarketplaceInstallationCursor = MarketplaceInstallationPageCursor;

export interface MarketplaceInstallationPageOptions extends ExperienceListFilters {
  limit?: number;
  cursor?: MarketplaceInstallationCursor;
  status?: MarketplaceInstallStatus;
  statuses?: MarketplaceInstallStatus[];
  productId?: string;
  installationId?: string;
  foundryProductOnly?: boolean;
  /** Internal scheduler filter; never populated from public route query parameters. */
  foundryProductReportDueAt?: string;
}

export interface MarketplaceInstallationPage {
  installations: MarketplaceInstallation[];
  nextCursor?: MarketplaceInstallationCursor;
}

export interface MarketplacePluginInstallationAuthorityOptions {
  organizationId: string;
  spaceId: string;
  projectId: string;
  pluginId: string;
  module: string;
  exportName?: string;
  moduleSha256?: string;
  descriptorVersion?: string;
}

export interface WorkshopDraftUpsertOperation extends PlatformTenantScope {
  kind: "workshop-draft.upsert";
  namespace: string;
  draft: WorkshopDraftRecord;
}

export interface WorkshopDraftDeleteOperation extends PlatformTenantScope {
  kind: "workshop-draft.delete";
  namespace: string;
  draftId: string;
  projectId: string;
  resourceId: string;
}

export interface WorkshopPublishedAppUpsertOperation extends PlatformTenantScope {
  kind: "workshop-published-app.upsert";
  namespace: string;
  app: WorkshopPublishedAppRecord;
  expectedDraft?: { version: number; payloadSha256: string };
  expectedPublishedVersion?: number;
  expectedPublishedStateSha256?: string | null;
}

export interface ControlPanelApprovalUpsertExpectation {
  updatedAt?: string;
  status?: ControlPanelApprovalStatus;
}

export interface ControlPanelApprovalUpsertOperation extends PlatformTenantScope {
  kind: "control-panel-approval.upsert";
  namespace: string;
  approval: ControlPanelApprovalRecord;
  expected?: ControlPanelApprovalUpsertExpectation;
}

export interface ControlPanelApprovalPageCursor {
  createdAt: string;
  approvalId: string;
}

export interface ControlPanelApprovalPageOptions extends PlatformTenantScope {
  projectId?: string;
  limit?: number;
  status?: ControlPanelApprovalStatus;
  moduleId?: string;
  cursor?: ControlPanelApprovalPageCursor;
}

export interface ControlPanelApprovalPage {
  approvals: ControlPanelApprovalRecord[];
  nextCursor?: ControlPanelApprovalPageCursor;
}

export interface ControlPanelApprovalCounts extends Record<ControlPanelApprovalStatus, number> {
  total: number;
}

export interface PlatformExperiencePersistence {
  getMarketplacePluginInstallationAuthority(namespace: string, options: MarketplacePluginInstallationAuthorityOptions): Promise<MarketplaceInstallation | null>;
  listMarketplaceInstallations(namespace: string, limit?: number, filters?: ExperienceListFilters): Promise<MarketplaceInstallation[]>;
  listMarketplaceInstallationsPage(namespace: string, options?: MarketplaceInstallationPageOptions): Promise<MarketplaceInstallationPage>;
  summarizeMarketplaceInstallationView?(
    namespace: string,
    filters: ExperienceListFilters,
    pending: MarketplaceInstallation[]
  ): Promise<PlatformDatasetKernelMarketplaceInstallationViewSummary>;
  getWorkshopDraft(namespace: string, draftId: string, filters?: ExperienceListFilters): Promise<WorkshopDraftRecord | null>;
  listWorkshopDrafts(namespace: string, limit?: number, filters?: ExperienceListFilters): Promise<WorkshopDraftRecord[]>;
  getWorkshopPublishedApp(namespace: string, draftId: string, filters?: ExperienceListFilters): Promise<WorkshopPublishedAppRecord | null>;
  listWorkshopPublishedApps(namespace: string, limit?: number, filters?: ExperienceListFilters): Promise<WorkshopPublishedAppRecord[]>;
  getControlPanelApproval(namespace: string, approvalId: string, tenant?: PlatformTenantScope): Promise<ControlPanelApprovalRecord | null>;
  listControlPanelApprovalPage(namespace: string, options?: ControlPanelApprovalPageOptions): Promise<ControlPanelApprovalPage>;
  countControlPanelApprovals(namespace: string, filters?: Pick<ControlPanelApprovalPageOptions, "projectId" | "moduleId" | "organizationId" | "spaceId">): Promise<ControlPanelApprovalCounts>;
}
