import { randomUUID } from "node:crypto";
import {
  DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
  type ControlPanelApprovalCreateRequest,
  type ControlPanelApprovalConsumeRequest,
  type ControlPanelApprovalDecisionRequest,
  type ControlPanelApprovalListQuery,
  type ControlPanelApprovalsResponse,
  type ControlPanelApprovalRecord,
  type ControlPanelApprovalResponse,
  type ControlPanelMapSettings,
  type ControlPanelDataConnectionRetentionRequestsResponse,
  type ControlPanelModuleDescriptor,
  type ControlPanelModulesResponse,
  type ControlPanelSettingsResponse,
  type ControlPanelSettingsUpdateRequest
} from "#shared/control-panel";
import { pageEnvelope } from "#shared";
import type { AipControlSettingsUpdateRequest } from "#shared/aip-control";
import type { RuntimePluginsResponse } from "#shared/runtime";
import type {
  PlatformAuthAuditEventsResponse,
  PlatformAuthApiKeyStatus,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthUser
} from "#shared/identity";
import type {
  PlatformControlPanelIdentityAccessProvider,
  PlatformControlPanelReadContext,
  PlatformControlPanelRetentionApprovalRequest,
  PlatformControlPanelApprovalConsumptionPlan,
  PlatformControlPanelService
} from "./platform_control_panel_contract.js";
import type { PlatformAipControlService, PlatformSystemService } from "../core/runtime/platform_runtime_services.js";
import type { DataConnectionRetentionRequestProvider } from "./data_connection_retention_requests.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../core/persistence/platform_persistence_helpers.js";
import type { PipelineEventReplayGovernanceSchedulerSummary } from "../pipeline/scheduling/event_replay_governance_scheduler.js";
import type {
  PlatformTenantScope,
  ResolvedPlatformTenantScope
} from "../platform/tenancy/platform_tenant_scope.js";

const AIP_SETTINGS_MODULE_ID = "aip-settings";
const MAP_SETTINGS_MODULE_ID = "map";
const PLATFORM_ADMIN_PERMISSION = "platform.admin";
const AUTH_USERS_MANAGE_PERMISSION = "auth.users.manage";
const AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION = "auth.identity-sources.manage";
const AUTH_SESSIONS_MANAGE_PERMISSION = "auth.sessions.manage";
const AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION = "auth.service-accounts.manage";
const AUTH_AUDIT_READ_PERMISSION = "auth.audit.read";
const CONTROL_PANEL_AREA = "control-panel";

export class ControlPanelServiceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface ControlPanelServiceOptions {
  aipControl?: PlatformAipControlService;
  identityAccess?: PlatformControlPanelIdentityAccessProvider;
  persistence?: PlatformPersistenceService;
  pluginRegistry?: () => RuntimePluginsResponse | Promise<RuntimePluginsResponse>;
  pipelineEventReplayGovernanceScheduler?: () => Promise<PipelineEventReplayGovernanceSchedulerSummary>;
  dataConnectionRetention?: DataConnectionRetentionRequestProvider;
  system?: PlatformSystemService;
  tenant?: PlatformTenantScope;
}

