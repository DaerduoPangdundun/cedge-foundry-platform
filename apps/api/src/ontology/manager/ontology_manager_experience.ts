import type {
  OntologyCatalogHealthIssue,
  OntologyCleanupAction,
  OntologyCleanupCandidate,
  OntologyCleanupFlagId,
  OntologyCleanupPriority,
  OntologyCleanupResponse,
  OntologyCleanupSettings,
  OntologyCleanupUsageCoverage,
  OntologyDiscoverPreferences,
  OntologyDiscoverSectionId,
  OntologyObjectUsageResponse,
  OntologyRegistryResponse,
  OntologyUsageOperation
} from "#shared/ontology";
import { encodePersistenceEventCursor } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceStoredEvent } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

const AREA = "ontology-manager";
const CLEANUP_PREFERENCES = "cleanup-preferences";
const DISCOVER_PREFERENCES = "discover-preferences";
const USAGE_EVENT = "ontology.object.used";
const CLEANUP_ACTION_EVENT = "ontology.cleanup.action";
const DAY_MS = 86_400_000;
const USAGE_EVENT_PAGE_SIZE = 500;
const MAX_USAGE_EVENTS = 10_000;
export const ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES = 100;

export const DEFAULT_ONTOLOGY_CLEANUP_SETTINGS: OntologyCleanupSettings = {
  mode: "optimized",
  flags: [
    { id: "unused", enabled: true, priority: "high", days: 30 },
    { id: "past_deprecation", enabled: true, priority: "high" },
    { id: "trashed_datasource", enabled: true, priority: "high" },
    { id: "deindexed", enabled: true, priority: "high" },
    { id: "stale_datasource", enabled: true, priority: "medium", days: 90 },
    { id: "missing_description", enabled: false, priority: "low" },
    { id: "name_regex", enabled: false, priority: "low", pattern: "\\[test|deprecated\\]" }
  ]
};

interface CleanupPreferencesRecord {
  projectId: string;
  userId: string;
  settings: OntologyCleanupSettings;
  snoozes: Record<string, string>;
  updatedAt: string;
}

const DEFAULT_DISCOVER_SECTIONS: OntologyDiscoverSectionId[] = [
  "favorites",
  "recent",
  "groups",
  "actions",
  "functions",
  "links"
];

interface UsageEventPayload {
  projectId: string;
  objectTypeId: string;
  operation: OntologyUsageOperation;
  userId: string;
  applicationId?: string;
}

interface CleanupActionEventPayload {
  projectId: string;
  objectTypeId: string;
  action: OntologyCleanupAction;
  userId: string;
  until?: string;
}

export async function ontologyCleanupResponse(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  registry: OntologyRegistryResponse;
  healthIssues: OntologyCatalogHealthIssue[];
  now?: Date;
}): Promise<OntologyCleanupResponse> {
  const now = input.now ?? new Date();
  const preferences = await readCleanupPreferences(input);
  const usageSnapshot = await ontologyUsageByObjectType({
    ...input,
    windowDays: 30,
    now
  });
  const lastActions = await readCleanupActions(input);
  return {
    ok: true,
    kind: "ontology_cleanup",
    generatedAt: now.toISOString(),
    projectId: input.projectId,
    settings: preferences.settings,
    usageCoverage: usageSnapshot.coverage,
    candidates: evaluateCleanupCandidates({
      registry: input.registry,
      healthIssues: input.healthIssues,
      settings: preferences.settings,
      snoozes: preferences.snoozes,
      usage: usageSnapshot.usage,
      usageCoverage: usageSnapshot.coverage,
      lastActions,
      now
    })
  };
}

export async function readOntologyDiscoverPreferences(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
}): Promise<OntologyDiscoverPreferences> {
  const payload = await readManagerState<OntologyDiscoverPreferences>(
    input,
    DISCOVER_PREFERENCES
  );
  return normalizeDiscoverPreferences(payload ?? undefined, input.projectId);
}

