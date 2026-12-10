import { workshopPublishedStateSha256 } from "../platform/workshop_publication_identity.js";
import { stripWorkshopPublicationBindings, workshopPublicationSha256, type PreparedWorkshopPublication } from "./workshop_publication_sealing.js";
import { WORKSHOP_RESOURCE_TYPE, normalizeWorkshopDraftPayload } from "#shared";
import type {
  WorkshopDraftPayload,
  WorkshopDraftDeleteResponse,
  WorkshopDraftPublishRequest,
  WorkshopDraftRecord,
  WorkshopDraftSaveRequest,
  WorkshopProjectBinding,
  WorkshopWidgetRunRequest,
  WorkshopPublishedAppAuditEvent,
  WorkshopPublishedAppRollbackRequest,
  WorkshopPublishedAppRecord,
  WorkshopPublishedAppVersion,
  WorkshopSharePolicy,
  WorkshopSharePolicyUpdateRequest
} from "#shared/workshop";
import { platformBuiltInContent } from "../core/runtime/platform_builtin_content.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import {
  projectContextFilters,
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../platform/projects/access/project_context_filtering.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import { assertProjectAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformProjectServiceElevationCapability } from "../platform/projects/access/platform_project_service_elevation_registry.js";

export type {
  WorkshopDraftPayload,
  WorkshopDraftDeleteResponse,
  WorkshopDraftPublishRequest,
  WorkshopDraftRecord,
  WorkshopDraftSaveRequest,
  WorkshopWidgetRunRequest,
  WorkshopPublishedAppAuditEvent,
  WorkshopPublishedAppRollbackRequest,
  WorkshopPublishedAppRecord,
  WorkshopPublishedAppVersion,
  WorkshopSharePolicy,
  WorkshopSharePolicyUpdateRequest
} from "#shared/workshop";

export class WorkshopDraftError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const WORKSHOP_AREA = "workshop";
const WORKSHOP_RESOURCE_ICON = "application";
const WORKSHOP_RESOURCE_SECTION = "workshop";

type WorkshopTenantScope = PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions;
type WorkshopProjectAccessOptions = PlatformProjectAccessOptions & PlatformTenantScope;

function workshopFilters(filters: WorkshopTenantScope = {}): PlatformProjectContextFilters & Required<PlatformTenantScope> {
  return {
    ...projectContextFilters(filters),
    ...platformTenantScope(filters)
  };
}

interface WorkshopProjectResourceResolution {
  resource: PlatformProjectResourceRecord | null;
  createOperations?: PlatformPersistenceWriteOperation[];
}

function scopeSegment(value: string): string {
  return encodeURIComponent(value);
}

function scopedRecordId(
  draftId: string,
  filters: WorkshopTenantScope = {}
): string | null {
  assertDraftId(draftId);
  // The record identity is project-resource scoped. Draft records intentionally
  // do not persist tenant fields, so requiring a tenant here makes every real
  // PostgreSQL save fail even though the route already authenticated the tenant.
  const normalized = projectContextFilters(filters);
  if (!normalized.projectId || !normalized.resourceId) return null;
  return `${scopeSegment(normalized.projectId)}__${scopeSegment(normalized.resourceId)}__${draftId}`;
}

