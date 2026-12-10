import type {
  PlatformApplicationDetail,
  PlatformApplicationOperationalRole,
  PlatformOperationalApplicationActivityCoverage,
  PlatformOperationalApplicationActivityItem,
  PlatformOperationalApplicationActivityResponse,
  PlatformOperationalApplicationDecisionAction,
  PlatformOperationalApplicationSituationItem,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import { Buffer } from "node:buffer";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceStoredEvent } from "../../../core/persistence/platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformWriteProposalService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { buildOperationalApplicationDecisions } from "./platform_operational_application_decisions.js";
import { buildOperationalApplicationSituation } from "./platform_operational_application_situation.js";

const ROLE_PRIORITY: Record<PlatformApplicationOperationalRole, number> = {
  risk: 6,
  event: 5,
  decision: 4,
  evidence: 3,
  focus: 2,
  context: 1
};

export interface PlatformOperationalApplicationActivityOptions {
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  proposals?: PlatformWriteProposalService;
  persistence?: PlatformPersistenceService;
  persistenceNamespace?: string;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  projectAccess?: PlatformProjectAccessOptions;
  limitPerSource?: number;
  proposalLimit?: number;
  activityLimit?: number;
  activityFrom?: string;
  activityTo?: string;
  activityCursor?: string;
}

interface ActivityCursor {
  version: 1;
  at: string;
  activityId: string;
}

interface ActivityWindow {
  from?: string;
  to?: string;
  cursor?: ActivityCursor;
}

class ActivityQueryError extends Error {
  readonly status = 400;
}

function nowIso(): string {
  return new Date().toISOString();
}

function boundedLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : 100, 200));
}

function normalizedIso(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new ActivityQueryError(`${name} must be an ISO-8601 timestamp`);
  return timestamp.toISOString();
}

function decodeActivityCursor(value: string | undefined): ActivityCursor | undefined {
  if (!value) return undefined;
  if (value.length > 2048) throw new ActivityQueryError("cursor must be a valid operational activity cursor");
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<ActivityCursor>;
    const at = normalizedIso(decoded.at, "cursor timestamp");
    if (decoded.version !== 1 || !at || typeof decoded.activityId !== "string" || !decoded.activityId) {
      throw new Error("invalid cursor payload");
    }
    return { version: 1, at, activityId: decoded.activityId };
  } catch (error) {
    if (error instanceof ActivityQueryError) throw error;
    throw new ActivityQueryError("cursor must be a valid operational activity cursor");
  }
}

function activityWindow(options: PlatformOperationalApplicationActivityOptions): ActivityWindow {
  const from = normalizedIso(options.activityFrom, "from");
  const to = normalizedIso(options.activityTo, "to");
  if (from && to && from > to) throw new ActivityQueryError("from must be earlier than or equal to to");
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(options.activityCursor ? { cursor: decodeActivityCursor(options.activityCursor) } : {})
  };
}

function encodeActivityCursor(item: PlatformOperationalApplicationActivityItem): string {
  return Buffer.from(JSON.stringify({ version: 1, at: item.at, activityId: item.activityId }), "utf8").toString("base64url");
}

function itemInActivityWindow(item: PlatformOperationalApplicationActivityItem, window: ActivityWindow): boolean {
  if (window.from && item.at < window.from) return false;
  if (window.to && item.at > window.to) return false;
  if (!window.cursor) return true;
  return item.at < window.cursor.at
    || (item.at === window.cursor.at && item.activityId < window.cursor.activityId);
}

function earlierTimestamp(...values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => Boolean(value)).sort()[0];
}