export async function saveOntologyDiscoverPreferences(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  favoriteObjectTypeIds: string[];
  favoriteGroupIds: string[];
  sections: OntologyDiscoverSectionId[];
  recentObjectTypeIds?: string[];
  now?: Date;
}): Promise<OntologyDiscoverPreferences> {
  const existing = await readOntologyDiscoverPreferences(input);
  const updatedAt = (input.now ?? new Date()).toISOString();
  const payload = normalizeDiscoverPreferences({
    ...existing,
    favoriteObjectTypeIds: input.favoriteObjectTypeIds,
    favoriteGroupIds: input.favoriteGroupIds,
    recentObjectTypeIds: input.recentObjectTypeIds ?? existing.recentObjectTypeIds,
    sections: input.sections,
    updatedAt
  }, input.projectId);
  await writeManagerState(input, DISCOVER_PREFERENCES, payload, updatedAt);
  return payload;
}

export async function rememberOntologyDiscoverObject(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  objectTypeId: string;
  now?: Date;
}): Promise<OntologyDiscoverPreferences> {
  const existing = await readOntologyDiscoverPreferences(input);
  return saveOntologyDiscoverPreferences({
    ...input,
    favoriteObjectTypeIds: existing.favoriteObjectTypeIds,
    favoriteGroupIds: existing.favoriteGroupIds,
    sections: existing.sections,
    recentObjectTypeIds: [input.objectTypeId, ...existing.recentObjectTypeIds],
    now: input.now,
  });
}

export async function saveOntologyCleanupSettings(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  settings: OntologyCleanupSettings;
  now?: Date;
}): Promise<CleanupPreferencesRecord> {
  const existing = await readCleanupPreferences(input);
  const now = (input.now ?? new Date()).toISOString();
  const payload: CleanupPreferencesRecord = {
    ...existing,
    settings: normalizeCleanupSettings(input.settings),
    updatedAt: now
  };
  await writeManagerState(input, CLEANUP_PREFERENCES, payload, now);
  return payload;
}

export async function snoozeOntologyCleanupCandidates(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  objectTypeIds: string[];
  until: string;
  now?: Date;
}): Promise<CleanupPreferencesRecord> {
  const until = new Date(input.until);
  const nowDate = input.now ?? new Date();
  if (!Number.isFinite(until.getTime()) || until.getTime() <= nowDate.getTime()) {
    throw new Error("cleanup snooze must end in the future");
  }
  const objectTypeIds = cleanupObjectTypeIds(input.objectTypeIds);
  const existing = await readCleanupPreferences(input);
  const updatedAt = nowDate.toISOString();
  const payload: CleanupPreferencesRecord = {
    ...existing,
    snoozes: {
      ...existing.snoozes,
      ...Object.fromEntries(objectTypeIds.map((objectTypeId) => [objectTypeId, until.toISOString()]))
    },
    updatedAt
  };
  await writeManagerState(input, CLEANUP_PREFERENCES, payload, updatedAt);
  await input.persistence.writeBatch(objectTypeIds.map((objectTypeId) => cleanupActionOperation({
    ...input,
    objectTypeId,
    action: "snoozed",
    until: until.toISOString(),
    at: updatedAt
  })));
  return payload;
}

export async function appendOntologyCleanupAction(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  objectTypeIds: string[];
  action: Exclude<OntologyCleanupAction, "snoozed">;
  now?: Date;
}): Promise<void> {
  const at = (input.now ?? new Date()).toISOString();
  const objectTypeIds = cleanupObjectTypeIds(input.objectTypeIds);
  await input.persistence.writeBatch(objectTypeIds.map((objectTypeId) => cleanupActionOperation({
    ...input,
    objectTypeId,
    at
  })));
}