function assertDraftId(draftId: string): void {
  if (!/^[a-zA-Z0-9_.-]+$/.test(draftId)) {
    throw new WorkshopDraftError("invalid workshop draft id", 400);
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function canonicalWorkshopAppId(value: unknown, draftId: string): string {
  const appId = stringValue(value);
  return appId && appId !== "workshop" ? appId : `workshop:${draftId}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function workshopProjectBinding(projectId: string, resourceId: string): WorkshopProjectBinding {
  return {
    projectId,
    resourceId,
    resourceType: WORKSHOP_RESOURCE_TYPE
  };
}

function projectBindingFields(projectId: string, resourceId: string): {
  resourceId: string;
  resourceType: typeof WORKSHOP_RESOURCE_TYPE;
  projectBinding: WorkshopProjectBinding;
} {
  return {
    resourceId,
    resourceType: WORKSHOP_RESOURCE_TYPE,
    projectBinding: workshopProjectBinding(projectId, resourceId)
  };
}

function projectBindingFromUnknown(value: unknown): Partial<WorkshopProjectBinding> {
  if (!isRecord(value)) return {};
  return {
    ...(stringValue(value.projectId) ? { projectId: stringValue(value.projectId) } : {}),
    ...(stringValue(value.resourceId) ? { resourceId: stringValue(value.resourceId) } : {}),
    ...(stringValue(value.resourceType) ? { resourceType: stringValue(value.resourceType) as typeof WORKSHOP_RESOURCE_TYPE } : {})
  };
}

function requestBindingValue(request: WorkshopDraftSaveRequest): Partial<WorkshopProjectBinding> {
  return projectBindingFromUnknown(request.projectBinding);
}

function recordResourceId(record?: Pick<WorkshopDraftRecord, "resourceId" | "projectBinding"> | Pick<WorkshopPublishedAppRecord, "resourceId" | "projectBinding"> | null): string {
  return stringValue(record?.resourceId) || stringValue(record?.projectBinding?.resourceId);
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value)
    ? uniqueStrings(value.map((item) => stringValue(item)))
    : [];
}

function positiveIntegerValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function projectAccessOptionsFromUnknown(
  value: unknown,
  requiredCapability: PlatformProjectServiceElevationCapability
): WorkshopProjectAccessOptions {
  const record = isRecord(value) ? value : {};
  const actorGroups = stringArrayValue(record.actorGroups);
  const elevation = isRecord(record.elevation)
    ? record.elevation as PlatformProjectAccessOptions["elevation"]
    : undefined;
  const access: WorkshopProjectAccessOptions = {
    ...platformTenantScope(record as PlatformTenantScope),
    ...(stringValue(record.actor) ? { actor: stringValue(record.actor) } : {}),
    ...(actorGroups.length ? { actorGroups } : {}),
    ...(record.unrestricted === true ? { unrestricted: true } : {}),
    ...(elevation ? { elevation } : {})
  };
  assertProjectAccessElevation(access, requiredCapability, {
    ...(stringValue(record.projectId) ? { projectId: stringValue(record.projectId) } : {}),
    ...(stringValue(record.resourceId) ? { resourceId: stringValue(record.resourceId) } : {}),
    ...(stringValue(record.resourceType) ? { resourceType: stringValue(record.resourceType) } : {})
  });
  return access;
}

function shareMemberFromUnknown(value: unknown, actor: string, updatedAt: string): WorkshopSharePolicy["members"][number] | null {
  if (typeof value === "string") {
    const principalId = stringValue(value);
    return principalId ? { principalId, role: "viewer", addedAt: updatedAt, addedBy: actor } : null;
  }
  if (!isRecord(value)) return null;
  const principalId = stringValue(value.principalId);
  if (!principalId) return null;
  return {
    principalId,
    ...(stringValue(value.displayName) ? { displayName: stringValue(value.displayName) } : {}),
    role: "viewer",
    addedAt: stringValue(value.addedAt) ?? updatedAt,
    addedBy: stringValue(value.addedBy) ?? actor
  };
}

function normalizeShareMembers(value: unknown, actor: string, updatedAt: string): WorkshopSharePolicy["members"] {
  if (!Array.isArray(value)) return [];
  const members = new Map<string, WorkshopSharePolicy["members"][number]>();
  for (const item of value) {
    const member = shareMemberFromUnknown(item, actor, updatedAt);
    if (!member) continue;
    members.set(member.principalId.toLowerCase(), member);
  }
  return [...members.values()].sort((left, right) => left.principalId.localeCompare(right.principalId));
}

function normalizeSharePolicy(
  value: unknown,
  fallback: { actor: string; updatedAt: string; previous?: WorkshopSharePolicy }
): WorkshopSharePolicy {
  const record = isRecord(value) ? value : {};
  const mode = record.mode === "explicit_members" ? "explicit_members" : record.mode === "project_members"
    ? "project_members"
    : fallback.previous?.mode ?? "project_members";
  const updatedAt = stringValue(record.updatedAt) ?? fallback.previous?.updatedAt ?? fallback.updatedAt;
  const updatedBy = stringValue(record.updatedBy) ?? fallback.previous?.updatedBy ?? fallback.actor;
  const members = mode === "explicit_members"
    ? normalizeShareMembers(record.members ?? fallback.previous?.members, updatedBy, updatedAt)
    : [];
  return {
    mode,
    inheritedProjectAccess: mode === "project_members",
    members,
    updatedAt,
    updatedBy
  };
}

function auditEvent({
  actor,
  at = nowIso(),
  draftId,
  draftVersion,
  eventType,
  message,
  version
}: {
  actor: string;
  at?: string;
  draftId: string;
  draftVersion?: number;
  eventType: string;
  message: string;
  version: number;
}): WorkshopPublishedAppAuditEvent {
  return {
    eventId: `${draftId}:${version}:${eventType}:${at}`,
    eventType,
    at,
    actor,
    version,
    ...(draftVersion ? { draftVersion } : {}),
    message
  };
}

function versionSnapshotForRecord(record: WorkshopPublishedAppRecord): WorkshopPublishedAppVersion {
  return {
    version: record.version,
    draftVersion: record.draftVersion,
    title: record.title,
    purpose: record.purpose,
    payload: record.payload,
    publishedAt: record.publishedAt,
    publishedBy: record.publishedBy,
    notes: record.notes,
    ...(record.versionHistory?.find((entry) => entry.version === record.version)?.restoredFromVersion
      ? { restoredFromVersion: record.versionHistory.find((entry) => entry.version === record.version)!.restoredFromVersion }
      : {}),
    ...(record.validation ? { validation: record.validation } : {})
  };
}

function normalizedVersionSnapshot(value: unknown): WorkshopPublishedAppVersion | null {
  if (!isRecord(value)) return null;
  const version = positiveIntegerValue(value.version);
  const draftVersion = positiveIntegerValue(value.draftVersion);
  const publishedAt = stringValue(value.publishedAt);
  const publishedBy = stringValue(value.publishedBy);
  if (!version || !draftVersion || !publishedAt || !publishedBy) return null;
  try {
    return {
      version,
      draftVersion,
      title: stringValue(value.title) ?? "Workshop application",
      purpose: stringValue(value.purpose) ?? "",
      payload: normalizeWorkshopDraftPayload(value.payload, {
        fallbackTitle: stringValue(value.title),
        fallbackPurpose: stringValue(value.purpose)
      }),
      publishedAt,
      publishedBy,
      notes: stringValue(value.notes) ?? "",
      ...(positiveIntegerValue(value.restoredFromVersion) ? { restoredFromVersion: positiveIntegerValue(value.restoredFromVersion) } : {}),
      ...(isRecord(value.validation) ? { validation: value.validation as unknown as WorkshopPublishedAppVersion["validation"] } : {})
    };
  } catch {
    return null;
  }
}

function versionHistoryForRecord(record: WorkshopPublishedAppRecord): WorkshopPublishedAppVersion[] {
  const versions = new Map<number, WorkshopPublishedAppVersion>();
  for (const value of record.versionHistory ?? []) {
    const snapshot = normalizedVersionSnapshot(value);
    if (snapshot) versions.set(snapshot.version, snapshot);
  }
  versions.set(record.version, versionSnapshotForRecord(record));
  return [...versions.values()].sort((left, right) => left.version - right.version);
}

async function getWorkshopProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  actor: string,
  accessOptions: WorkshopProjectAccessOptions = {}
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) {
    throw new WorkshopDraftError("workshop project resource lookup is unavailable", 503);
  }
  if (accessOptions.actor && accessOptions.actor !== actor) {
    throw new WorkshopDraftError("workshop project access actor does not match the operation actor", 403);
  }
  try {
    return (await projects.getResource(projectId, resourceId, { ...accessOptions, actor })).resource;
  } catch (error) {
    if (serviceErrorStatus(error) === 404) return null;
    throw error;
  }
}

function assertWorkshopProjectResource(resource: PlatformProjectResourceRecord): PlatformProjectResourceRecord {
  if (resource.resourceType !== WORKSHOP_RESOURCE_TYPE) {
    throw new WorkshopDraftError("workshop project resource must have resourceType runtime-workshop", 409);
  }
  if (resource.status === "archived") {
    throw new WorkshopDraftError("workshop project resource is archived", 410);
  }
  return resource;
}

function serviceErrorStatus(error: unknown): number | null {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : null;
  return typeof status === "number" ? status : null;
}

async function ensureWorkshopProjectResource(
  projects: PlatformProjectService | undefined,
  options: {
    accessOptions?: WorkshopProjectAccessOptions;
    projectId: string;
    resourceId?: string;
    name: string;
    draftId: string;
    appId: string;
    actor: string;
    status?: PlatformProjectResourceRecord["status"];
    tags?: string[];
    metadata?: Record<string, unknown>;
  }
): Promise<WorkshopProjectResourceResolution> {
  if (!projects) return { resource: null };
  const accessOptions = options.accessOptions ?? {};
  const actor = options.actor.trim();
  if (!actor) throw new WorkshopDraftError("workshop project operation actor is required", 401);
  if (accessOptions.actor && accessOptions.actor !== actor) {
    throw new WorkshopDraftError("workshop project access actor does not match the operation actor", 403);
  }
  if (options.resourceId) {
    const resource = await getWorkshopProjectResource(projects, options.projectId, options.resourceId, actor, accessOptions);
    if (!resource) {
      throw new WorkshopDraftError("workshop project resource not found", 404);
    }
    return { resource: assertWorkshopProjectResource(resource) };
  }
  if (!projects.getResourceCreateOperations) {
    throw new WorkshopDraftError("atomic Workshop project resource creation is unavailable", 503);
  }
  const createRequest = {
    name: options.name,
    kind: "workspace",
    resourceType: WORKSHOP_RESOURCE_TYPE,
    icon: WORKSHOP_RESOURCE_ICON,
    status: options.status ?? "draft",
    section: WORKSHOP_RESOURCE_SECTION,
    ...accessOptions,
    actor,
    tags: uniqueStrings(["workshop", WORKSHOP_RESOURCE_TYPE, ...(options.tags ?? [])]),
    metadata: {
      artifactType: "workshop",
      draftId: options.draftId,
      appId: options.appId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      ...(options.metadata ?? {})
    }
  } as const;
  const allocated = await projects.getResourceCreateOperations(options.projectId, createRequest);
  const planned = await projects.getResourceCreateOperations(options.projectId, {
    ...createRequest,
    resourceId: allocated.resource.resourceId,
    tags: uniqueStrings([...createRequest.tags, `resource:${allocated.resource.resourceId}`])
  });
  return { resource: planned.resource, createOperations: planned.operations };
}

function workshopPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function requireWorkshopPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new WorkshopDraftError("PostgreSQL persistence is required for Workshop storage", 503);
  }
  return persistence;
}

function requireWorkshopExperiencePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["experience"]> {
  if (!persistence.experience) {
    throw new WorkshopDraftError("PostgreSQL Workshop experience persistence is required", 503);
  }
  return persistence.experience;
}

function normalizePayload(request: WorkshopDraftSaveRequest): WorkshopDraftPayload {
  const payload = request.draft ?? request.payload ?? request;
  try {
    return normalizeWorkshopDraftPayload(payload, {
      strict: true,
      fallbackTitle: stringValue(request.title),
      fallbackProjectId: stringValue(request.projectId),
      fallbackPurpose: stringValue(request.purpose)
    });
  } catch (error) {
    throw new WorkshopDraftError(error instanceof Error ? error.message : "workshop draft payload is invalid", 400);
  }
}

function normalizeDraftRecord(record: WorkshopDraftRecord | null): WorkshopDraftRecord | null {
  if (!record) return null;
  const payload = normalizeWorkshopDraftPayload(record.payload, {
    fallbackTitle: record.title,
    fallbackProjectId: record.projectId,
    fallbackPurpose: record.purpose
  });
  const projectId = record.projectId;
  if (!projectId) return null;
  const resourceId = recordResourceId(record);
  return {
    ...record,
    appId: canonicalWorkshopAppId(record.appId, record.draftId),
    payload,
    title: record.title || payload.name || "Workshop application",
    projectId,
    ...(resourceId ? projectBindingFields(projectId, resourceId) : {}),
    purpose: record.purpose || payload.description || ""
  };
}

function builtInWorkshopDrafts(filters: WorkshopTenantScope = {}): WorkshopDraftRecord[] {
  const normalizedFilters = workshopFilters(filters);
  const draft = normalizeDraftRecord(platformBuiltInContent().workshop?.draft ?? null);
  return draft && projectContextMatches(draft, normalizedFilters) ? [draft] : [];
}

function builtInWorkshopDraft(draftId: string, filters: WorkshopTenantScope = {}): WorkshopDraftRecord | null {
  if (draftId !== platformBuiltInContent().workshop?.draft.draftId) return null;
  return builtInWorkshopDrafts(filters)[0] ?? null;
}

function normalizePublishedRecord(record: WorkshopPublishedAppRecord | null): WorkshopPublishedAppRecord | null {
  if (!record) return null;
  const payload = normalizeWorkshopDraftPayload(record.payload, {
    fallbackTitle: record.title,
    fallbackProjectId: record.projectId,
    fallbackPurpose: record.purpose
  });
  const projectId = record.projectId;
  if (!projectId) return null;
  const resourceId = recordResourceId(record);
  const sharePolicy = normalizeSharePolicy(record.sharePolicy, {
    actor: record.publishedBy,
    updatedAt: record.publishedAt,
    previous: record.sharePolicy
  });
  const auditTrail = record.auditTrail?.length
    ? record.auditTrail
    : [auditEvent({
        actor: record.publishedBy,
        at: record.publishedAt,
        draftId: record.draftId,
        draftVersion: record.draftVersion,
        eventType: "published",
        message: "Workshop app was published.",
        version: record.version
      })];
  const normalized: WorkshopPublishedAppRecord = {
    ...record,
    appId: canonicalWorkshopAppId(record.appId, record.draftId),
    payload,
    title: record.title || payload.name || "Workshop application",
    projectId,
    ...(resourceId ? projectBindingFields(projectId, resourceId) : {}),
    purpose: record.purpose || payload.description || "",
    sharePolicy,
    auditTrail
  };
  return {
    ...normalized,
    versionHistory: versionHistoryForRecord(normalized)
  };
}

function builtInPublishedWorkshopApps(filters: WorkshopTenantScope = {}): WorkshopPublishedAppRecord[] {
  const normalizedFilters = workshopFilters(filters);
  const published = normalizePublishedRecord(platformBuiltInContent().workshop?.publishedApp ?? null);
  return published && projectContextMatches(published, normalizedFilters) ? [published] : [];
}

function builtInPublishedWorkshopApp(draftId: string, filters: WorkshopTenantScope = {}): WorkshopPublishedAppRecord | null {
  if (draftId !== platformBuiltInContent().workshop?.publishedApp.draftId) return null;
  return builtInPublishedWorkshopApps(filters)[0] ?? null;
}

function workshopRecordIdentity(record: WorkshopDraftRecord | WorkshopPublishedAppRecord): string {
  return [
    record.projectId,
    record.resourceType ?? "",
    record.resourceId ?? "",
    record.draftId
  ].join(":");
}

export async function getWorkshopDraft(
  _appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopDraftRecord | null> {
  const persistenceService = requireWorkshopPersistence(persistence);
  try {
    const normalizedFilters = workshopFilters(filters);
    assertDraftId(draftId);
    const record = await requireWorkshopExperiencePersistence(persistenceService).getWorkshopDraft(
      workshopPersistenceNamespace(storage),
      draftId,
      normalizedFilters
    );
    const normalized = normalizeDraftRecord(record);
    return normalized && projectContextMatches(normalized, normalizedFilters)
      ? normalized
      : builtInWorkshopDraft(draftId, filters);
  } catch (error) {
    if (error instanceof WorkshopDraftError) throw error;
    rethrowConfiguredPersistenceError(persistenceService, error, "Read Workshop draft");
    throw error;
  }
}

export async function listWorkshopDrafts(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopDraftRecord[]> {
  assertProjectAccessElevation(filters as PlatformProjectAccessOptions, "workshop.read", filters);
  const persistenceService = requireWorkshopPersistence(persistence);
  const normalizedFilters = workshopFilters(filters);
  const records = await requireWorkshopExperiencePersistence(persistenceService).listWorkshopDrafts(
    workshopPersistenceNamespace(storage),
    500,
    normalizedFilters
  );
  const persisted = records
    .map((record) => normalizeDraftRecord(record))
    .filter((record): record is WorkshopDraftRecord => Boolean(record))
    .filter((record) => projectContextMatches(record, normalizedFilters))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const byDraftId = new Map(persisted.map((record) => [workshopRecordIdentity(record), record]));
  for (const record of builtInWorkshopDrafts(filters)) {
    const key = workshopRecordIdentity(record);
    if (!byDraftId.has(key)) byDraftId.set(key, record);
  }
  return [...byDraftId.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function getPublishedWorkshopApp(
  _appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopPublishedAppRecord | null> {
  const persistenceService = requireWorkshopPersistence(persistence);
  try {
    const normalizedFilters = workshopFilters(filters);
    assertDraftId(draftId);
    const record = await requireWorkshopExperiencePersistence(persistenceService).getWorkshopPublishedApp(
      workshopPersistenceNamespace(storage),
      draftId,
      normalizedFilters
    );
    const normalized = normalizePublishedRecord(record);
    return normalized && projectContextMatches(normalized, normalizedFilters)
      ? normalized
      : builtInPublishedWorkshopApp(draftId, filters);
  } catch (error) {
    if (error instanceof WorkshopDraftError) throw error;
    rethrowConfiguredPersistenceError(persistenceService, error, "Read published Workshop app");
    throw error;
  }
}

export async function listPublishedWorkshopApps(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopPublishedAppRecord[]> {
  assertProjectAccessElevation(filters as PlatformProjectAccessOptions, "workshop.read", filters);
  const persistenceService = requireWorkshopPersistence(persistence);
  const normalizedFilters = workshopFilters(filters);
  const records = await requireWorkshopExperiencePersistence(persistenceService).listWorkshopPublishedApps(
    workshopPersistenceNamespace(storage),
    500,
    normalizedFilters
  );
  const persisted = records
    .map((record) => normalizePublishedRecord(record))
    .filter((record): record is WorkshopPublishedAppRecord => Boolean(record))
    .filter((record) => projectContextMatches(record, normalizedFilters))
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
  const byDraftId = new Map(persisted.map((record) => [workshopRecordIdentity(record), record]));
  for (const record of builtInPublishedWorkshopApps(filters)) {
    const key = workshopRecordIdentity(record);
    if (!byDraftId.has(key)) byDraftId.set(key, record);
  }
  return [...byDraftId.values()].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
}

export async function saveWorkshopDraft(
  appRoot: string,
  draftId: string,
  request: WorkshopDraftSaveRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService
): Promise<WorkshopDraftRecord> {
  const persistenceService = requireWorkshopPersistence(persistence);
  assertDraftId(draftId);
  const tenant = platformTenantScope(request as PlatformTenantScope);
  const projectAccessOptions = projectAccessOptionsFromUnknown(request, "workshop.write");
  const payload = normalizePayload(request);
  const savedAt = nowIso();
  const purpose = stringValue(request.purpose) || stringValue(payload.description) || "";
  const title = stringValue(request.title) || stringValue(payload.name) || "Workshop application";
  const requestBinding = requestBindingValue(request);
  const requestedResourceType = stringValue(request.resourceType) || stringValue(requestBinding.resourceType);
  if (requestedResourceType && requestedResourceType !== WORKSHOP_RESOURCE_TYPE) {
    throw new WorkshopDraftError("workshop drafts require resourceType runtime-workshop", 400);
  }
  const projectId = stringValue(request.projectId) ||
    stringValue(requestBinding.projectId);
  if (!projectId) {
    throw new WorkshopDraftError("workshop draft save requires projectId", 400);
  }
  const scopedPayload: WorkshopDraftPayload = payload;
  const requestedResourceId = stringValue(request.resourceId) || stringValue(requestBinding.resourceId);
  const existing = requestedResourceId
    ? await getWorkshopDraft(appRoot, draftId, storage, persistence, {
        projectId,
        resourceId: requestedResourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        ...tenant
      })
    : projects
      ? null
      : await getWorkshopDraft(appRoot, draftId, storage, persistence, { projectId, ...tenant });
  const savedBy = stringValue(request.savedBy) || existing?.savedBy || "local-builder";
  if (existing?.projectId && existing.projectId !== projectId) {
    throw new WorkshopDraftError("workshop draft cannot move to another project", 409);
  }
  const effectiveRequestedResourceId = requestedResourceId || recordResourceId(existing);
  const existingResourceId = recordResourceId(existing);
  if (existingResourceId && effectiveRequestedResourceId && existingResourceId !== effectiveRequestedResourceId) {
    throw new WorkshopDraftError("workshop draft cannot move to another project resource", 409);
  }
  const appId = canonicalWorkshopAppId(
    stringValue(request.appId) || existing?.appId,
    draftId
  );
  const nextVersion = (existing?.version ?? 0) + 1;
  const activePublication = effectiveRequestedResourceId ? await getPublishedWorkshopApp(appRoot, draftId, storage, persistence, { projectId, resourceId: effectiveRequestedResourceId, resourceType: WORKSHOP_RESOURCE_TYPE, ...tenant }) : null;
  const resourceStatus = activePublication ? "active" : "draft";

  const resourceResolution = await ensureWorkshopProjectResource(projects, {
    accessOptions: projectAccessOptions,
    projectId,
    resourceId: effectiveRequestedResourceId || undefined,
    name: stringValue(request.resourceName) || title,
    draftId,
    appId,
    actor: savedBy,
    status: resourceStatus,
    tags: [resourceStatus, `project:${projectId}`],
    metadata: { version: nextVersion, updatedAt: savedAt }
  });
  const resource = resourceResolution.resource;
  const resourceId = resource?.resourceId ?? effectiveRequestedResourceId;
  const record: WorkshopDraftRecord = {
    draftId,
    appId,
    projectId,
    ...(resourceId ? projectBindingFields(projectId, resourceId) : {}),
    title,
    purpose,
    payload: scopedPayload,
    createdAt: existing?.createdAt ?? savedAt,
    updatedAt: savedAt,
    savedBy,
    version: nextVersion
  };
  const recordId = scopedRecordId(draftId, record) ?? draftId;
  const namespace = workshopPersistenceNamespace(storage);

  const projectOps = !resourceResolution.createOperations && projects?.getResourceUpdateOperations && resourceId
    ? await projects.getResourceUpdateOperations(projectId, resourceId, {
        ...projectAccessOptions,
        name: record.title,
        status: resourceStatus,
        actor: record.savedBy,
        tags: uniqueStrings([
          "workshop",
          WORKSHOP_RESOURCE_TYPE,
          resourceStatus,
          `project:${record.projectId}`,
          `resource:${resourceId}`
        ]),
        metadata: {
          ...(resource?.metadata ?? {}),
          artifactType: "workshop",
          appId: record.appId,
          draftId: record.draftId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          version: record.version,
          updatedAt: record.updatedAt
        },
        ...tenant
      })
    : null;

  await persistenceService.writeBatch([
    {
      kind: "workshop-draft.upsert",
      namespace,
      ...tenant,
      draft: record
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: WORKSHOP_AREA,
        eventType: "workshop.draft.saved",
        recordId,
        ...tenant,
        payload: {
          at: nowIso(),
          event: "workshop.draft.saved",
          draftId,
          appId: record.appId,
          projectId: record.projectId,
          resourceId: record.resourceId,
          version: record.version
        }
      }
    },
    ...(resourceResolution.createOperations ?? projectOps?.operations ?? [])
  ]);
  return record;
}

export async function deleteWorkshopDraft(
  draftId: string,
  request: WorkshopTenantScope & { deletedBy?: string },
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService,
): Promise<WorkshopDraftDeleteResponse> {
  assertDraftId(draftId);
  const persistenceService = requireWorkshopPersistence(persistence);
  const projectId = stringValue(request.projectId);
  const resourceId = stringValue(request.resourceId);
  if (!projectId || !resourceId || request.resourceType !== WORKSHOP_RESOURCE_TYPE) {
    throw new WorkshopDraftError("workshop draft delete requires an exact runtime-workshop resource scope", 400);
  }
  const tenant = platformTenantScope(request);
  const deletedBy = stringValue(request.deletedBy) || "local-builder";
  const deletedAt = nowIso();

  let resource: PlatformProjectResourceRecord | null = null;
  if (projects?.getResource) {
    try {
      resource = (await projects.getResource(projectId, resourceId, request)).resource;
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
  }
  if (resource && resource.status !== "deleted" && projects?.deleteResource) {
    await projects.deleteResource(projectId, resourceId, {
      ...request,
      actor: deletedBy,
    });
  } else {
    await persistenceService.writeBatch([{
      kind: "workshop-draft.delete",
      namespace: workshopPersistenceNamespace(storage),
      ...tenant,
      draftId,
      projectId,
      resourceId,
    }]);
  }

  return { ok: true, draftId, projectId, resourceId, deletedAt };
}

function isNotFoundError(error: unknown): boolean {
  return isRecord(error) && error.status === 404;
}

export async function publishWorkshopDraft(
  appRoot: string,
  draftId: string,
  request: WorkshopDraftPublishRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService,
  filters: WorkshopTenantScope = {},
  internal: { additionalOperations?: PlatformPersistenceWriteOperation[]; preparedPublication?: PreparedWorkshopPublication } = {}
): Promise<WorkshopPublishedAppRecord> {
  const persistenceService = requireWorkshopPersistence(persistence);
  assertDraftId(draftId);
  const normalizedFilters = workshopFilters(filters);
  const tenant = platformTenantScope(filters);
  const projectAccessOptions = projectAccessOptionsFromUnknown(filters, "workshop.write");
  const draft = await getWorkshopDraft(appRoot, draftId, storage, persistence, normalizedFilters);
  if (!draft) {
    throw new WorkshopDraftError("workshop draft not found", 404);
  }
  const prepared = internal.preparedPublication;
  if (prepared && (prepared.draftId !== draftId || prepared.draftVersion !== draft.version || prepared.draftPayloadSha256 !== workshopPublicationSha256(draft.payload))) {
    throw new WorkshopDraftError("Workshop draft changed after publication validation", 409);
  }
  const publishFilters = {
    projectId: draft.projectId,
    ...(recordResourceId(draft) ? { resourceId: recordResourceId(draft) } : {}),
    ...(draft.resourceType ? { resourceType: draft.resourceType } : {}),
    ...tenant
  };
  const existing = await getPublishedWorkshopApp(appRoot, draftId, storage, persistence, publishFilters);
  const publishedAt = nowIso();
  const publishedBy = stringValue(request.publishedBy) || draft.savedBy || "local-builder";
  const approvalId = stringValue(request.approvalId);
  const sharePolicy = normalizeSharePolicy(request.sharePolicy ?? existing?.sharePolicy, {
    actor: publishedBy,
    updatedAt: publishedAt,
    previous: existing?.sharePolicy
  });
  const nextVersion = (existing?.version ?? 0) + 1;
  const resourceResolution = await ensureWorkshopProjectResource(projects, {
    accessOptions: projectAccessOptions,
    projectId: draft.projectId,
    resourceId: recordResourceId(draft) || undefined,
    name: draft.title,
    draftId,
    appId: draft.appId,
    actor: publishedBy,
    status: "active",
    tags: ["active", `project:${draft.projectId}`],
    metadata: {
      version: nextVersion,
      updatedAt: publishedAt,
      publishedAt,
      publishedBy,
      ...(approvalId ? { approvalId } : {}),
      draftVersion: draft.version,
      sharePolicyMode: sharePolicy.mode,
      sharePolicyMemberCount: sharePolicy.members.length,
      sharePolicyUpdatedAt: sharePolicy.updatedAt
    }
  });
  const resource = resourceResolution.resource;
  const resourceId = resource?.resourceId ?? recordResourceId(draft);
  const recordWithoutVersionHistory: WorkshopPublishedAppRecord = {
    draftId,
    appId: draft.appId,
    projectId: draft.projectId,
    ...(resourceId ? projectBindingFields(draft.projectId, resourceId) : {}),
    title: draft.title,
    purpose: draft.purpose,
    payload: prepared ? structuredClone(prepared.payload) : stripWorkshopPublicationBindings(draft.payload),
    publishedAt,
    publishedBy,
    draftVersion: draft.version,
    version: nextVersion,
    notes: stringValue(request.notes),
    ...(approvalId ? { approvalId } : {}),
    sharePolicy,
    ...(existing?.versionHistory ? { versionHistory: existing.versionHistory } : {}),
    auditTrail: [
      ...(existing?.auditTrail ?? []),
      auditEvent({
        actor: publishedBy,
        at: publishedAt,
        draftId,
        draftVersion: draft.version,
        eventType: "published",
        message: approvalId ? `Workshop app was published with approval ${approvalId}.` : "Workshop app was published.",
        version: nextVersion
      })
    ],
    ...(request.validation ? { validation: request.validation } : {})
  };
  const record: WorkshopPublishedAppRecord = {
    ...recordWithoutVersionHistory,
    versionHistory: versionHistoryForRecord(recordWithoutVersionHistory)
  };
  const recordId = scopedRecordId(draftId, record) ?? draftId;
  const namespace = workshopPersistenceNamespace(storage);

  const projectOps = !resourceResolution.createOperations && projects?.getResourceUpdateOperations && resourceId
    ? await projects.getResourceUpdateOperations(draft.projectId, resourceId, {
        ...projectAccessOptions,
        name: record.title,
        status: "active",
        actor: record.publishedBy,
        tags: uniqueStrings([
          "workshop",
          WORKSHOP_RESOURCE_TYPE,
          "active",
          `project:${record.projectId}`,
          `resource:${resourceId}`
        ]),
        metadata: {
          ...(resource?.metadata ?? {}),
          artifactType: "workshop",
          appId: record.appId,
          draftId: record.draftId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          version: record.version,
          updatedAt: record.publishedAt,
          publishedAt: record.publishedAt,
          publishedBy: record.publishedBy,
          ...(record.approvalId ? { approvalId: record.approvalId } : {}),
          draftVersion: record.draftVersion,
          sharePolicyMode: record.sharePolicy?.mode,
          sharePolicyMemberCount: record.sharePolicy?.members.length ?? 0,
          sharePolicyUpdatedAt: record.sharePolicy?.updatedAt
        },
        ...tenant
      })
    : null;

  await persistenceService.writeBatch([
    {
      kind: "workshop-published-app.upsert",
      expectedPublishedVersion: existing?.version ?? 0,
      expectedPublishedStateSha256: existing ? workshopPublishedStateSha256(existing) : null,
      namespace,
      ...tenant,
      ...(prepared ? { expectedDraft: { version: prepared.draftVersion, payloadSha256: prepared.draftPayloadSha256 } } : {}),
      app: record
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: WORKSHOP_AREA,
        eventType: "workshop.app.published",
        recordId,
        ...tenant,
        payload: {
          at: nowIso(),
          event: "workshop.app.published",
          draftId,
          appId: record.appId,
          projectId: record.projectId,
          resourceId: record.resourceId,
          draftVersion: record.draftVersion,
          version: record.version,
          ...(record.approvalId ? { approvalId: record.approvalId } : {})
        }
      }
    },
    ...(resourceResolution.createOperations ?? projectOps?.operations ?? []),
    ...(internal.additionalOperations ?? [])
  ]);
  return record;
}

export async function updatePublishedWorkshopAppSharePolicy(
  appRoot: string,
  draftId: string,
  request: WorkshopSharePolicyUpdateRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopPublishedAppRecord> {
  const persistenceService = requireWorkshopPersistence(persistence);
  assertDraftId(draftId);
  const normalizedFilters = workshopFilters(filters);
  const tenant = platformTenantScope(filters);
  const projectAccessOptions = projectAccessOptionsFromUnknown(filters, "workshop.write");
  const existing = await getPublishedWorkshopApp(appRoot, draftId, storage, persistence, normalizedFilters);
  if (!existing) {
    throw new WorkshopDraftError("workshop app not found", 404);
  }
  const updatedAt = nowIso();
  const updatedBy = stringValue(request.actor) || projectAccessOptions.actor || existing.publishedBy || "local-builder";
  const sharePolicy = normalizeSharePolicy(request, {
    actor: updatedBy,
    updatedAt,
    previous: existing.sharePolicy
  });
  const record: WorkshopPublishedAppRecord = {
    ...existing,
    sharePolicy,
    auditTrail: [
      ...(existing.auditTrail ?? []),
      auditEvent({
        actor: updatedBy,
        at: updatedAt,
        draftId,
        draftVersion: existing.draftVersion,
        eventType: "share_policy_updated",
        message: sharePolicy.mode === "explicit_members"
          ? `Share policy updated for ${sharePolicy.members.length} explicit member${sharePolicy.members.length === 1 ? "" : "s"}.`
          : "Share policy updated to inherit project member access.",
        version: existing.version
      })
    ]
  };
  const recordId = scopedRecordId(draftId, record) ?? draftId;
  const namespace = workshopPersistenceNamespace(storage);
  const resourceId = recordResourceId(record);
  const resource = projects && resourceId
    ? await getWorkshopProjectResource(projects, record.projectId, resourceId, updatedBy, projectAccessOptions)
    : null;
  const projectOps = projects?.getResourceUpdateOperations && resourceId
    ? await projects.getResourceUpdateOperations(record.projectId, resourceId, {
        ...projectAccessOptions,
        actor: updatedBy,
        metadata: {
          ...(resource?.metadata ?? {}),
          artifactType: "workshop",
          appId: record.appId,
          draftId: record.draftId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          version: record.version,
          publishedAt: record.publishedAt,
          publishedBy: record.publishedBy,
          draftVersion: record.draftVersion,
          sharePolicyMode: sharePolicy.mode,
          sharePolicyMemberCount: sharePolicy.members.length,
          sharePolicyUpdatedAt: sharePolicy.updatedAt,
          sharePolicyUpdatedBy: sharePolicy.updatedBy
        },
        ...tenant
      })
    : null;

  await persistenceService.writeBatch([
    {
      kind: "workshop-published-app.upsert",
      expectedPublishedVersion: existing?.version ?? 0,
      expectedPublishedStateSha256: existing ? workshopPublishedStateSha256(existing) : null,
      namespace,
      ...tenant,
      app: record
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: WORKSHOP_AREA,
        eventType: "workshop.app.share_policy_updated",
        recordId,
        ...tenant,
        payload: {
          at: updatedAt,
          event: "workshop.app.share_policy_updated",
          draftId,
          appId: record.appId,
          projectId: record.projectId,
          resourceId: record.resourceId,
          version: record.version,
          ...(record.approvalId ? { approvalId: record.approvalId } : {}),
          sharePolicyMode: sharePolicy.mode,
          sharePolicyMemberCount: sharePolicy.members.length
        }
      }
    },
    ...(projectOps?.operations ?? [])
  ]);
  return record;
}

export async function rollbackPublishedWorkshopApp(
  appRoot: string,
  draftId: string,
  request: WorkshopPublishedAppRollbackRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService,
  filters: WorkshopTenantScope = {}
): Promise<WorkshopPublishedAppRecord> {
  const persistenceService = requireWorkshopPersistence(persistence);
  assertDraftId(draftId);
  const normalizedFilters = workshopFilters(filters);
  const tenant = platformTenantScope(filters);
  const projectAccessOptions = projectAccessOptionsFromUnknown(filters, "workshop.write");
  const existing = await getPublishedWorkshopApp(appRoot, draftId, storage, persistence, normalizedFilters);
  if (!existing) {
    throw new WorkshopDraftError("workshop app not found", 404);
  }
  const targetVersion = positiveIntegerValue(request.version);
  if (!targetVersion) {
    throw new WorkshopDraftError("workshop rollback requires a positive version", 400);
  }
  const history = versionHistoryForRecord(existing);
  const target = history.find((entry) => entry.version === targetVersion);
  if (!target) {
    throw new WorkshopDraftError("workshop published version not found", 404);
  }
  const rolledBackAt = nowIso();
  const rolledBackBy = stringValue(request.actor) || projectAccessOptions.actor || existing.publishedBy || "local-builder";
  const nextVersion = existing.version + 1;
  const recordWithoutVersionHistory: WorkshopPublishedAppRecord = {
    ...existing,
    title: target.title,
    purpose: target.purpose,
    payload: target.payload,
    publishedAt: rolledBackAt,
    publishedBy: rolledBackBy,
    draftVersion: target.draftVersion,
    version: nextVersion,
    notes: stringValue(request.notes) || `Rolled back to version ${target.version}`,
    validation: target.validation,
    auditTrail: [
      ...(existing.auditTrail ?? []),
      auditEvent({
        actor: rolledBackBy,
        at: rolledBackAt,
        draftId,
        draftVersion: target.draftVersion,
        eventType: "rolled_back",
        message: `Workshop app rolled back to version ${target.version}.`,
        version: nextVersion
      })
    ]
  };
  const record: WorkshopPublishedAppRecord = {
    ...recordWithoutVersionHistory,
    versionHistory: [
      ...history.filter((entry) => entry.version !== nextVersion),
      {
        ...versionSnapshotForRecord(recordWithoutVersionHistory),
        restoredFromVersion: target.version
      }
    ].sort((left, right) => left.version - right.version)
  };
  const recordId = scopedRecordId(draftId, record) ?? draftId;
  const namespace = workshopPersistenceNamespace(storage);
  const resourceId = recordResourceId(record);
  const resource = projects && resourceId
    ? await getWorkshopProjectResource(projects, record.projectId, resourceId, rolledBackBy, projectAccessOptions)
    : null;
  const projectOps = projects?.getResourceUpdateOperations && resourceId
    ? await projects.getResourceUpdateOperations(record.projectId, resourceId, {
        ...projectAccessOptions,
        name: record.title,
        status: "active",
        actor: rolledBackBy,
        metadata: {
          ...(resource?.metadata ?? {}),
          artifactType: "workshop",
          appId: record.appId,
          draftId: record.draftId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          version: record.version,
          updatedAt: record.publishedAt,
          publishedAt: record.publishedAt,
          publishedBy: record.publishedBy,
          draftVersion: record.draftVersion,
          restoredFromVersion: target.version
        },
        ...tenant
      })
    : null;

  await persistenceService.writeBatch([
    {
      kind: "workshop-published-app.upsert",
      expectedPublishedVersion: existing?.version ?? 0,
      expectedPublishedStateSha256: existing ? workshopPublishedStateSha256(existing) : null,
      namespace,
      ...tenant,
      app: record
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: WORKSHOP_AREA,
        eventType: "workshop.app.rolled_back",
        recordId,
        ...tenant,
        payload: {
          at: rolledBackAt,
          event: "workshop.app.rolled_back",
          draftId,
          appId: record.appId,
          projectId: record.projectId,
          resourceId: record.resourceId,
          version: record.version,
          restoredFromVersion: target.version
        }
      }
    },
    ...(projectOps?.operations ?? [])
  ]);
  return record;
}
