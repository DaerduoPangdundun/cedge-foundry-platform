import type {
  PlatformProjectActivityItem,
  PlatformProjectActivityResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceStatus,
  PlatformProjectStatus
} from "#shared/projects";
import { encodePersistenceEventCursor } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { PROJECTS_AREA, projectNamespace } from "../model/platform_projects_helpers.js";

export interface PlatformProjectActivityOptions extends PlatformTenantScope {
  namespace?: string;
  limit?: number;
  cursor?: string;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function activityItem(
  event: Awaited<ReturnType<NonNullable<PlatformPersistenceService["listEvents"]>>>[number]
): PlatformProjectActivityItem {
  const payload = event.payload;
  const actor = textValue(payload.updatedBy)
    ?? textValue(payload.deletedBy)
    ?? textValue(payload.createdBy)
    ?? textValue(payload.actor);
  const resourceId = textValue(payload.resourceId);
  const resourceType = textValue(payload.resourceType);
  const resourceKind = textValue(payload.kind);
  const status = textValue(payload.status);
  return {
    eventId: event.eventId,
    eventType: event.eventType,
    createdAt: event.createdAt,
    ...(actor ? { actor } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceKind ? { resourceKind: resourceKind as PlatformProjectResourceKind } : {}),
    ...(status ? { status: status as PlatformProjectStatus | PlatformProjectResourceStatus } : {})
  };
}

export async function listPlatformProjectActivity(
  persistence: PlatformPersistenceService | undefined,
  projectId: string,
  options: PlatformProjectActivityOptions
): Promise<PlatformProjectActivityResponse> {
  if (!persistence?.listEvents) {
    const error = new Error("project activity persistence is unavailable") as Error & { status: number };
    error.status = 503;
    throw error;
  }
  const tenant = platformTenantScope(options);
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const events = await persistence.listEvents({
    namespace: projectNamespace({ namespace: options.namespace }),
    area: PROJECTS_AREA,
    ...tenant,
    payloadTextFilters: [{ path: ["projectId"], equals: projectId }],
    limit: limit + 1,
    ...(options.cursor ? { cursor: options.cursor } : {})
  });
  const hasMore = events.length > limit;
  const visibleEvents = events.slice(0, limit);
  const lastEvent = visibleEvents.at(-1);
  return {
    ok: true,
    kind: "platform_project_activity",
    generatedAt: new Date().toISOString(),
    projectId,
    items: visibleEvents.map(activityItem),
    page: {
      limit,
      nextCursor: hasMore && lastEvent ? encodePersistenceEventCursor(lastEvent) : null
    }
  };
}