export async function recordOntologyUsage(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  objectTypeId: string;
  operation: OntologyUsageOperation;
  userId: string;
  applicationId?: string;
}): Promise<void> {
  const payload: UsageEventPayload = {
    projectId: requiredId(input.projectId, "projectId"),
    objectTypeId: requiredId(input.objectTypeId, "objectTypeId"),
    operation: input.operation,
    userId: requiredId(input.userId, "userId"),
    ...(input.applicationId?.trim() ? { applicationId: input.applicationId.trim() } : {})
  };
  await input.persistence.appendEvent({
    ...persistenceScope(input),
    eventType: USAGE_EVENT,
    recordId: payload.objectTypeId,
    payload: { ...payload }
  });
}

export async function ontologyObjectUsage(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  objectTypeId: string;
  now?: Date;
}): Promise<OntologyObjectUsageResponse> {
  const now = input.now ?? new Date();
  const usageSnapshot = await ontologyUsageByObjectType({ ...input, windowDays: 30, now });
  const aggregate = usageSnapshot.usage.get(input.objectTypeId) ?? emptyUsageAggregate();
  return {
    ok: true,
    kind: "ontology_object_usage",
    projectId: input.projectId,
    objectTypeId: input.objectTypeId,
    windowDays: 30,
    windowStart: new Date(now.getTime() - 30 * DAY_MS).toISOString(),
    windowEnd: now.toISOString(),
    reads: aggregate.reads,
    writes: aggregate.writes,
    interactions: aggregate.interactions,
    activeUsers: aggregate.users.size,
    ...(aggregate.lastUsedAt ? { lastUsedAt: aggregate.lastUsedAt } : {}),
    coverage: usageSnapshot.coverage,
    daily: dailyBreakdown(aggregate.byDay),
    users: breakdown(aggregate.byUser),
    applications: breakdown(aggregate.byApplication)
  };
}

type UsageCounter = {
  reads: number;
  writes: number;
  interactions: number;
  lastUsedAt?: string;
};
type UsageAggregate = UsageCounter & {
  users: Set<string>;
  byDay: Map<string, UsageDailyCounter>;
  byUser: Map<string, UsageCounter>;
  byApplication: Map<string, UsageCounter>;
};
type UsageDailyCounter = UsageCounter & { users: Set<string> };
type OntologyUsageSnapshot = {
  usage: Map<string, UsageAggregate>;
  coverage: OntologyCleanupUsageCoverage;
};

async function ontologyUsageByObjectType(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  windowDays: number;
  now: Date;
}): Promise<OntologyUsageSnapshot> {
  const windowStart = new Date(input.now.getTime() - input.windowDays * DAY_MS).toISOString();
  const windowEnd = input.now.toISOString();
  if (!input.persistence.listEvents) {
    return {
      usage: new Map(),
      coverage: {
        windowDays: 30,
        windowStart,
        windowEnd,
        complete: false,
        truncated: false,
        eventCount: 0
      }
    };
  }
  const events: PlatformPersistenceStoredEvent[] = [];
  let cursor: string | undefined;
  let truncated = false;
  while (events.length < MAX_USAGE_EVENTS) {
    const limit = Math.min(USAGE_EVENT_PAGE_SIZE, MAX_USAGE_EVENTS - events.length);
    const page = await input.persistence.listEvents({
      ...persistenceScope(input),
      eventTypes: [USAGE_EVENT],
      createdAtTo: windowEnd,
      payloadTextFilters: [{ path: ["projectId"], equals: input.projectId }],
      cursor,
      limit
    });
    events.push(...page);
    if (page.length < limit) break;
    const nextCursor = encodePersistenceEventCursor(page[page.length - 1]!);
    if (nextCursor === cursor) {
      truncated = true;
      break;
    }
    cursor = nextCursor;
    if (events.length >= MAX_USAGE_EVENTS) truncated = true;
  }
  const result = new Map<string, UsageAggregate>();
  let startedAt: string | undefined;
  let eventCount = 0;
  for (const event of events) {
    const payload = event.payload as unknown as UsageEventPayload;
    if (payload.projectId !== input.projectId || !isUsageOperation(payload.operation) || !payload.objectTypeId) continue;
    eventCount += 1;
    if (!startedAt || event.createdAt < startedAt) startedAt = event.createdAt;
    const aggregate = result.get(payload.objectTypeId) ?? emptyUsageAggregate();
    observeLastUsed(aggregate, event.createdAt);
    if (event.createdAt >= windowStart) {
      increment(aggregate, payload.operation, event.createdAt);
      incrementDaily(aggregate.byDay, payload.operation, event.createdAt, payload.userId);
      if (payload.userId) {
        aggregate.users.add(payload.userId);
        incrementMap(aggregate.byUser, payload.userId, payload.operation, event.createdAt);
      }
      if (payload.applicationId) {
        incrementMap(aggregate.byApplication, payload.applicationId, payload.operation, event.createdAt);
      }
    }
    result.set(payload.objectTypeId, aggregate);
  }
  return {
    usage: result,
    coverage: {
      windowDays: 30,
      windowStart,
      windowEnd,
      ...(startedAt ? { startedAt } : {}),
      complete: !truncated && Boolean(startedAt && startedAt <= windowStart),
      truncated,
      eventCount
    }
  };
}