export function createControlPanelService(options: ControlPanelServiceOptions): PlatformControlPanelService {
  const modules = controlPanelModules(options);
  const moduleById = new Map(modules.map((module) => [module.moduleId, module]));
  const tenant = options.tenant
    ? requireControlPanelTenantScope(options.tenant)
    : undefined;

  return {
    forTenant: (scope) => createControlPanelService({
      ...options,
      tenant: requireControlPanelTenantScope(scope)
    }),
    modules: async () => ({
      ok: true,
      kind: "control_panel_modules",
      generatedAt: nowIso(),
      modules
    }),
    readSettings: async (moduleId, context) => {
      const module = requiredModule(moduleById, moduleId);
      if (module.moduleId === MAP_SETTINGS_MODULE_ID) {
        const settings = await readMapSettings(
          requireControlPanelPersistence(options.persistence),
          requireBoundControlPanelTenant(tenant)
        );
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings,
          effective: settings
        };
      }
      if (module.moduleId === AIP_SETTINGS_MODULE_ID) {
        const service = requiredAipControl(options);
        const settings = await service.readSettings(requireBoundControlPanelTenant(tenant));
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings,
          effective: service.effectiveSettings(settings)
        };
      }
      if (module.moduleId === "runtime-capabilities" && options.system) {
        const summary = await options.system.summary();
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "runtime_summary",
            health: await options.system.health(),
            summary
          }
        };
      }
      if (module.moduleId === "persistence" && options.persistence) {
        const [health, summary] = await Promise.all([
          options.persistence.ping(),
          options.persistence.summary()
        ]);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "persistence_summary",
            persistence: options.persistence.status(),
            health,
            summary
          }
        };
      }
      if (module.moduleId === "plugin-registry" && options.pluginRegistry) {
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "plugin_registry_summary",
            summary: await options.pluginRegistry()
          }
        };
      }
      const identityAccess = options.identityAccess ?? context?.identityAccess;
      if (module.moduleId === "authentication" && identityAccess) {
        const actor = requiredControlPanelActor(context);
        const identitySources = await identityAccess.identitySources(actor);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "authentication_summary",
            identitySources
          }
        };
      }
      if (module.moduleId === "session-management" && identityAccess) {
        const actor = requiredControlPanelActor(context);
        const sessions = await identityAccess.sessions(actor);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "session_management_summary",
            sessions
          }
        };
      }
      if (module.moduleId === "organization-permissions" && identityAccess) {
        const actor = requiredControlPanelActor(context);
        const [authorizationModel, users, groups] = await Promise.all([
          identityAccess.authorizationModel(actor),
          identityAccess.users(actor),
          identityAccess.groups(actor)
        ]);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "organization_permissions_summary",
            authorizationModel,
            users,
            groups
          }
        };
      }
      if (module.moduleId === "service-accounts" && identityAccess) {
        const actor = requiredControlPanelActor(context);
        const serviceAccounts = await identityAccess.serviceAccounts(actor);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "service_accounts_summary",
            serviceAccounts,
            apiKeys: summarizeServiceAccountApiKeys(serviceAccounts)
          }
        };
      }
      if (module.moduleId === "audit-log" && identityAccess) {
        const actor = requiredControlPanelActor(context);
        const authEvents = await identityAccess.auditEvents(actor, 100);
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            status: module.status,
            surface: "audit_log_summary",
            authEvents,
            summary: summarizeControlPanelAudit(authEvents)
          }
        };
      }
      if (module.moduleId === "pipeline-event-replay" && options.persistence) {
        const directory = await listControlPanelApprovalDirectory(options.persistence, {
          moduleId: "pipeline-event-replay",
          limit: 500
        }, requireBoundControlPanelTenant(tenant));
        const settings = pipelineEventReplayGovernanceSettings(directory.items);
        const backgroundGovernance = await options.pipelineEventReplayGovernanceScheduler?.();
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings: {
            ...settings,
            ...(backgroundGovernance ? { backgroundGovernance } : {})
          }
        };
      }
      return {
        ok: true,
        kind: "control_panel_settings",
        generatedAt: nowIso(),
        module,
        settings: {
          status: module.status,
          surface: module.status === "ready" ? "native_control_panel_page" : "registered_preview",
          message: module.status === "ready"
            ? "This module is implemented as a native Control Panel page. Open the registered module from the Control Panel UI to manage it."
            : "This module is registered in the unified control panel and will expose settings in a later iteration."
        }
      };
    },
    writeSettings: async (moduleId, request) => {
      const module = requiredModule(moduleById, moduleId);
      if (module.moduleId === MAP_SETTINGS_MODULE_ID) {
        const settings = normalizeMapSettings(request.settings, request.actor);
        await writeMapSettings(
          requireControlPanelPersistence(options.persistence),
          requireBoundControlPanelTenant(tenant),
          settings
        );
        return {
          ok: true,
          kind: "control_panel_settings",
          generatedAt: nowIso(),
          module,
          settings,
          effective: settings
        };
      }
      if (module.moduleId !== AIP_SETTINGS_MODULE_ID) {
        throw new ControlPanelServiceError(`Control panel module is read-only: ${moduleId}`, 405);
      }
      const service = requiredAipControl(options);
      const settings = await service.writeSettings({
        ...(request.settings as AipControlSettingsUpdateRequest),
        actor: request.actor
      }, requireBoundControlPanelTenant(tenant));
      return {
        ok: true,
        kind: "control_panel_settings",
        generatedAt: nowIso(),
        module,
        settings,
        effective: service.effectiveSettings(settings)
      };
    },
    approvals: async (query: ControlPanelApprovalListQuery = {}): Promise<ControlPanelApprovalsResponse> => {
      const directory = options.persistence
        ? await listControlPanelApprovalDirectory(
            options.persistence,
            query,
            requireBoundControlPanelTenant(tenant)
          )
        : {
            items: [],
            summary: { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } },
            page: { limit: Math.max(1, Math.min(query.limit ?? 100, 500)), nextCursor: null }
          };
      return {
        ok: true,
        kind: "control_panel_approvals",
        generatedAt: nowIso(),
        ...directory
      };
    },
    ...(options.dataConnectionRetention ? {
      retentionRequests: async (requestOptions: { projectId?: string; limit?: number } = {}): Promise<ControlPanelDataConnectionRetentionRequestsResponse> => {
        const tenantScope = requireBoundControlPanelTenant(tenant);
        const providerResponse = await options.dataConnectionRetention!.list(tenantScope, requestOptions);
        const directory = options.persistence
          ? await listControlPanelApprovalDirectory(options.persistence, {
            moduleId: "data-connection-retention",
            limit: 500
          }, tenantScope)
          : { items: [], summary: { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } }, page: { limit: 500, nextCursor: null } };
        const approvalsByRequestId = new Map<string, ControlPanelApprovalRecord>();
        for (const approval of directory.items) {
          const requestId = typeof approval.payload?.requestId === "string"
            ? approval.payload.requestId.trim()
            : "";
          if (!requestId) continue;
          const current = approvalsByRequestId.get(requestId);
          if (!current || approval.requestedAt > current.requestedAt) approvalsByRequestId.set(requestId, approval);
        }
        return {
          ...providerResponse,
          requests: providerResponse.requests.map((request) => {
            const approval = approvalsByRequestId.get(request.requestId);
            return approval
              ? {
                ...request,
                existingApprovalId: approval.approvalId,
                existingApprovalStatus: approval.status
              }
              : request;
          })
        };
      },
      createRetentionApproval: async (request: PlatformControlPanelRetentionApprovalRequest): Promise<ControlPanelApprovalResponse> => {
        const provider = options.dataConnectionRetention!;
        const tenantScope = requireBoundControlPanelTenant(tenant);
        const requestId = stringValue(request.requestId);
        if (!/^request-[a-z0-9-]+$/.test(requestId)) {
          throw new ControlPanelServiceError("Invalid Data Connection retention request id", 400);
        }
        const expectedPolicyDigest = stringValue(request.expectedPolicyDigest);
        if (!/^[a-f0-9]{64}$/.test(expectedPolicyDigest)) {
          throw new ControlPanelServiceError("Invalid Data Connection retention policy digest", 400);
        }
        const create = async (): Promise<ControlPanelApprovalResponse> => {
          const candidate = await provider.get(tenantScope, requestId);
          if (!candidate) throw new ControlPanelServiceError(`Unknown Data Connection retention request: ${requestId}`, 404);
          if (candidate.policyDigest !== expectedPolicyDigest) {
            throw new ControlPanelServiceError("Data Connection retention request changed; refresh the candidate list", 409);
          }
          const directory = options.persistence
            ? await listControlPanelApprovalDirectory(options.persistence, {
              moduleId: "data-connection-retention",
              limit: 500
            }, tenantScope)
            : { items: [], summary: { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } }, page: { limit: 500, nextCursor: null } };
          const existing = directory.items
            .filter((approval) => approval.payload?.requestId === requestId)
            .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt))[0];
          if (existing && (existing.status === "pending" || existing.status === "approved")) {
            return { ok: true, kind: "control_panel_approval", generatedAt: nowIso(), approval: existing };
          }
          const module = requiredModule(moduleById, "data-connection-retention");
          const approval = await createControlPanelApproval(options.persistence, module, {
            moduleId: module.moduleId,
            title: candidate.approvalRequest.title,
            summary: candidate.approvalRequest.summary,
            notes: candidate.approvalRequest.notes,
            payload: candidate.approvalRequest.payload,
            requestedBy: stringValue(request.requestedBy),
            requestedByPrincipalId: stringValue(request.requestedByPrincipalId)
          }, tenantScope);
          return { ok: true, kind: "control_panel_approval", generatedAt: nowIso(), approval };
        };
        const lock = options.persistence?.withAdvisoryLock;
        if (!lock) return create();
        return lock(
          `control-panel:data-connection-retention:${tenantScope.organizationId}:${tenantScope.spaceId}:${requestId}`,
          create,
          { timeoutMs: 1_000 }
        );
      }
    } : {}),
    getApproval: async (approvalId) => getControlPanelApproval(
      requireControlPanelPersistence(options.persistence),
      approvalId,
      requireBoundControlPanelTenant(tenant)
    ),
    createApproval: async (request): Promise<ControlPanelApprovalResponse> => {
      const module = requiredModule(moduleById, request.moduleId);
      const approval = await createControlPanelApproval(
        options.persistence,
        module,
        request,
        requireBoundControlPanelTenant(tenant)
      );
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: nowIso(),
        approval
      };
    },
    consumeApproval: async (approvalId, request): Promise<ControlPanelApprovalResponse> => {
      const approval = await consumeControlPanelApproval(
        options.persistence,
        approvalId,
        request,
        requireBoundControlPanelTenant(tenant)
      );
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: nowIso(),
        approval
      };
    },
    planApprovalConsumption: (approvalId, request) => planControlPanelApprovalConsumption(
      requireControlPanelPersistence(options.persistence), approvalId, request, requireBoundControlPanelTenant(tenant)),
    decideApproval: async (approvalId, decision, request): Promise<ControlPanelApprovalResponse> => {
      const approval = await decideControlPanelApproval(
        options.persistence,
        approvalId,
        decision,
        request,
        requireBoundControlPanelTenant(tenant)
      );
      return {
        ok: true,
        kind: "control_panel_approval",
        generatedAt: nowIso(),
        approval
      };
    }
  };
}

