import { randomUUID } from "node:crypto";
import type {
  PlatformApplicationReferenceKind,
  PlatformApplicationReferences,
  PlatformApplicationOperationalRole,
  PlatformApplicationWorkbenchBinding,
  PlatformApplicationWorkbenchListResponse,
  PlatformApplicationWorkbenchPublishRequest,
  PlatformApplicationWorkbenchRecord,
  PlatformApplicationWorkbenchResponse,
  PlatformApplicationWorkbenchSaveRequest,
  PlatformApplicationWorkbenchStatus,
  PlatformApplicationWorkbenchTemplate
} from "#shared/applications";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformApplicationWorkbenchCursor,
  PlatformApplicationWorkbenchPersistence
} from "./platform_application_workbench_persistence.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformApplicationWorkbenchService {
  list(options?: { limit?: number; status?: string | null; projectId?: string | null }): Promise<PlatformApplicationWorkbenchListResponse>;
  get(applicationId: string): Promise<PlatformApplicationWorkbenchResponse>;
  create(request: PlatformApplicationWorkbenchSaveRequest): Promise<PlatformApplicationWorkbenchResponse>;
  update(applicationId: string, request: PlatformApplicationWorkbenchSaveRequest): Promise<PlatformApplicationWorkbenchResponse>;
  publish(applicationId: string, request?: PlatformApplicationWorkbenchPublishRequest): Promise<PlatformApplicationWorkbenchResponse>;
  unpublish(applicationId: string, request?: PlatformApplicationWorkbenchPublishRequest): Promise<PlatformApplicationWorkbenchResponse>;
  listApplications(options?: { limit?: number; status?: string | null; publishedOnly?: boolean; projectId?: string | null } & PlatformTenantScope): Promise<PlatformApplicationWorkbenchRecord[]>;
  getApplication(applicationId: string, tenant?: PlatformTenantScope): Promise<PlatformApplicationWorkbenchRecord | null>;
  getApplicationAt(applicationId: string, at: string, tenant?: PlatformTenantScope): Promise<PlatformApplicationWorkbenchRecord | null>;
}

export class PlatformApplicationWorkbenchError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const APPLICATIONS_AREA = "applications";
const WORKBENCH_RECORD_TYPE = "workbench-app";
const WORKBENCH_LIST_PAGE_SIZE = 500;
const SAFE_ID_RE = /^[a-zA-Z0-9_.:-]+$/;
const VALID_TEMPLATES: PlatformApplicationWorkbenchTemplate[] = ["operations", "case_management", "agent_console", "custom"];
const VALID_BINDING_KINDS: PlatformApplicationReferenceKind[] = ["ontology_object_type", "saved_object_set", "action_type", "tool"];
const VALID_OPERATIONAL_ROLES: PlatformApplicationOperationalRole[] = ["context", "event", "risk", "focus", "evidence", "decision"];

function nowIso(): string {
  return new Date().toISOString();
}

function boundedLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : 100, 500));
}

function workbenchCursorKey(cursor: PlatformApplicationWorkbenchCursor): string {
  return `${cursor.updatedAt}\0${cursor.applicationId}`;
}

function workbenchNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function assertApplicationId(applicationId: string): void {
  if (!applicationId || !SAFE_ID_RE.test(applicationId)) {
    throw new PlatformApplicationWorkbenchError("invalid application id", 400);
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeTemplate(value: unknown): PlatformApplicationWorkbenchTemplate {
  return typeof value === "string" && VALID_TEMPLATES.includes(value as PlatformApplicationWorkbenchTemplate)
    ? value as PlatformApplicationWorkbenchTemplate
    : "operations";
}

function normalizeStatus(value: unknown): PlatformApplicationWorkbenchStatus | undefined {
  return value === "draft" || value === "published" || value === "archived" ? value : undefined;
}

function emptyReferences(): PlatformApplicationReferences {
  return {
    ontologyObjectTypes: [],
    savedObjectSets: [],
    actionTypes: [],
    tools: []
  };
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function normalizeReferenceList(values: unknown): string[] {
  return Array.isArray(values) ? unique(values.filter((value): value is string => typeof value === "string")) : [];
}

function normalizeBindings(value: unknown): PlatformApplicationWorkbenchBinding[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PlatformApplicationWorkbenchBinding[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const input = item as Partial<PlatformApplicationWorkbenchBinding>;
    const id = textValue(input.id);
    const kind = input.kind;
    if (!id || !VALID_BINDING_KINDS.includes(kind as PlatformApplicationReferenceKind)) return [];
    const key = `${kind}:${id}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      kind: kind as PlatformApplicationReferenceKind,
      id,
      ...(textValue(input.label) ? { label: textValue(input.label) } : {}),
      required: input.required !== false,
      ...(VALID_OPERATIONAL_ROLES.includes(input.operationalRole as PlatformApplicationOperationalRole)
        ? { operationalRole: input.operationalRole as PlatformApplicationOperationalRole }
        : {})
    }];
  });
}

function referencesFromBindings(bindings: PlatformApplicationWorkbenchBinding[]): PlatformApplicationReferences {
  return {
    ontologyObjectTypes: unique(bindings.filter((binding) => binding.kind === "ontology_object_type").map((binding) => binding.id)),
    savedObjectSets: unique(bindings.filter((binding) => binding.kind === "saved_object_set").map((binding) => binding.id)),
    actionTypes: unique(bindings.filter((binding) => binding.kind === "action_type").map((binding) => binding.id)),
    tools: unique(bindings.filter((binding) => binding.kind === "tool").map((binding) => binding.id))
  };
}

function normalizeReferences(
  value: PlatformApplicationWorkbenchSaveRequest["references"],
  bindings: PlatformApplicationWorkbenchBinding[],
  existing?: PlatformApplicationReferences
): PlatformApplicationReferences {
  const fromBindings = referencesFromBindings(bindings);
  return {
    ontologyObjectTypes: unique([
      ...(existing?.ontologyObjectTypes ?? []),
      ...fromBindings.ontologyObjectTypes,
      ...normalizeReferenceList(value?.ontologyObjectTypes)
    ]),
    savedObjectSets: unique([
      ...(existing?.savedObjectSets ?? []),
      ...fromBindings.savedObjectSets,
      ...normalizeReferenceList(value?.savedObjectSets)
    ]),
    actionTypes: unique([
      ...(existing?.actionTypes ?? []),
      ...fromBindings.actionTypes,
      ...normalizeReferenceList(value?.actionTypes)
    ]),
    tools: unique([
      ...(existing?.tools ?? []),
      ...fromBindings.tools,
      ...normalizeReferenceList(value?.tools)
    ])
  };
}

function defaultRoutePath(applicationId: string): string {
  return `/foundry/apps/${encodeURIComponent(applicationId)}`;
}

function previewUrl(applicationId: string): string {
  return `/foundry/?section=applications&app=${encodeURIComponent(applicationId)}&mode=preview`;
}

function createApplicationId(): string {
  return `app-${randomUUID().slice(0, 8)}`;
}

function listResponse(apps: PlatformApplicationWorkbenchRecord[]): PlatformApplicationWorkbenchListResponse {
  return {
    ok: true,
    kind: "platform_application_workbench",
    generatedAt: nowIso(),
    total: apps.length,
    apps,
    summary: {
      draft: apps.filter((app) => app.status === "draft").length,
      published: apps.filter((app) => app.status === "published").length,
      archived: apps.filter((app) => app.status === "archived").length
    }
  };
}

function detailResponse(app: PlatformApplicationWorkbenchRecord | null): PlatformApplicationWorkbenchResponse {
  return {
    ok: true,
    kind: "platform_application_workbench_app",
    generatedAt: nowIso(),
    app
  };
}

function requireApplicationWorkbenchPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new PlatformApplicationWorkbenchError("PostgreSQL persistence is required for Application Workbench storage", 503);
  }
  return persistence;
}

function requireApplicationWorkbenchStore(
  persistence: PlatformPersistenceService
): PlatformApplicationWorkbenchPersistence {
  if (!persistence.applicationWorkbench) {
    throw new PlatformApplicationWorkbenchError("PostgreSQL Application Workbench dedicated persistence is required", 503);
  }
  return persistence.applicationWorkbench;
}

async function writeRecord(
  record: PlatformApplicationWorkbenchRecord,
  eventType: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<void> {
  const persistenceService = requireApplicationWorkbenchPersistence(persistence);
  const namespace = workbenchNamespace(storage);
  const tenant = platformTenantScope(tenantScope);
  await persistenceService.writeBatch([
    {
      kind: "application-workbench.upsert",
      namespace,
      ...tenant,
      record
    },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: APPLICATIONS_AREA,
        eventType,
        recordId: record.applicationId,
        payload: {
          at: nowIso(),
          event: eventType,
          applicationId: record.applicationId,
          status: record.status,
          draftVersion: record.draftVersion,
          version: record.version
        }
      }
    }
  ]);
}

export async function getApplicationWorkbenchRecord(
  _appRoot: string,
  applicationId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformApplicationWorkbenchRecord | null> {
  try {
    assertApplicationId(applicationId);
    const persistenceService = requireApplicationWorkbenchPersistence(persistence);
    return await requireApplicationWorkbenchStore(persistenceService).getWorkbenchApp(
      workbenchNamespace(storage),
      applicationId,
      platformTenantScope(tenantScope)
    );
  } catch (error) {
    if (error instanceof PlatformApplicationWorkbenchError) throw error;
    rethrowConfiguredPersistenceError(persistence, error, "Read application workbench app");
    return null;
  }
}

export async function getApplicationWorkbenchRecordAt(
  _appRoot: string,
  applicationId: string,
  at: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformApplicationWorkbenchRecord | null> {
  try {
    assertApplicationId(applicationId);
    if (!Number.isFinite(Date.parse(at))) {
      throw new PlatformApplicationWorkbenchError("application workbench history time must be an ISO timestamp", 400);
    }
    const persistenceService = requireApplicationWorkbenchPersistence(persistence);
    return await requireApplicationWorkbenchStore(persistenceService).getWorkbenchAppAt(
      workbenchNamespace(storage),
      applicationId,
      new Date(at).toISOString(),
      platformTenantScope(tenantScope)
    );
  } catch (error) {
    if (error instanceof PlatformApplicationWorkbenchError) throw error;
    rethrowConfiguredPersistenceError(persistence, error, "Read historical application workbench app");
    return null;
  }
}

export async function listApplicationWorkbenchRecords(
  _appRoot: string,
  options: { limit?: number; status?: string | null; publishedOnly?: boolean; projectId?: string | null } & PlatformTenantScope = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformApplicationWorkbenchRecord[]> {
  const limit = boundedLimit(options.limit);
  const status = normalizeStatus(options.status) ?? (options.publishedOnly ? "published" : undefined);
  const projectId = textValue(options.projectId);
  const tenant = platformTenantScope(options);
  const persistenceService = requireApplicationWorkbenchPersistence(persistence);
  const store = requireApplicationWorkbenchStore(persistenceService);
  const records: PlatformApplicationWorkbenchRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: PlatformApplicationWorkbenchCursor | undefined;
  while (records.length < limit) {
    const page = await store.listWorkbenchAppsPage(workbenchNamespace(storage), {
      ...(status ? { status } : {}),
      ...tenant,
      limit: WORKBENCH_LIST_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    records.push(...page.apps.filter((record) =>
      (!status || record.status === status) && (!projectId || record.projectId === projectId)
    ));
    const nextCursor = page.nextCursor;
    if (!nextCursor) break;
    const cursorKey = workbenchCursorKey(nextCursor);
    if (seenCursors.has(cursorKey)) {
      throw new Error("application workbench pagination cursor did not advance");
    }
    seenCursors.add(cursorKey);
    cursor = nextCursor;
  }
  return records.slice(0, limit);
}

function buildRecord(
  request: PlatformApplicationWorkbenchSaveRequest,
  existing?: PlatformApplicationWorkbenchRecord
): PlatformApplicationWorkbenchRecord {
  const at = nowIso();
  const applicationId = existing?.applicationId ?? createApplicationId();
  const actor = requiredApplicationWorkbenchActor(request.actor, "application workbench save");
  const bindings = request.bindings ? normalizeBindings(request.bindings) : existing?.bindings ?? [];
  const references = normalizeReferences(request.references, bindings, existing?.references);
  const status = existing?.status === "archived" ? "draft" : existing?.status ?? "draft";
  const routePath = textValue(request.routePath) ?? existing?.routePath ?? defaultRoutePath(applicationId);
  return {
    applicationId,
    title: textValue(request.title) ?? existing?.title ?? "New application",
    description: textValue(request.description) ?? existing?.description ?? "Operational application managed in the application workbench.",
    projectId: requiredApplicationWorkbenchProjectId(request.projectId, existing),
    status,
    icon: textValue(request.icon) ?? existing?.icon ?? "applications",
    template: request.template ? normalizeTemplate(request.template) : existing?.template ?? "operations",
    routePath,
    previewUrl: previewUrl(applicationId),
    createdAt: existing?.createdAt ?? at,
    createdBy: existing?.createdBy ?? actor,
    updatedAt: at,
    updatedBy: actor,
    draftVersion: (existing?.draftVersion ?? 0) + 1,
    version: existing?.version ?? 0,
    ...(existing?.publishedAt ? { publishedAt: existing.publishedAt } : {}),
    ...(existing?.publishedBy ? { publishedBy: existing.publishedBy } : {}),
    ...(existing?.unpublishedAt ? { unpublishedAt: existing.unpublishedAt } : {}),
    ...(existing?.unpublishedBy ? { unpublishedBy: existing.unpublishedBy } : {}),
    ...(textValue(request.notes) ?? existing?.notes ? { notes: textValue(request.notes) ?? existing?.notes } : {}),
    references,
    bindings
  };
}

function requiredApplicationWorkbenchActor(value: unknown, label: string): string {
  const actor = textValue(value);
  if (!actor) throw new PlatformApplicationWorkbenchError(`${label} verified actor is required`, 401);
  return actor;
}

function requiredApplicationWorkbenchProjectId(value: unknown, existing?: PlatformApplicationWorkbenchRecord): string {
  const projectId = textValue(value) ?? textValue(existing?.projectId);
  if (!projectId) throw new PlatformApplicationWorkbenchError("application workbench save requires projectId", 400);
  return projectId;
}

export function createPlatformApplicationWorkbenchService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): PlatformApplicationWorkbenchService {
  const tenant = platformTenantScope(tenantScope);
  return {
    listApplications: (options = {}) => listApplicationWorkbenchRecords(appRoot, { ...options, ...platformTenantScope({ ...tenant, ...options }) }, storage, persistence),
    getApplication: (applicationId, scope = {}) => getApplicationWorkbenchRecord(appRoot, applicationId, storage, persistence, platformTenantScope({ ...tenant, ...scope })),
    getApplicationAt: (applicationId, at, scope = {}) => getApplicationWorkbenchRecordAt(appRoot, applicationId, at, storage, persistence, platformTenantScope({ ...tenant, ...scope })),
    list: async (options = {}) => listResponse(await listApplicationWorkbenchRecords(appRoot, { ...options, ...tenant }, storage, persistence)),
    get: async (applicationId) => detailResponse(await getApplicationWorkbenchRecord(appRoot, applicationId, storage, persistence, tenant)),
    create: async (request) => {
      const record = buildRecord(request);
      await writeRecord(record, "application.workbench.created", storage, persistence, tenant);
      return detailResponse(record);
    },
    update: async (applicationId, request) => {
      const existing = await getApplicationWorkbenchRecord(appRoot, applicationId, storage, persistence, tenant);
      if (!existing) throw new PlatformApplicationWorkbenchError("application workbench app not found", 404);
      const record = buildRecord(request, existing);
      await writeRecord(record, "application.workbench.saved", storage, persistence, tenant);
      return detailResponse(record);
    },
    publish: async (applicationId, request = {}) => {
      const existing = await getApplicationWorkbenchRecord(appRoot, applicationId, storage, persistence, tenant);
      if (!existing) throw new PlatformApplicationWorkbenchError("application workbench app not found", 404);
      const at = nowIso();
      const actor = requiredApplicationWorkbenchActor(request.actor, "application workbench publish");
      const record: PlatformApplicationWorkbenchRecord = {
        ...existing,
        status: "published",
        updatedAt: at,
        updatedBy: actor,
        publishedAt: at,
        publishedBy: actor,
        version: existing.version + 1,
        ...(textValue(request.notes) ? { notes: textValue(request.notes) } : existing.notes ? { notes: existing.notes } : {})
      };
      await writeRecord(record, "application.workbench.published", storage, persistence, tenant);
      return detailResponse(record);
    },
    unpublish: async (applicationId, request = {}) => {
      const existing = await getApplicationWorkbenchRecord(appRoot, applicationId, storage, persistence, tenant);
      if (!existing) throw new PlatformApplicationWorkbenchError("application workbench app not found", 404);
      const at = nowIso();
      const actor = requiredApplicationWorkbenchActor(request.actor, "application workbench unpublish");
      const record: PlatformApplicationWorkbenchRecord = {
        ...existing,
        status: "archived",
        updatedAt: at,
        updatedBy: actor,
        unpublishedAt: at,
        unpublishedBy: actor,
        ...(textValue(request.notes) ? { notes: textValue(request.notes) } : existing.notes ? { notes: existing.notes } : {})
      };
      await writeRecord(record, "application.workbench.unpublished", storage, persistence, tenant);
      return detailResponse(record);
    }
  };
}
