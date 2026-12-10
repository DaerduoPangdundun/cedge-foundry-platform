import type {
  PlatformAgentDraftRecord
} from "#shared/agents";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import {
  AGENT_LIFECYCLE_RESOURCE_RENAME,
  type PlatformProjectAccessOptions,
  type PlatformProjectService
} from "../../projects/platform_project_contract.js";
import {
  propagatedProjectAccessElevation
} from "../../projects/access/platform_project_access_elevation.js";
import {
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import {
  requireAgentTenantScope as platformTenantScope
} from "../access/platform_agent_tenant_scope.js";
import type { PlatformAgentProjectResourceFilters } from "../platform_agent_contract.js";
import type {
  PlatformAgentDraftPage,
  PlatformAgentDraftPageCursor,
  PlatformAgentPersistence
} from "../support/platform_agent_persistence.js";
import {
  AGENT_RESOURCE_TYPE,
  PlatformAgentError,
  boundedLimit,
  normalizeAgentDraftRecord,
  stringValue
} from "../models/platform_agent_model.js";

const PUBLISHED_FUNCTION_DRAFT_PAGE_LIMIT = 500;

export interface PlatformAgentDraftStore {
  save(
    draft: PlatformAgentDraftRecord,
    eventType: string,
    options?: PlatformAgentDraftSaveOptions
  ): Promise<PlatformAgentDraftRecord>;
  load(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
  loadPersistedInScope(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
  hasProjectResourceFilters(filters?: PlatformAgentProjectResourceFilters): boolean;
  loadInScope(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
  listDraftRecords(limit: number, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentDraftRecord[]>;
  listDraftRecordsPage(limit: number, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentDraftPage>;
  listPublishedFunctionDrafts(
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord[]>;
  loadPublishedFunctionDraft(
    functionId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord | null>;
}

export interface PlatformAgentDraftSaveOptions {
  projectAccess?: PlatformProjectAccessOptions;
  projectResourceOperations?: PlatformPersistenceWriteOperation[];
  tenant?: PlatformTenantScope;
}

export interface PlatformAgentDraftStoreOptions {
  area: string;
  namespace: string;
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
}

export function createPlatformAgentDraftStore(options: PlatformAgentDraftStoreOptions): PlatformAgentDraftStore {
  const fallback = new Map<string, PlatformAgentDraftRecord>();

  function draftKey(agentId: string, tenant: PlatformTenantScope = {}): string {
    const resolved = platformTenantScope(tenant);
    return `${resolved.organizationId}\0${resolved.spaceId}\0${agentId}`;
  }

  function fallbackDrafts(tenant: PlatformTenantScope = {}): PlatformAgentDraftRecord[] {
    const resolved = platformTenantScope(tenant);
    const prefix = `${resolved.organizationId}\0${resolved.spaceId}\0`;
    return Array.from(fallback.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([, draft]) => draft);
  }

  function dedicatedPersistence(): PlatformAgentPersistence {
    if (!options.persistence?.agents) {
      throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
    }
    return options.persistence.agents;
  }

  function normalizeDraft(draft: PlatformAgentDraftRecord): PlatformAgentDraftRecord {
    return normalizeAgentDraftRecord(draft);
  }

  function uniqueStrings(values: string[]): string[] {
    return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
  }

  function boundedPublishedFunctionLimit(value: number): number {
    return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value) : 25, PUBLISHED_FUNCTION_DRAFT_PAGE_LIMIT));
  }

  function publishedFunctionDraftCursorKey(cursor: PlatformAgentDraftPageCursor): string {
    return `${cursor.updatedAt}\0${cursor.agentId}`;
  }

  function agentProjectResourceMetadata(
    draft: PlatformAgentDraftRecord,
    existing?: Record<string, unknown>
  ): Record<string, unknown> {
    return {
      ...(existing ?? {}),
      artifactType: "agent",
      agentId: draft.agentId,
      agentType: draft.agentType,
      resourceType: AGENT_RESOURCE_TYPE,
      status: draft.status,
      model: draft.model,
      executionMode: draft.executionMode ?? "tool_loop",
      outputContract: draft.outputContract,
      speechModel: draft.speechModel,
      version: draft.version,
      publishedAt: draft.publishedAt,
      publishedBy: draft.publishedBy,
      publishSettings: draft.publishSettings,
      publishedFunction: draft.publishedFunction,
      toolNames: draft.toolNames,
      toolBindings: draft.toolBindings,
      savedObjectSetIds: draft.objectSetIds,
      updatedAt: draft.updatedAt
    };
  }

  async function agentWriteOperations(
    draft: PlatformAgentDraftRecord,
    eventType: string,
    saveOptions: PlatformAgentDraftSaveOptions = {}
  ): Promise<PlatformPersistenceWriteOperation[]> {
    const tenant = platformTenantScope(saveOptions.tenant);
    const ops: PlatformPersistenceWriteOperation[] = [
      ...(saveOptions.projectResourceOperations ?? []),
      {
        ...tenant,
        kind: "agent-draft.upsert",
        namespace: options.namespace,
        draft
      },
      {
        kind: "event.append",
        event: {
          ...tenant,
          namespace: options.namespace,
          area: options.area,
          eventType,
          recordId: draft.agentId,
          payload: {
            agentId: draft.agentId,
            name: draft.name,
            status: draft.status,
            projectId: draft.projectId,
            resourceId: draft.resourceId,
            resourceType: draft.resourceType,
            version: draft.version,
            updatedBy: draft.updatedBy,
            updatedAt: draft.updatedAt,
            publishSettings: draft.publishSettings,
            publishedFunction: draft.publishedFunction
          }
        }
      }
    ];

    if (
      saveOptions.projectResourceOperations === undefined
      && options.projects?.getResourceUpdateOperations
      && draft.resourceId
    ) {
      const projectAccess = projectResourceAccessOptions({
        ...(saveOptions.projectAccess ?? {}),
        ...tenant
      });
      if (projectAccess.actor !== draft.updatedBy) {
        throw new PlatformAgentError("agent project resource update actor does not match verified project access", 403);
      }
      const projectResult = await options.projects.getResourceUpdateOperations(draft.projectId, draft.resourceId, {
        ...projectAccess,
        ...tenant,
        [AGENT_LIFECYCLE_RESOURCE_RENAME]: true,
        name: draft.name,
        status: draft.status === "published" || draft.publishedAt ? "active" : "draft",
        actor: draft.updatedBy,
        tags: uniqueStrings([
          "agent-studio",
          AGENT_RESOURCE_TYPE,
          draft.agentType,
          draft.status,
          `project:${draft.projectId}`,
          `resource:${draft.resourceId}`
        ]),
        metadata: agentProjectResourceMetadata(draft)
      });
      ops.push(...projectResult.operations);
    }

    return ops;
  }

  async function save(
    draft: PlatformAgentDraftRecord,
    eventType: string,
    saveOptions: PlatformAgentDraftSaveOptions = {}
  ): Promise<PlatformAgentDraftRecord> {
    const normalized = normalizeDraft(draft);
    if (options.persistence) {
      const operations = await agentWriteOperations(normalized, eventType, saveOptions);
      await options.persistence.writeBatch(operations);
    } else {
      fallback.set(draftKey(normalized.agentId, saveOptions.tenant), normalized);
    }
    return normalized;
  }

  async function load(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    const scopedFilters = { ...filters, ...platformTenantScope(filters) };
    if (options.persistence) {
      const draft = await dedicatedPersistence().getAgentDraft(options.namespace, agentId, scopedFilters);
      return draft ? normalizeDraft(draft) : null;
    }
    const draft = fallback.get(draftKey(agentId, scopedFilters));
    return draft ? normalizeDraft(draft) : null;
  }

  async function loadPersistedInScope(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    if (!options.persistence) return null;
    const draft = await dedicatedPersistence().getAgentDraft(options.namespace, agentId, {
      ...filters,
      ...platformTenantScope(filters)
    });
    return draft ? normalizeDraft(draft) : null;
  }

  function hasProjectResourceFilters(filters: PlatformAgentProjectResourceFilters = {}): boolean {
    return Boolean(
      stringValue(filters.projectId, "") ||
      stringValue(filters.resourceId, "") ||
      stringValue(filters.resourceType, "")
    );
  }

  function projectResourceAccessOptions(filters: PlatformAgentProjectResourceFilters = {}): PlatformAgentProjectResourceFilters {
    const actor = stringValue(filters.actor, "");
    if (!actor) {
      throw new PlatformAgentError("agent project resource access requires verified project authority", 403);
    }
    return {
      ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
      ...(filters.spaceId ? { spaceId: filters.spaceId } : {}),
      actor,
      ...(filters.actorGroups?.length ? { actorGroups: filters.actorGroups } : {}),
      ...propagatedProjectAccessElevation(filters)
    };
  }

  async function draftHasVisibleProjectResource(
    draft: PlatformAgentDraftRecord,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<boolean> {
    if (!options.projects?.getResource) return true;
    try {
      const response = await options.projects.getResource(
        draft.projectId,
        draft.resourceId,
        projectResourceAccessOptions(filters)
      );
      return response.resource.resourceType === AGENT_RESOURCE_TYPE && response.resource.status !== "archived";
    } catch (error) {
      const status = serviceErrorStatus(error);
      if (status === 404 || status === 410) return false;
      throw error;
    }
  }

  async function filterDraftsWithVisibleProjectResources(
    drafts: PlatformAgentDraftRecord[],
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord[]> {
    if (!options.projects?.getResource) return drafts;
    const visible: PlatformAgentDraftRecord[] = [];
    for (const draft of drafts) {
      if (await draftHasVisibleProjectResource(draft, filters)) visible.push(draft);
    }
    return visible;
  }

  async function loadInScope(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    if (options.persistence) {
      const draft = await loadPersistedInScope(agentId, filters);
      return draft && projectContextMatches(draft, filters) && await draftHasVisibleProjectResource(draft, filters) ? draft : null;
    }
    const draft = await load(agentId, filters);
    return draft && projectContextMatches(draft, filters) && await draftHasVisibleProjectResource(draft, filters) ? draft : null;
  }

  async function listDraftRecords(
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const projectId = stringValue(filters.projectId, "");
    const resourceId = stringValue(filters.resourceId, "");
    const resourceType = stringValue(filters.resourceType, "");
    const queryLimit = Math.min(cappedLimit + 25, 100);
    const records = options.persistence
      ? (await dedicatedPersistence().listAgentDrafts(options.namespace, queryLimit, {
          ...platformTenantScope(filters),
          ...(projectId ? { projectId } : {}),
          ...(resourceId ? { resourceId } : {}),
          ...(resourceType ? { resourceType } : {})
        })).map((record) => normalizeDraft(record))
      : fallbackDrafts(filters)
          .map(normalizeDraft)
          .filter((record) => !projectId || record.projectId === projectId)
          .filter((record) => !resourceId || record.resourceId === resourceId)
          .filter((record) => !resourceType || record.resourceType === resourceType);
    const sorted = records
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    const visible = await filterDraftsWithVisibleProjectResources(sorted, filters);
    return visible.slice(0, cappedLimit);
  }

  async function listDraftRecordsPage(
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftPage> {
    const cappedLimit = boundedLimit(limit);
    const projectId = stringValue(filters.projectId, "");
    const resourceId = stringValue(filters.resourceId, "");
    const resourceType = stringValue(filters.resourceType, "");
    const cursor = filters.cursor;

    if (!options.persistence) {
      const records = fallbackDrafts(filters)
        .map(normalizeDraft)
        .filter((record) => !projectId || record.projectId === projectId)
        .filter((record) => !resourceId || record.resourceId === resourceId)
        .filter((record) => !resourceType || record.resourceType === resourceType)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))
        .filter((record) => !cursor || record.updatedAt < cursor.updatedAt || (
          record.updatedAt === cursor.updatedAt && record.agentId < cursor.agentId
        ));
      const visible = await filterDraftsWithVisibleProjectResources(records, filters);
      const drafts = visible.slice(0, cappedLimit);
      const last = visible.length > cappedLimit ? drafts.at(-1) : undefined;
      return {
        drafts,
        ...(last ? { nextCursor: { updatedAt: last.updatedAt, agentId: last.agentId } } : {})
      };
    }

    const queryLimit = Math.min(cappedLimit + 25, 100);
    const page = await dedicatedPersistence().listAgentDraftsPage(options.namespace, {
      ...platformTenantScope(filters),
      ...(projectId ? { projectId } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      limit: queryLimit,
      ...(cursor ? { cursor } : {})
    });
    const visible = await filterDraftsWithVisibleProjectResources(
      page.drafts.map(normalizeDraft),
      filters
    );
    const drafts = visible.slice(0, cappedLimit);
    const lastVisible = visible.length > cappedLimit ? drafts.at(-1) : undefined;
    return {
      drafts,
      ...(lastVisible
        ? { nextCursor: { updatedAt: lastVisible.updatedAt, agentId: lastVisible.agentId } }
        : page.nextCursor
          ? { nextCursor: page.nextCursor }
          : {})
    };
  }

  async function listPublishedFunctionDrafts(
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord[]> {
    const cappedLimit = boundedPublishedFunctionLimit(limit);
    const projectId = stringValue(filters.projectId, "");
    const resourceId = stringValue(filters.resourceId, "");
    const resourceType = stringValue(filters.resourceType, "");
    if (!options.persistence) {
      const records = fallbackDrafts(filters)
        .map(normalizeDraft)
        .filter((draft) => draft.status === "published" && Boolean(draft.publishedFunction))
        .filter((draft) => !projectId || draft.projectId === projectId)
        .filter((draft) => !resourceId || draft.resourceId === resourceId)
        .filter((draft) => !resourceType || draft.resourceType === resourceType)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId));
      const visible = await filterDraftsWithVisibleProjectResources(records, filters);
      return visible.slice(0, cappedLimit);
    }

    const drafts: PlatformAgentDraftRecord[] = [];
    const seenCursors = new Set<string>();
    let cursor: PlatformAgentDraftPageCursor | undefined;
    while (drafts.length < cappedLimit) {
      const page = await dedicatedPersistence().listAgentDraftsPage(options.namespace, {
        ...platformTenantScope(filters),
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        status: "published",
        limit: PUBLISHED_FUNCTION_DRAFT_PAGE_LIMIT,
        ...(cursor ? { cursor } : {})
      });
      const visible = await filterDraftsWithVisibleProjectResources(
        page.drafts
          .map(normalizeDraft)
          .filter((draft) => draft.status === "published" && Boolean(draft.publishedFunction)),
        filters
      );
      drafts.push(...visible);
      const nextCursor = page.nextCursor;
      if (!nextCursor) break;
      const cursorKey = publishedFunctionDraftCursorKey(nextCursor);
      if (seenCursors.has(cursorKey)) {
        throw new PlatformAgentError("published function pagination cursor did not advance", 503);
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
    return drafts.slice(0, cappedLimit);
  }

  async function loadPublishedFunctionDraft(
    functionId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    const normalizedFunctionId = stringValue(functionId, "");
    if (!normalizedFunctionId) return null;
    const projectId = stringValue(filters.projectId, "");
    const resourceId = stringValue(filters.resourceId, "");
    const resourceType = stringValue(filters.resourceType, "");
    const draft = options.persistence
      ? await dedicatedPersistence().getAgentDraftByPublishedFunctionId(options.namespace, normalizedFunctionId, {
          ...platformTenantScope(filters),
          ...(projectId ? { projectId } : {}),
          ...(resourceId ? { resourceId } : {}),
          ...(resourceType ? { resourceType } : {})
        })
      : fallbackDrafts(filters)
          .map(normalizeDraft)
          .find((record) =>
            record.status === "published" &&
            record.publishedFunction?.functionId === normalizedFunctionId &&
            projectContextMatches(record, filters)
          ) ?? null;
    const normalized = draft ? normalizeDraft(draft) : null;
    return normalized &&
      normalized.status === "published" &&
      normalized.publishedFunction?.functionId === normalizedFunctionId &&
      projectContextMatches(normalized, filters) &&
      await draftHasVisibleProjectResource(normalized, filters)
      ? normalized
      : null;
  }

  function serviceErrorStatus(error: unknown): number | null {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : null;
    return typeof status === "number" ? status : null;
  }

  return {
    save,
    load,
    loadPersistedInScope,
    hasProjectResourceFilters,
    loadInScope,
    listDraftRecords,
    listDraftRecordsPage,
    listPublishedFunctionDrafts,
    loadPublishedFunctionDraft
  };
}