async function readCleanupPreferences(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
}): Promise<CleanupPreferencesRecord> {
  const payload = await readManagerState<CleanupPreferencesRecord>(input, CLEANUP_PREFERENCES);
  const now = new Date().toISOString();
  return {
    projectId: input.projectId,
    userId: input.userId,
    settings: normalizeCleanupSettings(payload?.settings ?? DEFAULT_ONTOLOGY_CLEANUP_SETTINGS),
    snoozes: validSnoozes(payload?.snoozes),
    updatedAt: payload?.updatedAt ?? now
  };
}

async function readCleanupActions(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
}): Promise<Map<string, OntologyCleanupAction>> {
  if (!input.persistence.listEvents) return new Map();
  const events = await input.persistence.listEvents({
    ...persistenceScope(input),
    eventTypes: [CLEANUP_ACTION_EVENT],
    payloadTextFilters: [{ path: ["projectId"], equals: input.projectId }],
    limit: 10_000
  });
  const actions = new Map<string, { action: OntologyCleanupAction; at: string }>();
  for (const event of events) {
    const payload = event.payload as unknown as CleanupActionEventPayload;
    if (payload.projectId !== input.projectId || !payload.objectTypeId || !isCleanupAction(payload.action)) continue;
    const existing = actions.get(payload.objectTypeId);
    if (!existing || existing.at < event.createdAt) actions.set(payload.objectTypeId, { action: payload.action, at: event.createdAt });
  }
  return new Map(Array.from(actions, ([id, value]) => [id, value.action]));
}