function stringPayload(payload: Record<string, unknown>, key: string): string | undefined {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function applicationActivities(application: PlatformApplicationDetail): PlatformOperationalApplicationActivityItem[] {
  return (application.auditTrail ?? []).map((event) => ({
    activityId: `application:${event.eventId}`,
    kind: "application_audit",
    source: "platform.application-registry",
    eventType: event.eventType,
    at: event.at,
    title: application.title,
    ...(event.message ? { detail: event.message } : {}),
    ...(event.actor ? { actor: event.actor } : {}),
    ...(event.version !== undefined ? { applicationVersion: event.version } : {})
  }));
}

function objectActivities(
  sources: PlatformOperationalApplicationSituationSource[]
): PlatformOperationalApplicationActivityItem[] {
  const byObject = new Map<string, {
    source: PlatformOperationalApplicationSituationSource;
    item: PlatformOperationalApplicationSituationItem;
  }>();
  for (const source of sources) {
    for (const item of source.items) {
      if (!item.record.updatedAt) continue;
      const key = `${item.record.objectTypeId}:${item.record.objectId}`;
      const current = byObject.get(key);
      if (!current || ROLE_PRIORITY[source.operationalRole] > ROLE_PRIORITY[current.source.operationalRole]) {
        byObject.set(key, { source, item });
      }
    }
  }
  return [...byObject.values()].map(({ source, item }) => ({
    activityId: `object:${item.record.objectTypeId}:${item.record.objectId}:${item.record.updatedAt}`,
    kind: "object_snapshot",
    source: "core.objects",
    eventType: "operational_object.snapshot_observed",
    at: item.record.updatedAt!,
    title: item.title,
    detail: source.label,
    operationalRole: source.operationalRole,
    objectFocus: {
      objectTypeId: item.record.objectTypeId,
      objectId: item.record.objectId,
      objectSetId: item.objectSetId
    }
  }));
}

async function governanceActivities(
  filters: PlatformProjectContextFilters & { projectId: string },
  application: PlatformApplicationDetail,
  actions: PlatformOperationalApplicationDecisionAction[],
  proposalIds: Set<string>,
  options: PlatformOperationalApplicationActivityOptions,
  diagnostics: string[],
  window: ActivityWindow
): Promise<{ coverage: PlatformOperationalApplicationActivityCoverage; items: PlatformOperationalApplicationActivityItem[] }> {
  if (!options.persistence?.listEvents) {
    diagnostics.push("The immutable governed-write event ledger is unavailable.");
    return { coverage: "unavailable", items: [] };
  }
  try {
    const actionById = new Map(actions.map((action) => [action.actionTypeId, action]));
    const declaredActionIds = new Set([
      ...application.references.actionTypes,
      ...application.assetReferences.filter((reference) => reference.kind === "action_type").map((reference) => reference.id)
    ]);
    const queryLimit = Math.min(500, Math.max(100, boundedLimit(options.activityLimit) * 4));
    const events = await options.persistence.listEvents({
      namespace: persistenceNamespace(options.persistenceNamespace),
      area: "governed-write",
      ...(options.projectAccess?.organizationId ? { organizationId: options.projectAccess.organizationId } : {}),
      ...(options.projectAccess?.spaceId ? { spaceId: options.projectAccess.spaceId } : {}),
      ...(window.from ? { createdAtFrom: window.from } : {}),
      ...(earlierTimestamp(window.to, window.cursor?.at) ? { createdAtTo: earlierTimestamp(window.to, window.cursor?.at) } : {}),
      payloadTextFilters: [
        { path: ["projectId"], equals: filters.projectId },
        ...(filters.resourceId ? [{ path: ["resourceId"], equals: filters.resourceId }] : []),
        ...(filters.resourceType ? [{ path: ["resourceType"], equals: filters.resourceType }] : [])
      ],
      limit: queryLimit
    });
    const items = events
      .filter((event) => stringPayload(event.payload, "projectId") === filters.projectId)
      .filter((event) => {
        const proposalId = stringPayload(event.payload, "proposalId");
        const actionTypeId = stringPayload(event.payload, "actionTypeId");
        return Boolean((proposalId && proposalIds.has(proposalId)) || (actionTypeId && declaredActionIds.has(actionTypeId)));
      })
      .map((event) => governanceActivity(event, actionById))
      .filter((item) => itemInActivityWindow(item, window));
    if (events.length >= queryLimit) {
      diagnostics.push(`The governed-write event ledger reached its ${queryLimit}-event scan bound; older application events may require a narrower query.`);
    }
    return { coverage: events.length >= queryLimit ? "degraded" : "available", items };
  } catch (error) {
    diagnostics.push(`The immutable governed-write event ledger failed to load: ${error instanceof Error ? error.message : String(error)}`);
    return { coverage: "unavailable", items: [] };
  }
}

function governanceActivity(
  event: PlatformPersistenceStoredEvent,
  actionById: Map<string, PlatformOperationalApplicationDecisionAction>
): PlatformOperationalApplicationActivityItem {
  const proposalId = stringPayload(event.payload, "proposalId");
  const actionTypeId = stringPayload(event.payload, "actionTypeId");
  const actor = stringPayload(event.payload, "requestedBy");
  const status = stringPayload(event.payload, "outboxStatus") ?? stringPayload(event.payload, "status");
  return {
    activityId: `governance:${event.eventId}`,
    kind: "governance_audit",
    source: "governed-write",
    eventType: event.eventType,
    at: event.createdAt,
    title: actionTypeId ? actionById.get(actionTypeId)?.label ?? actionTypeId : proposalId ?? event.eventType,
    ...(event.recordId ? { detail: event.recordId } : {}),
    ...(actor ? { actor } : {}),
    ...(status ? { status } : {}),
    ...(proposalId ? { proposalId } : {}),
    ...(actionTypeId ? { actionTypeId } : {})
  };
}

export async function buildOperationalApplicationActivity(
  applications: PlatformApplicationRegistryService,
  applicationId: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationActivityOptions = {}
): Promise<PlatformOperationalApplicationActivityResponse> {
  const window = activityWindow(options);
  const [applicationResponse, situation, decisions] = await Promise.all([
    applications.get(applicationId, filters),
    buildOperationalApplicationSituation(applications, applicationId, filters, {
      ontology: options.ontology,
      foundryConfig: options.foundryConfig,
      persistence: options.persistence,
      objects: options.objects,
      objectSetAccess: options.objectSetAccess,
      limitPerSource: options.limitPerSource
    }),
    buildOperationalApplicationDecisions(applications, applicationId, filters, {
      actions: options.actions,
      foundryConfig: options.foundryConfig,
      persistence: options.persistence,
      proposals: options.proposals,
      objectSetAccess: options.objectSetAccess,
      projectAccess: options.projectAccess,
      proposalLimit: options.proposalLimit
    })
  ]);
  const application = applicationResponse.app;
  const diagnostics = [...new Set([
    ...applicationResponse.provenance.diagnostics,
    ...situation.diagnostics,
    ...decisions.diagnostics
  ])];
  if (application && !application.auditTrail) {
    diagnostics.push("The application producer does not expose an immutable application audit trail.");
  }
  const applicationItems = (application ? applicationActivities(application) : [])
    .filter((item) => itemInActivityWindow(item, window));
  const objectItems = objectActivities(situation.sources)
    .filter((item) => itemInActivityWindow(item, window));
  const proposalIds = new Set(decisions.proposals.map((proposal) => proposal.proposalId));
  const governance = application
    ? await governanceActivities(filters, application, decisions.actions, proposalIds, options, diagnostics, window)
    : { coverage: "unavailable" as const, items: [] };
  const historicalItems = [...applicationItems, ...governance.items]
    .sort((left, right) => right.at.localeCompare(left.at) || right.activityId.localeCompare(left.activityId));
  const limit = boundedLimit(options.activityLimit);
  const candidateItems = [...historicalItems, ...objectItems]
    .sort((left, right) => right.at.localeCompare(left.at) || right.activityId.localeCompare(left.activityId));
  const hasMore = candidateItems.length > limit;
  const items = candidateItems.slice(0, limit);
  const loadedHistoricalItems = items.filter((item) => item.kind !== "object_snapshot");
  const nextCursor = hasMore && items.length ? encodeActivityCursor(items.at(-1)!) : undefined;
  const applicationAuditCoverage = applicationAuditCoverageFor(application);
  const replayCoverageIncomplete = governance.coverage !== "available"
    || applicationAuditCoverage !== "available"
    || hasMore;
  const objectCoverage = situation.state === "ready"
    ? "available" as const
    : situation.state === "blocked" ? "unavailable" as const : "degraded" as const;
  const state = !application || application.status !== "published"
    ? "blocked" as const
    : governance.coverage !== "available" || applicationAuditCoverage !== "available" || objectCoverage !== "available" || decisions.state !== "ready"
      ? "degraded" as const
      : "ready" as const;
  return {
    ok: true,
    kind: "platform_operational_application_activity",
    generatedAt: nowIso(),
    applicationId,
    applicationVersion: application?.version ?? null,
    scope: {
      projectId: filters.projectId,
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
    },
    state,
    summary: {
      total: items.length,
      historicalAuditEvents: loadedHistoricalItems.length,
      applicationAuditEvents: items.filter((item) => item.kind === "application_audit").length,
      governanceAuditEvents: items.filter((item) => item.kind === "governance_audit").length,
      objectSnapshots: items.filter((item) => item.kind === "object_snapshot").length
    },
    coverage: {
      applicationAudit: applicationAuditCoverage,
      governanceAudit: governance.coverage,
      objectSnapshots: objectCoverage
    },
    replay: {
      mode: "audit_only",
      state: replayCoverageIncomplete
        ? "partial"
        : loadedHistoricalItems.length ? "available" : "empty",
      loadedEvents: loadedHistoricalItems.length,
      availableEvents: historicalItems.length,
      ...(historicalItems.length ? {
        firstAt: historicalItems.at(-1)!.at,
        lastAt: historicalItems[0]!.at
      } : {}),
      objectHistory: "unavailable",
      excludedCurrentSnapshots: objectItems.length
    },
    query: {
      ...(window.from ? { from: window.from } : {}),
      ...(window.to ? { to: window.to } : {}),
      ...(options.activityCursor ? { cursor: options.activityCursor } : {})
    },
    page: {
      limit,
      nextCursor: nextCursor ?? null
    },
    items,
    diagnostics
  };
}

function applicationAuditCoverageFor(application: PlatformApplicationDetail | null) {
  return !application ? "unavailable" as const : application.auditTrail ? "available" as const : "degraded" as const;
}