function requireControlPanelTenantScope(scope: PlatformTenantScope): ResolvedPlatformTenantScope {
  const organizationId = scope.organizationId?.trim();
  const spaceId = scope.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new ControlPanelServiceError(
      "Control Panel tenant context requires explicit organizationId and spaceId",
      400
    );
  }
  return { organizationId, spaceId };
}

function requireBoundControlPanelTenant(
  tenant: ResolvedPlatformTenantScope | undefined
): ResolvedPlatformTenantScope {
  if (!tenant) {
    throw new ControlPanelServiceError(
      "Control Panel operation requires a tenant-bound service",
      400
    );
  }
  return tenant;
}

function controlPanelPersistenceNamespace(): string {
  return persistenceNamespace();
}

export function defaultControlPanelMapSettings(): ControlPanelMapSettings {
  return {
    schemaVersion: 1,
    defaultViewport: { longitude: 0, latitude: 20, zoom: 1 },
    defaultTimeSelection: { mode: "latest", relativeDurationHours: 24 },
    defaultUnitSystem: "metric",
    dataLoading: {
      defaultPollingIntervalSeconds: 20,
      minimumPollingIntervalSeconds: 5,
      defaultTimeSeriesPointCount: 200,
      maximumTimeSeriesPointCount: 1_000,
      objectSearchLimit: 100,
      searchAroundLimit: 500,
      objectTileAutoThreshold: DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
      automaticObjectSearch: true
    },
    baseMaps: { platformManagedEnabled: true }
  };
}

async function readMapSettings(
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<ControlPanelMapSettings> {
  const stored = await requireMapControlPersistence(persistence)
    .getSettings(controlPanelPersistenceNamespace(), tenant);
  return stored === null ? defaultControlPanelMapSettings() : normalizeMapSettings(stored);
}

async function writeMapSettings(
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope,
  settings: ControlPanelMapSettings
): Promise<void> {
  requireMapControlPersistence(persistence);
  await persistence.writeBatch([{
    kind: "map-control.settings.upsert",
    namespace: controlPanelPersistenceNamespace(),
    settings,
    ...tenant
  }]);
}

function requireMapControlPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["mapControl"]> {
  if (persistence.mapControl) return persistence.mapControl;
  throw new ControlPanelServiceError("Map Control resource persistence is required", 503);
}

export function normalizeMapSettings(input: unknown, actor?: string): ControlPanelMapSettings {
  if (!isRecord(input)) throw new ControlPanelServiceError("Map settings must be an object");
  const viewport = requiredRecord(input.defaultViewport, "defaultViewport");
  const timeSelection = requiredRecord(input.defaultTimeSelection, "defaultTimeSelection");
  const dataLoading = requiredRecord(input.dataLoading, "dataLoading");
  const baseMaps = requiredRecord(input.baseMaps, "baseMaps");
  const mode = requiredEnum(timeSelection.mode, "defaultTimeSelection.mode", ["latest", "relative"]);
  const defaultUnitSystem = requiredEnum(input.defaultUnitSystem, "defaultUnitSystem", ["metric", "imperial", "nautical"]);
  const minimumPollingIntervalSeconds = requiredInteger(
    dataLoading.minimumPollingIntervalSeconds,
    "dataLoading.minimumPollingIntervalSeconds",
    1,
    3_600
  );
  const defaultPollingIntervalSeconds = requiredInteger(
    dataLoading.defaultPollingIntervalSeconds,
    "dataLoading.defaultPollingIntervalSeconds",
    minimumPollingIntervalSeconds,
    86_400
  );
  const maximumTimeSeriesPointCount = requiredInteger(
    dataLoading.maximumTimeSeriesPointCount,
    "dataLoading.maximumTimeSeriesPointCount",
    10,
    100_000
  );
  const defaultTimeSeriesPointCount = requiredInteger(
    dataLoading.defaultTimeSeriesPointCount,
    "dataLoading.defaultTimeSeriesPointCount",
    10,
    maximumTimeSeriesPointCount
  );
  return {
    schemaVersion: 1,
    defaultViewport: {
      longitude: requiredNumber(viewport.longitude, "defaultViewport.longitude", -180, 180),
      latitude: requiredNumber(viewport.latitude, "defaultViewport.latitude", -90, 90),
      zoom: requiredNumber(viewport.zoom, "defaultViewport.zoom", 0, 24)
    },
    defaultTimeSelection: {
      mode,
      relativeDurationHours: requiredNumber(
        timeSelection.relativeDurationHours,
        "defaultTimeSelection.relativeDurationHours",
        1 / 60,
        24 * 365
      )
    },
    defaultUnitSystem,
    dataLoading: {
      defaultPollingIntervalSeconds,
      minimumPollingIntervalSeconds,
      defaultTimeSeriesPointCount,
      maximumTimeSeriesPointCount,
      objectSearchLimit: requiredInteger(dataLoading.objectSearchLimit, "dataLoading.objectSearchLimit", 1, 5_000),
      searchAroundLimit: requiredInteger(dataLoading.searchAroundLimit, "dataLoading.searchAroundLimit", 1, 5_000),
      objectTileAutoThreshold: requiredInteger(
        dataLoading.objectTileAutoThreshold
          ?? defaultControlPanelMapSettings().dataLoading.objectTileAutoThreshold,
        "dataLoading.objectTileAutoThreshold",
        1,
        10_000_000
      ),
      automaticObjectSearch: requiredBoolean(dataLoading.automaticObjectSearch, "dataLoading.automaticObjectSearch")
    },
    baseMaps: {
      platformManagedEnabled: requiredBoolean(
        baseMaps.platformManagedEnabled,
        "baseMaps.platformManagedEnabled"
      )
    },
    updatedAt: actor?.trim() || typeof input.updatedAt !== "string" ? nowIso() : input.updatedAt,
    ...(actor?.trim()
      ? { updatedBy: actor.trim() }
      : typeof input.updatedBy === "string" && input.updatedBy.trim()
        ? { updatedBy: input.updatedBy.trim() }
        : {})
  };
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (isRecord(value)) return value;
  throw new ControlPanelServiceError(`Map setting ${field} must be an object`);
}

function requiredNumber(value: unknown, field: string, minimum: number, maximum: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum) return value;
  throw new ControlPanelServiceError(`Map setting ${field} must be between ${minimum} and ${maximum}`);
}

function requiredInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  const number = requiredNumber(value, field, minimum, maximum);
  if (Number.isInteger(number)) return number;
  throw new ControlPanelServiceError(`Map setting ${field} must be an integer`);
}

function requiredBoolean(value: unknown, field: string): boolean {
  if (typeof value === "boolean") return value;
  throw new ControlPanelServiceError(`Map setting ${field} must be a boolean`);
}

function requiredEnum<const T extends string>(value: unknown, field: string, values: readonly T[]): T {
  if (typeof value === "string" && values.includes(value as T)) return value as T;
  throw new ControlPanelServiceError(`Map setting ${field} must be one of: ${values.join(", ")}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireControlPanelPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new ControlPanelServiceError("PostgreSQL persistence is required for this Control Panel operation", 503);
  }
  return persistence;
}

function requireControlPanelExperiencePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["experience"]> {
  if (!persistence.experience) {
    throw new ControlPanelServiceError("PostgreSQL Control Panel experience persistence is required", 503);
  }
  return persistence.experience;
}

function assertApprovalId(approvalId: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(approvalId)) {
    throw new ControlPanelServiceError("invalid control panel approval id", 400);
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function recordPayload(value: unknown): Record<string, unknown> | undefined {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

async function listControlPanelApprovalDirectory(
  persistence: PlatformPersistenceService,
  query: ControlPanelApprovalListQuery,
  tenant: ResolvedPlatformTenantScope
): Promise<Pick<ControlPanelApprovalsResponse, "items" | "summary" | "page">> {
  const limit = Math.max(1, Math.min(query.limit ?? 100, 500));
  const experience = requireControlPanelExperiencePersistence(persistence);
  const [result, counts] = await Promise.all([
    experience.listControlPanelApprovalPage(controlPanelPersistenceNamespace(), {
      limit,
      status: query.status,
      projectId: query.projectId,
      moduleId: query.moduleId,
      cursor: query.cursor,
      ...tenant
    }),
    experience.countControlPanelApprovals(controlPanelPersistenceNamespace(), {
      projectId: query.projectId,
      moduleId: query.moduleId,
      ...tenant
    })
  ]);
  return {
    ...pageEnvelope(result.approvals, limit, result.nextCursor),
    summary: {
      total: counts.total,
      byStatus: {
        pending: counts.pending,
        approved: counts.approved,
        rejected: counts.rejected
      }
    }
  };
}

async function createControlPanelApproval(
  persistence: PlatformPersistenceService | undefined,
  module: ControlPanelModuleDescriptor,
  request: ControlPanelApprovalCreateRequest,
  tenant: ResolvedPlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  const persistenceService = requireControlPanelPersistence(persistence);
  const title = stringValue(request.title);
  if (!title) throw new ControlPanelServiceError("Control Panel approval title is required", 400);
  const now = nowIso();
  const approval: ControlPanelApprovalRecord = {
    approvalId: `approval_${randomUUID()}`,
    kind: "control_panel_approval",
    moduleId: module.moduleId,
    title,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    requestedAt: now,
    requestedBy: stringValue(request.requestedBy) || undefined,
    requestedByPrincipalId: stringValue(request.requestedByPrincipalId) || undefined,
    summary: stringValue(request.summary) || module.description,
    notes: stringArray(request.notes),
    payload: recordPayload(request.payload)
  };
  await persistenceService.writeBatch([
    {
      kind: "control-panel-approval.upsert",
      namespace: controlPanelPersistenceNamespace(),
      ...tenant,
      approval
    },
    {
      kind: "event.append",
      event: {
        namespace: controlPanelPersistenceNamespace(),
        ...tenant,
        area: CONTROL_PANEL_AREA,
        eventType: "control_panel.approval.requested",
        recordId: approval.approvalId,
        payload: {
          moduleId: approval.moduleId,
          title: approval.title,
          requestedBy: approval.requestedBy
        }
      }
    }
  ]);
  return approval;
}

async function getControlPanelApproval(
  persistence: PlatformPersistenceService,
  approvalId: string,
  tenant: ResolvedPlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  assertApprovalId(approvalId);
  const record = await requireControlPanelExperiencePersistence(persistence).getControlPanelApproval(
    controlPanelPersistenceNamespace(),
    approvalId,
    tenant
  );
  if (!record) throw new ControlPanelServiceError(`Unknown Control Panel approval: ${approvalId}`, 404);
  return record;
}

async function consumeControlPanelApproval(
  persistence: PlatformPersistenceService | undefined,
  approvalId: string,
  request: ControlPanelApprovalConsumeRequest,
  tenant: ResolvedPlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  const persistenceService = requireControlPanelPersistence(persistence);
  const plan = await planControlPanelApprovalConsumption(persistenceService, approvalId, request, tenant);
  if (plan.operations.length) await persistenceService.writeBatch(plan.operations);
  return plan.approval;
}
async function planControlPanelApprovalConsumption(persistence: PlatformPersistenceService, approvalId: string,
  request: ControlPanelApprovalConsumeRequest,
  tenant: ResolvedPlatformTenantScope): Promise<PlatformControlPanelApprovalConsumptionPlan> {
  const persistenceService = requireControlPanelPersistence(persistence);
  const current = await getControlPanelApproval(persistenceService, approvalId, tenant);
  const consumer = stringValue(request.consumer);
  const idempotencyKey = stringValue(request.idempotencyKey);
  const consumedBy = stringValue(request.actor);
  if (!consumer || !idempotencyKey || !consumedBy) {
    throw new ControlPanelServiceError("Control Panel approval consumption requires consumer, idempotencyKey, and actor", 400);
  }
  if (current.status !== "approved") {
    throw new ControlPanelServiceError("Only approved Control Panel requests can be consumed", 409);
  }
  if (current.consumption) {
    if (current.consumption.consumer === consumer && current.consumption.idempotencyKey === idempotencyKey) {
      return { approval: current, operations: [] };
    }
    throw new ControlPanelServiceError("Control Panel approval was already consumed by another immutable target", 409);
  }
  if (request.expectedUpdatedAt && current.updatedAt !== request.expectedUpdatedAt) {
    throw new ControlPanelServiceError("Control Panel approval changed before consumption", 409);
  }
  const now = nowIso();
  const approval: ControlPanelApprovalRecord = {
    ...current,
    updatedAt: now,
    consumption: {
      consumer,
      idempotencyKey,
      consumedAt: now,
      consumedBy,
      ...(recordPayload(request.evidence) ? { evidence: recordPayload(request.evidence) } : {})
    }
  };
  return { approval, operations: [{
      kind: "control-panel-approval.upsert",
      namespace: controlPanelPersistenceNamespace(),
      ...tenant,
      approval,
      expected: { updatedAt: current.updatedAt, status: "approved" }
    },
    {
      kind: "event.append",
      event: {
        namespace: controlPanelPersistenceNamespace(),
        ...tenant,
        area: CONTROL_PANEL_AREA,
        eventType: "control_panel.approval.consumed",
        recordId: approval.approvalId,
        payload: {
          moduleId: approval.moduleId,
          consumer,
          idempotencyKey,
          consumedBy
        }
      }
    }] };
}

async function decideControlPanelApproval(
  persistence: PlatformPersistenceService | undefined,
  approvalId: string,
  decision: "approved" | "rejected",
  request: ControlPanelApprovalDecisionRequest,
  tenant: ResolvedPlatformTenantScope
): Promise<ControlPanelApprovalRecord> {
  const persistenceService = requireControlPanelPersistence(persistence);
  const current = await getControlPanelApproval(persistenceService, approvalId, tenant);
  if (request.expectedStatus && current.status !== request.expectedStatus) {
    throw new ControlPanelServiceError("Control Panel approval status changed before review", 409);
  }
  if (request.expectedUpdatedAt && current.updatedAt !== request.expectedUpdatedAt) {
    throw new ControlPanelServiceError("Control Panel approval changed before review", 409);
  }
  if (current.status !== "pending") {
    throw new ControlPanelServiceError(`Control Panel approval is already ${current.status}`, 409);
  }
  const isSelfApproval = decision === "approved" && sameControlPanelApprovalPrincipal(current, request);
  if (isSelfApproval && !(request.actorIsPlatformAdmin && request.allowSelfApproval)) {
    throw new ControlPanelServiceError("Control Panel approval requester cannot approve their own request", 409);
  }
  const reviewerPrincipalId = stringValue(request.actorPrincipalId) || undefined;
  const reviewException = isSelfApproval ? {
    kind: "platform_admin_self_approval" as const,
    actorPrincipalId: reviewerPrincipalId!,
    reason: stringValue(request.selfApprovalReason) || "Platform administrator break-glass self approval"
  } : undefined;
  const now = nowIso();
  const approval: ControlPanelApprovalRecord = {
    ...current,
    status: decision,
    updatedAt: now,
    reviewedAt: now,
    reviewedBy: stringValue(request.actor) || undefined,
    reviewedByPrincipalId: reviewerPrincipalId,
    reviewedByRoles: stringArray(request.actorRoles),
    reviewedByGroups: stringArray(request.actorGroups),
    reviewException,
    notes: [...(current.notes ?? []), ...stringArray(request.notes)]
  };
  await persistenceService.writeBatch([
    {
      kind: "control-panel-approval.upsert",
      namespace: controlPanelPersistenceNamespace(),
      ...tenant,
      approval,
      expected: {
        updatedAt: request.expectedUpdatedAt,
        status: request.expectedStatus ?? "pending"
      }
    },
    {
      kind: "event.append",
      event: {
        namespace: controlPanelPersistenceNamespace(),
        ...tenant,
        area: CONTROL_PANEL_AREA,
        eventType: decision === "approved" ? "control_panel.approval.approved" : "control_panel.approval.rejected",
        recordId: approval.approvalId,
        payload: {
          moduleId: approval.moduleId,
          reviewedBy: approval.reviewedBy,
          reviewedByPrincipalId: approval.reviewedByPrincipalId,
          reviewedByRoles: approval.reviewedByRoles,
          reviewedByGroups: approval.reviewedByGroups,
          reviewException: approval.reviewException,
          status: approval.status
        }
      }
    }
  ]);
  return approval;
}

function sameControlPanelApprovalPrincipal(
  approval: ControlPanelApprovalRecord,
  request: ControlPanelApprovalDecisionRequest
): boolean {
  const requesterPrincipalId = stringValue(approval.requestedByPrincipalId);
  const reviewerPrincipalId = stringValue(request.actorPrincipalId);
  if (requesterPrincipalId && reviewerPrincipalId) {
    return sameControlPanelApprovalActor(requesterPrincipalId, reviewerPrincipalId);
  }
  const requester = stringValue(approval.requestedBy);
  return [request.actor, ...(request.actorAliases ?? [])]
    .some((candidate) => sameControlPanelApprovalActor(requester, candidate));
}

function sameControlPanelApprovalActor(requestedBy: string | undefined, reviewedBy: string | undefined): boolean {
  const requester = stringValue(requestedBy).toLocaleLowerCase();
  const reviewer = stringValue(reviewedBy).toLocaleLowerCase();
  return requester !== "" && reviewer !== "" && requester === reviewer;
}

function pipelineEventReplayGovernanceSettings(approvals: ControlPanelApprovalRecord[]) {
  const now = Date.now();
  const approvedUnconsumed = approvals.filter((approval) => approval.status === "approved" && !approval.consumption);
  const consumed = approvals.filter((approval) =>
    approval.status === "approved" &&
    approval.consumption?.consumer === "pipeline-event-replay" &&
    approval.payload?.producer === "pipeline"
  );
  const latestByOutput = new Map<string, ControlPanelApprovalRecord>();
  for (const approval of consumed) {
    const payload = approval.payload!;
    const key = [payload.projectId, payload.resourceId, payload.outputId].join(":");
    const current = latestByOutput.get(key);
    if (!current || (approval.consumption?.consumedAt ?? "") > (current.consumption?.consumedAt ?? "")) {
      latestByOutput.set(key, approval);
    }
  }
  const sources = [...latestByOutput.values()].map((approval) => {
    const payload = approval.payload!;
    const action = stringValue(payload.action);
    const licenceValidityMode = stringValue(payload.licenceValidityMode) || "fixed_term";
    const validUntil = stringValue(payload.licenceValidUntil);
    const validUntilMs = Date.parse(validUntil);
    const daysUntilExpiry = Number.isFinite(validUntilMs) ? Math.ceil((validUntilMs - now) / 86_400_000) : null;
    const status = action === "revoke"
      ? "revoked"
      : daysUntilExpiry !== null && daysUntilExpiry < 0
        ? "expired"
        : daysUntilExpiry !== null && daysUntilExpiry <= 30
          ? "expiring"
          : "active";
    return {
      projectId: stringValue(payload.projectId),
      resourceId: stringValue(payload.resourceId),
      outputId: stringValue(payload.outputId),
      action,
      status,
      licenceValidityMode,
      licenceValidUntil: validUntil || undefined,
      ...(daysUntilExpiry !== null ? { daysUntilExpiry } : {}),
      approvalId: approval.approvalId,
      consumedAt: approval.consumption!.consumedAt
    };
  });
  const alerts = [
    ...approvedUnconsumed.map((approval) => ({
      severity: "warning",
      code: "approved_change_not_applied",
      approvalId: approval.approvalId,
      message: "Approved event replay source change is waiting to be applied."
    })),
    ...sources.filter((source) => source.status === "expired").map((source) => ({
      severity: "critical",
      code: "licence_expired",
      approvalId: source.approvalId,
      projectId: source.projectId,
      resourceId: source.resourceId,
      outputId: source.outputId,
      message: "Event replay source licence has expired."
    })),
    ...sources.filter((source) => source.status === "expiring").map((source) => ({
      severity: "warning",
      code: "licence_expires_soon",
      approvalId: source.approvalId,
      projectId: source.projectId,
      resourceId: source.resourceId,
      outputId: source.outputId,
      message: "Event replay source licence expires within 30 days."
    }))
  ];
  return {
    status: "ready",
    surface: "pipeline_event_replay_governance",
    generatedAt: new Date(now).toISOString(),
    summary: {
      approvals: approvals.length,
      pending: approvals.filter((approval) => approval.status === "pending").length,
      approvedUnconsumed: approvedUnconsumed.length,
      consumed: consumed.length,
      activeSources: sources.filter((source) => source.status === "active").length,
      expiringSources: sources.filter((source) => source.status === "expiring").length,
      expiredSources: sources.filter((source) => source.status === "expired").length,
      revokedSources: sources.filter((source) => source.status === "revoked").length,
      alerts: alerts.length
    },
    alerts,
    sources
  };
}

function controlPanelModules(options: ControlPanelServiceOptions): ControlPanelModuleDescriptor[] {
  return [
    ...(options.aipControl ? [aipSettingsModule()] : []),
    readyModule({
      moduleId: "authentication",
      title: "Authentication",
      description: "Identity providers, login methods, and provisioning policies.",
      category: "identity",
      icon: "key",
      capabilityIds: ["core.identity"],
      tags: ["Identity", "SSO", "Provisioning"],
      order: 180,
      readPermission: AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
      managePermission: AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION
    }),
    readyModule({
      moduleId: "session-management",
      title: "Tenant sessions",
      description: "Active and recent tenant sessions with governed revocation controls.",
      category: "identity",
      icon: "desktop",
      capabilityIds: ["core.identity"],
      tags: ["Sessions", "Access", "Revocation"],
      order: 190,
      readPermission: AUTH_SESSIONS_MANAGE_PERMISSION,
      managePermission: AUTH_SESSIONS_MANAGE_PERMISSION
    }),
    readyModule({
      moduleId: "organization-permissions",
      title: "Organization permissions",
      description: "Users, groups, roles, direct permissions, and authorization model administration.",
      category: "identity",
      icon: "people",
      capabilityIds: ["core.identity"],
      tags: ["Users", "Groups", "Roles"],
      order: 200,
      readPermission: AUTH_USERS_MANAGE_PERMISSION,
      managePermission: AUTH_USERS_MANAGE_PERMISSION
    }),
    readyModule({
      moduleId: "service-accounts",
      title: "Service accounts and API keys",
      description: "Service principals, scoped API keys, and external client credentials.",
      category: "identity",
      icon: "id-number",
      capabilityIds: ["core.identity"],
      tags: ["API keys", "Bearer tokens", "External clients"],
      order: 220,
      readPermission: AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION,
      managePermission: AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION
    }),
    readyModule({
      moduleId: "audit-log",
      title: "Audit log",
      description: "Recorded administrative events, service account activity, session changes, and Control Panel approvals.",
      category: "governance",
      icon: "timeline-events",
      capabilityIds: ["core.identity", "core.control-panel"],
      tags: ["Audit", "Events", "Governance"],
      order: 580,
      readPermission: AUTH_AUDIT_READ_PERMISSION,
      managePermission: AUTH_AUDIT_READ_PERMISSION
    }),
    nativePageModule({
      moduleId: "user-activity-metrics",
      title: "User activity metrics",
      description: "Identity activity, session pressure, service account usage, and approval workload signals.",
      category: "identity",
      icon: "timeline-line-chart",
      capabilityIds: ["core.identity", "core.control-panel"],
      tags: ["Users", "Activity", "Sessions"],
      order: 240
    }),
    nativePageModule({
      moduleId: "contact-information",
      title: "Contact information",
      description: "User contact records, locale hints, and account status review.",
      category: "identity",
      icon: "envelope",
      capabilityIds: ["core.identity"],
      tags: ["Users", "Contacts", "Profiles"],
      order: 260
    }),
    nativePageModule({
      moduleId: "email-settings",
      title: "Email settings",
      description: "Email identity posture, notification readiness, and delivery governance signals.",
      category: "identity",
      icon: "envelope",
      capabilityIds: ["core.identity", "core.control-panel"],
      tags: ["Email", "Notifications", "Identity"],
      order: 280
    }),
    runtimeCapabilitiesModule(options),
    persistenceModule(options),
    pluginRegistryModule(options),
    nativePageModule({
      moduleId: "foundry-suite",
      title: "Foundry suite",
      description: "Suite-wide module readiness, data connection posture, runtime capabilities, and governance coverage.",
      category: "runtime",
      icon: "applications",
      capabilityIds: ["core.system", "core.control-panel"],
      tags: ["Suite", "Runtime", "Governance"],
      order: 520
    }),
    nativePageModule({
      moduleId: "platform-experience",
      title: "Platform experience",
      description: "Product surface readiness, navigation health, session posture, and user-facing platform signals.",
      category: "runtime",
      icon: "control",
      capabilityIds: ["core.system", "core.identity"],
      tags: ["Experience", "Navigation", "Sessions"],
      order: 540
    }),
    readyModule({
      moduleId: MAP_SETTINGS_MODULE_ID,
      title: "Map",
      description: "Organization defaults and data-loading limits for Map applications.",
      category: "data",
      icon: "map",
      capabilityIds: ["core.map-tiles", "core.control-panel"],
      tags: ["Map", "Defaults", "Data loading"],
      order: 545,
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    }),
    readyModule({
      moduleId: "workshop",
      title: "Workshop applications",
      description: "Published Workshop apps, release approvals, sharing policy, and runtime application governance.",
      category: "governance",
      icon: "application",
      capabilityIds: ["core.control-panel"],
      tags: ["Workshop", "Applications", "Publish approvals"],
      order: 550,
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    }),
    nativePageModule({
      moduleId: "content-security-policy",
      title: "Content Security Policy",
      description: "Connector, module, runtime, and approval signals that shape content and execution policy.",
      category: "governance",
      icon: "shield",
      capabilityIds: ["core.control-panel"],
      tags: ["Policy", "Connectors", "Runtime"],
      order: 560
    }),
    nativePageModule({
      moduleId: "network-egress",
      title: "Network egress",
      description: "Connector endpoint posture, blocked data sources, webhook direction, and agent egress review.",
      category: "governance",
      icon: "exchange",
      capabilityIds: ["core.control-panel"],
      tags: ["Network", "Connectors", "Egress"],
      order: 570
    }),
    readyModule({
      moduleId: "approvals",
      title: "Approvals",
      description: "Pending platform setting changes that require review before activation.",
      category: "governance",
      icon: "endorsed",
      capabilityIds: ["core.control-panel"],
      tags: ["Governance", "Review"],
      order: 600,
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    }),
    readyModule({
      moduleId: "data-connection-retention",
      title: "Data Connection retention approvals",
      description: "Dataset-scoped retention requests for Data Connection mirrors; approval is required before archive or delete.",
      category: "governance",
      icon: "endorsed",
      capabilityIds: ["core.data-connection", "core.control-panel"],
      tags: ["Data Connection", "Retention", "Dataset scope"],
      order: 605,
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    }),
    nativePageModule({
      moduleId: "governance",
      title: "Governance overview",
      description: "Approval pressure, audit activity, policy coverage, module readiness, and external-system risk.",
      category: "governance",
      icon: "shield",
      capabilityIds: ["core.control-panel"],
      tags: ["Governance", "Audit", "Policy"],
      order: 620
    }),
    nativePageModule({
      moduleId: "actions",
      title: "Action registry",
      description: "Action types, write policies, capability bindings, and governed automation readiness.",
      category: "ai",
      icon: "tick",
      capabilityIds: ["core.actions"],
      tags: ["Actions", "Ontology", "Automation"],
      order: 640
    }),
    nativePageModule({
      moduleId: "toolboxes",
      title: "Toolbox registry",
      description: "Toolboxes, runtime tools, action bindings, and capability coverage.",
      category: "runtime",
      icon: "box",
      capabilityIds: ["core.tools"],
      tags: ["Toolboxes", "Runtime", "Capabilities"],
      order: 660
    }),
    nativePageModule({
      moduleId: "code-workbook",
      title: "Code Workbook profiles",
      description: "Code repositories, templates, workspace bindings, and build governance signals.",
      category: "system",
      icon: "code",
      capabilityIds: ["core.code"],
      tags: ["Code", "Repositories", "Builds"],
      order: 680
    }),
    nativePageModule({
      moduleId: "resource-management",
      title: "Resource management",
      description: "Project resources, archived assets, ownership, and platform usage inventory.",
      category: "system",
      icon: "pulse",
      capabilityIds: ["core.projects"],
      tags: ["Projects", "Resources", "Usage"],
      order: 700
    }),
    nativePageModule({
      moduleId: "object-databases",
      title: "Object databases",
      description: "Ontology object types, links, data sources, actions, and object capability posture.",
      category: "data",
      icon: "database",
      capabilityIds: ["core.ontology"],
      tags: ["Ontology", "Objects", "Data sources"],
      order: 720
    }),
    nativePageModule({
      moduleId: "data-connection",
      title: "Data Connection governance",
      description: "Sources, sync contracts, agents, webhooks, credentials, and writeback governance.",
      category: "data",
      icon: "folder-open",
      capabilityIds: ["core.data-connection"],
      tags: ["Connectors", "Syncs", "Agents"],
      order: 740
    }),
    readyModule({
      moduleId: "pipeline-event-replay",
      title: "Pipeline event replay sources",
      description: "Independent approval, licence renewal, contract supersession, revocation, and audit evidence for replay-capable Pipeline outputs.",
      category: "governance",
      icon: "history",
      capabilityIds: ["core.control-panel", "core.pipeline"],
      tags: ["Pipeline", "Event replay", "Licence", "Retention"],
      order: 750,
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    }),
    nativePageModule({
      moduleId: "aip-logic",
      title: "AIP Logic governance",
      description: "Published logic functions, execution modes, review policy, eval health, and run risk.",
      category: "ai",
      icon: "data-lineage",
      capabilityIds: ["core.logic"],
      tags: ["Logic", "Evaluations", "Review"],
      order: 760
    }),
    nativePageModule({
      moduleId: "modeling-objective",
      title: "Modeling objective",
      description: "Business capability modeling goals, model coverage, and operational readiness.",
      category: "ai",
      icon: "learning",
      capabilityIds: ["core.runtime"],
      tags: ["Models", "Capabilities", "Readiness"],
      order: 780
    })
  ].sort((left, right) => left.order - right.order || left.moduleId.localeCompare(right.moduleId));
}

function aipSettingsModule(): ControlPanelModuleDescriptor {
  return {
    moduleId: AIP_SETTINGS_MODULE_ID,
    title: "LLM and embedding model settings",
    description: "LLM and embedding model enablement, model access policy, registered models, and default model selection.",
    category: "ai",
    icon: "cog",
    route: "/api/control-panel/modules/aip-settings/settings",
    capabilityIds: ["core.aip-control"],
    tags: ["AIP", "LLM", "Models"],
    status: "ready",
    order: 100,
    readPermission: "aip-control.read",
    managePermission: "aip-control.manage"
  };
}

function runtimeCapabilitiesModule(options: ControlPanelServiceOptions): ControlPanelModuleDescriptor {
  const input = {
    moduleId: "runtime-capabilities",
    title: "Runtime capabilities",
    description: "Installed platform services, routes, business capabilities, and runtime diagnostics.",
    category: "runtime" as const,
    icon: "applications",
    capabilityIds: ["core.system"],
    order: 300
  };
  return options.system
    ? readyModule({
      ...input,
      tags: ["Runtime", "Capabilities", "Diagnostics"],
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    })
    : previewModule(input);
}

function persistenceModule(options: ControlPanelServiceOptions): ControlPanelModuleDescriptor {
  const input = {
    moduleId: "persistence",
    title: "Persistence",
    description: "PostgreSQL persistence, retention, and storage health.",
    category: "system" as const,
    icon: "database",
    capabilityIds: ["core.persistence"],
    order: 400
  };
  return options.persistence
    ? readyModule({
      ...input,
      tags: ["PostgreSQL", "Storage", "Health"],
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    })
    : previewModule(input);
}

function pluginRegistryModule(options: ControlPanelServiceOptions): ControlPanelModuleDescriptor {
  const input = {
    moduleId: "plugin-registry",
    title: "Plugin registry",
    description: "Installed source plugins, route contributions, and extension provenance.",
    category: "plugins" as const,
    icon: "layers",
    capabilityIds: ["core.system"],
    order: 500
  };
  return options.pluginRegistry
    ? readyModule({
      ...input,
      tags: ["Plugins", "Extensions", "Routes"],
      readPermission: PLATFORM_ADMIN_PERMISSION,
      managePermission: PLATFORM_ADMIN_PERMISSION
    })
    : previewModule(input);
}

function previewModule(input: Omit<ControlPanelModuleDescriptor, "route" | "tags" | "status" | "readPermission" | "managePermission">): ControlPanelModuleDescriptor {
  return {
    ...input,
    route: `/api/control-panel/modules/${encodeURIComponent(input.moduleId)}/settings`,
    tags: [],
    status: "preview",
    readPermission: "control-panel.read",
    managePermission: "platform.admin"
  };
}

function nativePageModule(input: Omit<ControlPanelModuleDescriptor, "route" | "status" | "readPermission" | "managePermission">): ControlPanelModuleDescriptor {
  return readyModule({
    ...input,
    readPermission: PLATFORM_ADMIN_PERMISSION,
    managePermission: PLATFORM_ADMIN_PERMISSION
  });
}

function readyModule(input: Omit<ControlPanelModuleDescriptor, "route" | "status">): ControlPanelModuleDescriptor {
  return {
    ...input,
    route: `/api/control-panel/modules/${encodeURIComponent(input.moduleId)}/settings`,
    status: "ready"
  };
}

function requiredModule(
  moduleById: Map<string, ControlPanelModuleDescriptor>,
  moduleId: string
): ControlPanelModuleDescriptor {
  const module = moduleById.get(moduleId);
  if (module) return module;
  throw new ControlPanelServiceError(`Unknown control panel module: ${moduleId}`, 404);
}

function requiredAipControl(options: ControlPanelServiceOptions): PlatformAipControlService {
  if (options.aipControl) return options.aipControl;
  throw new ControlPanelServiceError("LLM and embedding model settings are not installed in this runtime", 404);
}

function requiredControlPanelActor(context: PlatformControlPanelReadContext | undefined): PlatformAuthUser {
  if (context?.actor) return context.actor;
  throw new ControlPanelServiceError("authenticated Control Panel actor is required", 401);
}

function summarizeServiceAccountApiKeys(response: PlatformAuthServiceAccountsResponse): Record<PlatformAuthApiKeyStatus, number> & { total: number } {
  if (response.summary?.apiKeys) return response.summary.apiKeys;
  const summary: Record<PlatformAuthApiKeyStatus, number> & { total: number } = { active: 0, expired: 0, revoked: 0, total: 0 };
  for (const account of response.items) {
    for (const key of account.apiKeys) {
      summary[key.status] += 1;
      summary.total += 1;
    }
  }
  return summary;
}

function summarizeControlPanelAudit(
  response: PlatformAuthAuditEventsResponse
): Record<string, number> {
  const summary = {
    totalEvents: response.summary.total,
    authEvents: response.summary.total,
    serviceAccountEvents: 0,
    userEvents: 0,
    groupEvents: 0,
    sessionEvents: 0
  };
  for (const [eventType, count] of Object.entries(response.summary.byEventType)) {
    if (eventType.includes("service_account")) summary.serviceAccountEvents += count;
    if (eventType.includes("user_")) summary.userEvents += count;
    if (eventType.includes("group_")) summary.groupEvents += count;
    if (eventType.includes("session_")) summary.sessionEvents += count;
  }
  return summary;
}

function nowIso(): string {
  return new Date().toISOString();
}