function evaluateCleanupCandidates(input: {
  registry: OntologyRegistryResponse;
  healthIssues: OntologyCatalogHealthIssue[];
  settings: OntologyCleanupSettings;
  snoozes: Record<string, string>;
  usage: Map<string, UsageAggregate>;
  usageCoverage: OntologyCleanupUsageCoverage;
  lastActions: Map<string, OntologyCleanupAction>;
  now: Date;
}): OntologyCleanupCandidate[] {
  const sourceById = new Map(input.registry.dataSources.map((source) => [source.id, source]));
  const issuesByResource = new Map<string, OntologyCatalogHealthIssue[]>();
  for (const issue of input.healthIssues) {
    const list = issuesByResource.get(issue.resourceId) ?? [];
    list.push(issue);
    issuesByResource.set(issue.resourceId, list);
  }
  const sourceMappingIssuesByObjectType = new Map<string, OntologyCatalogHealthIssue[]>();
  for (const mapping of input.registry.sourceMappings) {
    const mappingIssues = issuesByResource.get(mapping.id) ?? [];
    if (!mappingIssues.length) continue;
    const affectedObjectTypeIds = new Set([
      ...(mapping.targetObjectTypeId ? [mapping.targetObjectTypeId] : []),
      ...input.registry.objectTypes
        .filter((objectType) => objectType.dataSources.includes(mapping.dataSourceId))
        .map((objectType) => objectType.id)
    ]);
    for (const objectTypeId of affectedObjectTypeIds) {
      sourceMappingIssuesByObjectType.set(objectTypeId, [
        ...(sourceMappingIssuesByObjectType.get(objectTypeId) ?? []),
        ...mappingIssues
      ]);
    }
  }
  const enabled = new Map(input.settings.flags.filter((flag) => flag.enabled).map((flag) => [flag.id, flag]));
  const rank: Record<OntologyCleanupPriority, number> = { high: 3, medium: 2, low: 1 };
  return input.registry.objectTypes.flatMap((objectType) => {
    const snoozedUntil = input.snoozes[objectType.id];
    if (snoozedUntil && new Date(snoozedUntil).getTime() > input.now.getTime()) return [];
    const usage = input.usage.get(objectType.id) ?? emptyUsageAggregate();
    const flags: OntologyCleanupCandidate["flags"] = [];
    const add = (id: OntologyCleanupFlagId, matches: boolean) => {
      const setting = enabled.get(id);
      if (setting && matches) flags.push({ id, priority: setting.priority });
    };
    const sources = objectType.dataSources.map((id) => sourceById.get(id)).filter(Boolean);
    const objectIssues = issuesByResource.get(objectType.id) ?? [];
    const sourceIssues = [
      ...objectType.dataSources.flatMap((id) => issuesByResource.get(id) ?? []),
      ...(sourceMappingIssuesByObjectType.get(objectType.id) ?? [])
    ];
    const unusedDays = enabled.get("unused")?.days ?? 30;
    const unusedCutoff = input.now.getTime() - unusedDays * DAY_MS;
    add(
      "unused",
      input.usageCoverage.complete
        && (!usage.lastUsedAt || new Date(usage.lastUsedAt).getTime() < unusedCutoff)
    );
    const deprecationDeadline = objectType.deprecation?.deadline;
    add(
      "past_deprecation",
      objectType.developmentStatus === "deprecated"
        && Boolean(deprecationDeadline)
        && Number.isFinite(new Date(deprecationDeadline ?? "").getTime())
        && new Date(deprecationDeadline ?? "").getTime() <= input.now.getTime()
    );
    add("trashed_datasource", sources.some((source) =>
      source?.status === "blocked"
      && [localized(source.description), ...(source.evidence ?? [])].some((value) => /\b(trashed|deleted|removed)\b/iu.test(value))
    ));
    const staleDays = enabled.get("stale_datasource")?.days ?? 90;
    const staleCutoff = input.now.getTime() - staleDays * DAY_MS;
    add("stale_datasource",
      [...objectIssues, ...sourceIssues].some((issue) => issue.code === "source_stale")
      || sources.some((source) => {
        const observedAt = source?.kernel?.activeView?.generatedAt ?? source?.kernel?.activeView?.transactionCommittedAt;
        return Boolean(observedAt) && new Date(observedAt ?? "").getTime() < staleCutoff;
      })
    );
    add("missing_description", localized(objectType.description).length === 0);
    const pattern = enabled.get("name_regex")?.pattern;
    add("name_regex", Boolean(pattern) && safeRegex(pattern ?? "", localized(objectType.label) || objectType.id));
    add("deindexed", objectIssues.some((issue) => issue.code === "indexing_failed"));
    if (!flags.length) return [];
    flags.sort((left, right) => rank[right.priority] - rank[left.priority]);
    return [{
      objectTypeId: objectType.id,
      flags,
      priority: flags[0]?.priority ?? "low",
      usage: {
        windowDays: 30 as const,
        reads: usage.reads,
        writes: usage.writes,
        interactions: usage.interactions,
        activeUsers: usage.users.size,
        ...(usage.lastUsedAt ? { lastUsedAt: usage.lastUsedAt } : {})
      },
      ...(snoozedUntil ? { snoozedUntil } : {}),
      ...(input.lastActions.get(objectType.id) ? { lastAction: input.lastActions.get(objectType.id) } : {})
    }];
  }).sort((left, right) => rank[right.priority] - rank[left.priority] || left.objectTypeId.localeCompare(right.objectTypeId));
}

