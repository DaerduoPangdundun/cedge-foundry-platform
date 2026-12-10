import type {
  ControlPanelApprovalConsumeRequest,
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse,
  ControlPanelDataConnectionRetentionRequestsResponse,
  ControlPanelModulesResponse,
  ControlPanelSettingsResponse,
  ControlPanelSettingsUpdateRequest
} from "#shared/control-panel";
import type {
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAuditEventsResponse,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthStatusResponse,
  PlatformAuthUser,
  PlatformAuthUsersResponse
} from "#shared/identity";
import type { PlatformPersistenceWriteOperation } from "../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export interface PlatformControlPanelService {
  forTenant(tenant: PlatformTenantScope): PlatformControlPanelService;
  modules(): Promise<ControlPanelModulesResponse>;
  readSettings(moduleId: string, context?: PlatformControlPanelReadContext): Promise<ControlPanelSettingsResponse>;
  writeSettings(moduleId: string, request: ControlPanelSettingsUpdateRequest): Promise<ControlPanelSettingsResponse>;
  approvals(query?: ControlPanelApprovalListQuery): Promise<ControlPanelApprovalsResponse>;
  retentionRequests?(options?: { projectId?: string; limit?: number }): Promise<ControlPanelDataConnectionRetentionRequestsResponse>;
  createRetentionApproval?(request: PlatformControlPanelRetentionApprovalRequest): Promise<ControlPanelApprovalResponse>;
  getApproval?(approvalId: string): Promise<ControlPanelApprovalRecord>;
  createApproval(request: ControlPanelApprovalCreateRequest): Promise<ControlPanelApprovalResponse>;
  consumeApproval?(approvalId: string, request: ControlPanelApprovalConsumeRequest): Promise<ControlPanelApprovalResponse>;
  planApprovalConsumption?(approvalId: string, request: ControlPanelApprovalConsumeRequest): Promise<PlatformControlPanelApprovalConsumptionPlan>;
  decideApproval(approvalId: string, decision: "approved" | "rejected",
    request: ControlPanelApprovalDecisionRequest): Promise<ControlPanelApprovalResponse>;
}

export interface PlatformControlPanelApprovalConsumptionPlan {
  approval: ControlPanelApprovalRecord;
  operations: PlatformPersistenceWriteOperation[];
}

export interface PlatformControlPanelRetentionApprovalRequest {
  requestId: string;
  expectedPolicyDigest: string;
  requestedBy?: string;
  requestedByPrincipalId?: string;
}

export interface PlatformControlPanelReadContext {
  actor?: PlatformAuthUser;
  identityAccess?: PlatformControlPanelIdentityAccessProvider;
}

export interface PlatformControlPanelIdentityAccessProvider {
  auditEvents(actor: PlatformAuthUser, limit?: number): Promise<PlatformAuthAuditEventsResponse>;
  authorizationModel(actor: PlatformAuthUser): Promise<PlatformAuthAuthorizationModelResponse>;
  groups(actor: PlatformAuthUser): Promise<PlatformAuthGroupsResponse>;
  identitySources(actor: PlatformAuthUser): Promise<PlatformAuthIdentitySourcesResponse>;
  serviceAccounts(actor: PlatformAuthUser): Promise<PlatformAuthServiceAccountsResponse>;
  sessions(actor: PlatformAuthUser): Promise<PlatformAuthAdminSessionsResponse>;
  status(): Promise<PlatformAuthStatusResponse>;
  users(actor: PlatformAuthUser): Promise<PlatformAuthUsersResponse>;
}