function normalizeCleanupSettings(value: OntologyCleanupSettings): OntologyCleanupSettings {
  if (!value || (value.mode !== "optimized" && value.mode !== "custom") || !Array.isArray(value.flags)) {
    throw new Error("invalid ontology cleanup settings");
  }
  const defaults = new Map(DEFAULT_ONTOLOGY_CLEANUP_SETTINGS.flags.map((flag) => [flag.id, flag]));
  const provided = new Map(value.flags.filter((flag) => defaults.has(flag.id)).map((flag) => [flag.id, flag]));
  return {
    mode: value.mode,
    flags: Array.from(defaults, ([id, fallback]) => {
      const flag = provided.get(id) ?? fallback;
      const rawDays = typeof flag.days === "number" && Number.isFinite(flag.days)
        ? flag.days
        : fallback.days;
      const days = rawDays === undefined
        ? undefined
        : Math.max(1, Math.min(3650, Math.floor(rawDays)));
      const rawPattern = typeof flag.pattern === "string" ? flag.pattern.slice(0, 200) : fallback.pattern;
      const pattern = rawPattern && validRegexPattern(rawPattern) ? rawPattern : fallback.pattern;
      return {
        id,
        enabled: Boolean(flag.enabled),
        priority: isPriority(flag.priority) ? flag.priority : fallback.priority,
        ...(days !== undefined ? { days } : {}),
        ...(pattern !== undefined ? { pattern } : {})
      };
    })
  };
}

function normalizeDiscoverPreferences(
  value: Partial<OntologyDiscoverPreferences> | undefined,
  projectId: string
): OntologyDiscoverPreferences {
  const allowed = new Set<OntologyDiscoverSectionId>(DEFAULT_DISCOVER_SECTIONS);
  const sections = Array.isArray(value?.sections)
    ? value.sections.filter((section): section is OntologyDiscoverSectionId => allowed.has(section))
    : DEFAULT_DISCOVER_SECTIONS;
  return {
    projectId,
    favoriteObjectTypeIds: uniqueIds(value?.favoriteObjectTypeIds ?? []).slice(0, 200),
    favoriteGroupIds: uniqueIds(value?.favoriteGroupIds ?? []).slice(0, 100),
    recentObjectTypeIds: uniqueIds(value?.recentObjectTypeIds ?? []).slice(0, 20),
    sections: sections.length ? Array.from(new Set(sections)) : DEFAULT_DISCOVER_SECTIONS,
    updatedAt: value?.updatedAt && Number.isFinite(new Date(value.updatedAt).getTime())
      ? value.updatedAt
      : new Date().toISOString()
  };
}

function cleanupActionOperation(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
  objectTypeId: string;
  action: OntologyCleanupAction;
  until?: string;
  at: string;
}): PlatformPersistenceWriteOperation {
  const payload: CleanupActionEventPayload = {
    projectId: input.projectId,
    objectTypeId: input.objectTypeId,
    action: input.action,
    userId: input.userId,
    ...(input.until ? { until: input.until } : {})
  };
  return {
    kind: "event.append",
    event: {
      ...persistenceScope(input),
      eventType: CLEANUP_ACTION_EVENT,
      recordId: input.objectTypeId,
      payload: { ...payload }
    }
  };
}

function persistenceScope(input: { namespace: string; tenant: PlatformTenantScope }) {
  return { namespace: input.namespace, area: AREA, ...input.tenant };
}

async function readManagerState<T>(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
}, recordType: string): Promise<T | null> {
  const recordId = preferencesId(input.projectId, input.userId);
  if (!input.persistence.ontologyManager) {
    throw new Error("Ontology Manager persistence is required");
  }
  return input.persistence.ontologyManager.getState<T>({
    namespace: input.namespace,
    ...input.tenant,
    recordType,
    recordId
  });
}

async function writeManagerState<T>(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
}, recordType: string, payload: T, updatedAt: string): Promise<void> {
  const recordId = preferencesId(input.projectId, input.userId);
  if (!input.persistence.ontologyManager) {
    throw new Error("Ontology Manager persistence is required");
  }
  await input.persistence.ontologyManager.upsertState({
    namespace: input.namespace,
    ...input.tenant,
    recordType,
    recordId,
    projectId: input.projectId,
    payload,
    updatedAt,
    updatedBy: input.userId
  });
}

function preferencesId(projectId: string, userId: string) {
  return `${requiredId(projectId, "projectId")}:${requiredId(userId, "userId")}`;
}

function requiredId(value: string, name: string) {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${name} is required`);
  return normalized;
}

function uniqueIds(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function cleanupObjectTypeIds(values: unknown): string[] {
  if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) {
    throw new Error("objectTypeIds must be an array of strings");
  }
  if (values.length > ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES) {
    throw new Error(
      `ontology cleanup supports at most ${ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES} object types per request`
    );
  }
  const objectTypeIds = uniqueIds(values);
  if (!objectTypeIds.length) throw new Error("at least one objectTypeId is required");
  return objectTypeIds;
}

function validSnoozes(value: Record<string, string> | undefined) {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value).filter(([id, until]) => id.trim() && Number.isFinite(new Date(until).getTime())));
}

function emptyUsageAggregate(): UsageAggregate {
  return {
    reads: 0,
    writes: 0,
    interactions: 0,
    users: new Set(),
    byDay: new Map(),
    byUser: new Map(),
    byApplication: new Map()
  };
}

function increment(target: UsageCounter, operation: OntologyUsageOperation, at: string) {
  if (operation === "read") target.reads += 1;
  else target.writes += 1;
  target.interactions += 1;
  observeLastUsed(target, at);
}

function incrementDaily(
  map: Map<string, UsageDailyCounter>,
  operation: OntologyUsageOperation,
  at: string,
  userId: string | undefined
) {
  const date = at.slice(0, 10);
  const counter = map.get(date) ?? { reads: 0, writes: 0, interactions: 0, users: new Set<string>() };
  increment(counter, operation, at);
  if (userId) counter.users.add(userId);
  map.set(date, counter);
}

function observeLastUsed(target: UsageCounter, at: string) {
  if (!target.lastUsedAt || target.lastUsedAt < at) target.lastUsedAt = at;
}

function incrementMap(map: Map<string, UsageCounter>, id: string, operation: OntologyUsageOperation, at: string) {
  const counter = map.get(id) ?? { reads: 0, writes: 0, interactions: 0 };
  increment(counter, operation, at);
  map.set(id, counter);
}

function breakdown(map: Map<string, UsageCounter>) {
  return Array.from(map, ([id, value]) => ({
    id,
    reads: value.reads,
    writes: value.writes,
    interactions: value.interactions,
    lastUsedAt: value.lastUsedAt ?? ""
  })).sort((left, right) => right.lastUsedAt.localeCompare(left.lastUsedAt) || left.id.localeCompare(right.id));
}

function dailyBreakdown(map: Map<string, UsageDailyCounter>) {
  return Array.from(map, ([date, value]) => ({
    date,
    reads: value.reads,
    writes: value.writes,
    interactions: value.interactions,
    activeUsers: value.users.size
  })).sort((left, right) => left.date.localeCompare(right.date));
}

function localized(value: string | { default?: string } | undefined) {
  return typeof value === "string" ? value.trim() : value?.default?.trim() ?? "";
}

function safeRegex(pattern: string, value: string) {
  try {
    return new RegExp(pattern, "iu").test(value);
  } catch {
    return false;
  }
}

function validRegexPattern(pattern: string) {
  try {
    new RegExp(pattern, "iu");
    return true;
  } catch {
    return false;
  }
}

function isPriority(value: string): value is OntologyCleanupPriority {
  return value === "high" || value === "medium" || value === "low";
}

function isUsageOperation(value: string): value is OntologyUsageOperation {
  return value === "read" || value === "write";
}

function isCleanupAction(value: string): value is OntologyCleanupAction {
  return value === "snoozed" || value === "deprecated" || value === "deleted";
}
