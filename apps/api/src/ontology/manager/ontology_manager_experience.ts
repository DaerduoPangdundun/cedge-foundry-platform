import type {
  OntologyCatalogHealthIssue,
  OntologyCleanupAction,
  OntologyCleanupCandidate,
  OntologyCleanupFlagId,
  OntologyCleanupObjectTypes,
  OntologyCleanupPriority,
  OntologyCleanupResponse,
  OntologyCleanupSettings,
  OntologyCleanupUsageCoverage,
  OntologyDiscoverPreferences,
  OntologyDiscoverSectionId,
  OntologyObjectUsageResponse,
  OntologyObjectTypeReference,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologyResourceBinding,
  OntologyUsageOperation
} from "#shared/ontology";
import { ontologyObjectTypeReference, ontologyResourceBinding, ontologyScopedResourceKey } from "#shared/ontology";
import type { PlatformObjectQueryScope } from "#shared/objects";
import { encodePersistenceEventCursor } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceStoredEvent } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { cleanupMappingTarget, cleanupObjectTypeIndex, cleanupUsageTargets, type CleanupObjectTypeIndex } from "./ontology_cleanup_identity.js";

const AREA = "ontology-manager";
const CLEANUP_PREFERENCES = "cleanup-preferences";
const DISCOVER_PREFERENCES = "discover-preferences";
const USAGE_EVENT = "ontology.object.used";
const CLEANUP_ACTION_EVENT = "ontology.cleanup.action";
const DAY_MS = 86_400_000;
const USAGE_DISPLAY_DAYS = 30;
const USAGE_EVENT_PAGE_SIZE = 500;
const QUERY_USAGE_WINDOW_MS = 30_000;
const QUERY_USAGE_MAX_KEYS = 4_096;
const queryUsageWindows = new WeakMap<PlatformPersistenceService, { window: number; keys: Set<string> }>();

type ManagerPreferencesScope = {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  userId: string;
};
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
  objectType?: OntologyObjectTypeReference;
  resourceBinding?: OntologyResourceBinding;
  operation: OntologyUsageOperation;
  userId: string;
  applicationId?: string;
}

interface CleanupActionEventPayload {
  projectId: string;
  branchId?: string;
  objectTypeId: string;
  objectType?: OntologyObjectTypeReference;
  action: OntologyCleanupAction;
  userId: string;
  until?: string;
}

export async function ontologyCleanupResponse(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId?: string;
  branchReference?: string;
  userId: string;
  registry: OntologyRegistryResponse;
  projectObjectTypes?: readonly OntologyObjectTypeDefinition[];
  healthIssues: OntologyCatalogHealthIssue[];
  now?: Date;
}): Promise<OntologyCleanupResponse> {
  const now = input.now ?? new Date();
  const preferences = await readCleanupPreferences(input);
  const definitions = cleanupObjectTypeIndex(input.projectObjectTypes ?? input.registry.objectTypes);
  const queueScope = cleanupQueueScope(input);
  const unused = preferences.settings.flags.find((flag) => flag.id === "unused" && flag.enabled);
  const [usageSnapshot, history, branchPreferences] = await Promise.all([
    ontologyUsageByObjectType({
      ...input,
      definitions,
      windowDays: Math.max(USAGE_DISPLAY_DAYS, unused?.days ?? USAGE_DISPLAY_DAYS),
      evaluationWindowOnly: true,
      now
    }),
    readCleanupHistory(queueScope, definitions),
    queueScope === input ? preferences : readCleanupPreferences(queueScope)
  ]);
  return {
    ok: true,
    kind: "ontology_cleanup",
    generatedAt: now.toISOString(),
    projectId: input.projectId,
    supportsScopedObjectTypes: true,
    ...(input.branchId ? { branchId: input.branchId } : {}),
    ...(input.branchReference ? { branchReference: input.branchReference } : {}),
    settings: preferences.settings,
    usageCoverage: usageSnapshot.coverage,
    objectTypes: input.registry.objectTypes,
    candidates: evaluateCleanupCandidates({
      registry: input.registry,
      definitions,
      healthIssues: input.healthIssues,
      settings: preferences.settings,
      legacySnoozes: branchPreferences.snoozes,
      history,
      usageSnapshot,
      now
    })
  };
}

export async function readOntologyDiscoverPreferences(input: ManagerPreferencesScope): Promise<OntologyDiscoverPreferences> {
  const payload = await readManagerState<OntologyDiscoverPreferences>(
    input,
    DISCOVER_PREFERENCES
  );
  return normalizeDiscoverPreferences(payload ?? undefined, input.projectId);
}

export async function saveOntologyDiscoverPreferences(input: ManagerPreferencesScope & {
  favoriteObjectTypeIds: string[];
  favoriteObjectTypes?: OntologyObjectTypeReference[];
  visibleObjectTypes?: readonly OntologyObjectTypeReference[];
  favoriteGroupIds: string[];
  sections: OntologyDiscoverSectionId[];
  recentObjectTypeIds?: string[];
  now?: Date;
}): Promise<OntologyDiscoverPreferences> {
  const visibleKeys = input.visibleObjectTypes && new Set(input.visibleObjectTypes.map(ontologyScopedResourceKey));
  const visibleIds = input.visibleObjectTypes && new Set(input.visibleObjectTypes.map(objectType => objectType.id));
  return updateDiscoverPreferences(input, (existing) => ({
    favoriteObjectTypeIds: [
      ...input.favoriteObjectTypeIds,
      ...existing.favoriteObjectTypeIds.filter(id => visibleIds && !visibleIds.has(id))
    ],
    favoriteObjectTypes: input.favoriteObjectTypes ? [
      ...input.favoriteObjectTypes,
      ...(existing.favoriteObjectTypes ?? []).filter(ref => visibleKeys && !visibleKeys.has(ontologyScopedResourceKey(ref)))
    ] : existing.favoriteObjectTypes?.filter(ref => input.favoriteObjectTypeIds.includes(ref.id)
      || (visibleKeys !== undefined && !visibleKeys.has(ontologyScopedResourceKey(ref)))),
    favoriteGroupIds: input.favoriteGroupIds,
    recentObjectTypeIds: input.recentObjectTypeIds ?? existing.recentObjectTypeIds,
    sections: input.sections
  }));
}

export async function setOntologyDiscoverFavorite(input: ManagerPreferencesScope & {
  objectType: OntologyObjectTypeReference;
  favorite: boolean;
}): Promise<OntologyDiscoverPreferences> {
  const selectedKey = ontologyScopedResourceKey(input.objectType);
  return updateDiscoverPreferences(input, (existing) => {
    const current = existing.favoriteObjectTypes ?? [];
    const alreadyFavorite = current.some(ref => ontologyScopedResourceKey(ref) === selectedKey);
    const favoriteObjectTypes = alreadyFavorite === input.favorite ? current : input.favorite
      ? [...current, input.objectType]
      : current.filter(ref => ontologyScopedResourceKey(ref) !== selectedKey);
    const favoriteObjectTypeIds = favoriteObjectTypes.some(ref => ref.id === input.objectType.id)
      ? uniqueIds([...existing.favoriteObjectTypeIds, input.objectType.id])
      : existing.favoriteObjectTypeIds.filter(id => id !== input.objectType.id);
    return { favoriteObjectTypes, favoriteObjectTypeIds };
  });
}

export async function rememberOntologyDiscoverObject(input: ManagerPreferencesScope & {
  objectTypeId: string;
  objectType?: OntologyObjectTypeReference;
  now?: Date;
}): Promise<OntologyDiscoverPreferences> {
  return updateDiscoverPreferences(input, (existing) => {
    const firstReference = existing.recentObjectTypes?.[0];
    if (existing.recentObjectTypeIds[0] === input.objectTypeId.trim()
      && (!input.objectType || (firstReference && ontologyScopedResourceKey(firstReference) === ontologyScopedResourceKey(input.objectType)))) {
      return null;
    }
    return {
      recentObjectTypeIds: [input.objectTypeId, ...existing.recentObjectTypeIds],
      recentObjectTypes: input.objectType ? [input.objectType, ...(existing.recentObjectTypes ?? [])] : existing.recentObjectTypes
    };
  });
}

function updateDiscoverPreferences(
  input: ManagerPreferencesScope & { now?: Date },
  update: (existing: OntologyDiscoverPreferences) => Partial<OntologyDiscoverPreferences> | null
): Promise<OntologyDiscoverPreferences> {
  return withManagerPreferencesLock(input, DISCOVER_PREFERENCES, async () => {
    const existing = await readOntologyDiscoverPreferences(input);
    const changes = update(existing);
    if (!changes) return existing;
    const updatedAt = (input.now ?? new Date()).toISOString();
    const payload = normalizeDiscoverPreferences({ ...existing, ...changes, updatedAt }, input.projectId);
    await writeManagerState(input, DISCOVER_PREFERENCES, payload, updatedAt);
    return payload;
  });
}

export async function saveOntologyCleanupSettings(input: ManagerPreferencesScope & {
  settings: OntologyCleanupSettings;
  now?: Date;
}): Promise<CleanupPreferencesRecord> {
  return withManagerPreferencesLock(input, CLEANUP_PREFERENCES, async () => {
    const existing = await readCleanupPreferences(input);
    const updatedAt = (input.now ?? new Date()).toISOString();
    const payload: CleanupPreferencesRecord = {
      ...existing,
      settings: normalizeCleanupSettings(input.settings),
      updatedAt
    };
    await writeManagerState(input, CLEANUP_PREFERENCES, payload, updatedAt);
    return payload;
  });
}

export async function snoozeOntologyCleanupCandidates(input: ManagerPreferencesScope & OntologyCleanupObjectTypes & {
  branchId?: string;
  until: string;
  now?: Date;
}): Promise<{ snoozes: Record<string, string>; updatedAt: string }> {
  const until = new Date(input.until);
  const nowDate = input.now ?? new Date();
  if (!Number.isFinite(until.getTime()) || until.getTime() <= nowDate.getTime()) {
    throw new Error("cleanup snooze must end in the future");
  }
  const targets = cleanupActionTargets(input);
  const scope = cleanupQueueScope(input);
  const updatedAt = nowDate.toISOString();
  const snoozedUntil = until.toISOString();
  await scope.persistence.writeBatch(targets.map(target => cleanupActionOperation({
    ...scope, ...target, action: "snoozed", until: snoozedUntil
  })));
  return { snoozes: Object.fromEntries(targets.map(target => [target.objectTypeId, snoozedUntil])), updatedAt };
}

export async function appendOntologyCleanupAction(input: OntologyCleanupObjectTypes & {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId?: string;
  userId: string;
  action: Exclude<OntologyCleanupAction, "snoozed">;
  now?: Date;
}): Promise<void> {
  const targets = cleanupActionTargets(input);
  const scope = cleanupQueueScope(input);
  await scope.persistence.writeBatch(targets.map(target => cleanupActionOperation({
    ...scope, ...target
  })));
}

type OntologyUsageInput = {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  objectTypeId: string;
  objectType?: OntologyObjectTypeReference;
  resourceBinding?: OntologyResourceBinding;
  operation: OntologyUsageOperation;
  userId: string;
  applicationId?: string;
};

export async function recordOntologyQueryUsage(input: Omit<OntologyUsageInput, "operation" | "applicationId" | "objectType"> & {
  branchId?: string;
  queryScope?: PlatformObjectQueryScope;
}): Promise<void> {
  const { organizationId, spaceId } = platformTenantScope(input.tenant);
  const binding = ontologyResourceBinding(input.resourceBinding ?? {});
  const key = JSON.stringify([
    organizationId, spaceId, input.namespace, input.projectId.trim(), input.userId.trim(),
    input.queryScope ?? "project", input.branchId ?? "main", input.objectTypeId.trim(), binding.resourceId, binding.resourceType
  ]);
  const window = Math.floor(Date.now() / QUERY_USAGE_WINDOW_MS);
  let current = queryUsageWindows.get(input.persistence);
  if (current?.window !== window) {
    current = { window, keys: new Set() };
    queryUsageWindows.set(input.persistence, current);
  }
  const { keys } = current;
  if (keys.has(key)) return;
  // Collection queries can be repeated by pagination, refreshes and facets. Keep one usage observation per scope in each window.
  // If this process sees more scopes than fit in the window, preserve observations for the additional scopes.
  if (keys.size < QUERY_USAGE_MAX_KEYS) keys.add(key);
  try {
    await recordOntologyUsage({ ...input, operation: "read" });
  } catch (error) {
    keys.delete(key);
    throw error;
  }
}

export async function recordOntologyUsage(input: OntologyUsageInput): Promise<void> {
  const payload: UsageEventPayload = {
    projectId: requiredId(input.projectId, "projectId"),
    objectTypeId: requiredId(input.objectTypeId, "objectTypeId"),
    ...(input.objectType ? { objectType: ontologyObjectTypeReference(input.objectType) } : {}),
    ...(input.resourceBinding ? { resourceBinding: ontologyResourceBinding(input.resourceBinding) } : {}),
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
  objectType?: OntologyObjectTypeReference;
  projectObjectTypes?: readonly OntologyObjectTypeDefinition[];
  now?: Date;
}): Promise<OntologyObjectUsageResponse> {
  const now = input.now ?? new Date();
  const definitions = input.projectObjectTypes ? cleanupObjectTypeIndex(input.projectObjectTypes) : undefined;
  const usageSnapshot = await ontologyUsageByObjectType({ ...input, definitions, windowDays: USAGE_DISPLAY_DAYS, now });
  const key = input.objectType ? ontologyScopedResourceKey(input.objectType) : input.objectTypeId;
  const aggregate = usageSnapshot.usage.get(key) ?? emptyUsageAggregate();
  const attributionComplete = !hasUnattributedUsage(usageSnapshot, key, now.getTime() - USAGE_DISPLAY_DAYS * DAY_MS);
  return {
    ok: true,
    kind: "ontology_object_usage",
    projectId: input.projectId,
    objectTypeId: input.objectTypeId,
    ...(input.objectType ? { objectTypeReference: input.objectType } : {}),
    windowDays: USAGE_DISPLAY_DAYS,
    windowStart: new Date(now.getTime() - USAGE_DISPLAY_DAYS * DAY_MS).toISOString(),
    windowEnd: now.toISOString(),
    reads: aggregate.reads,
    writes: aggregate.writes,
    interactions: aggregate.interactions,
    activeUsers: aggregate.users.size,
    ...(aggregate.lastUsedAt ? { lastUsedAt: aggregate.lastUsedAt } : {}),
    ...(!attributionComplete ? { attributionComplete: false } : {}),
    coverage: { ...usageSnapshot.coverage, eventCount: aggregate.interactions },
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
  unattributed: Map<string, string>;
  coverage: OntologyCleanupUsageCoverage;
};

async function ontologyUsageByObjectType(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  objectTypeId?: string;
  definitions?: CleanupObjectTypeIndex;
  windowDays: number;
  evaluationWindowOnly?: boolean;
  now: Date;
}): Promise<OntologyUsageSnapshot> {
  const windowStart = new Date(input.now.getTime() - input.windowDays * DAY_MS).toISOString();
  const windowEnd = input.now.toISOString();
  const displayStart = new Date(input.now.getTime() - USAGE_DISPLAY_DAYS * DAY_MS).toISOString();
  const window = { windowDays: input.windowDays, windowStart, windowEnd };
  if (!input.persistence.listEvents) {
    return {
      usage: new Map(),
      unattributed: new Map(),
      coverage: {
        ...window,
        complete: false,
        truncated: false,
        eventCount: 0,
        reason: "read_unavailable"
      }
    };
  }
  const projectQuery = {
    ...persistenceScope(input),
    eventTypes: [USAGE_EVENT],
    payloadTextFilters: [{ path: ["projectId"], equals: input.projectId }]
  };
  const query = { ...projectQuery, recordId: input.objectTypeId };
  const events: PlatformPersistenceStoredEvent[] = [];
  let cursor: string | undefined;
  let reason: OntologyCleanupUsageCoverage["reason"];
  for (;;) {
    const remaining = MAX_USAGE_EVENTS - events.length;
    const limit = Math.min(USAGE_EVENT_PAGE_SIZE, remaining || 1);
    const page = await input.persistence.listEvents({
      ...query,
      ...(input.evaluationWindowOnly ? { createdAtFrom: windowStart } : {}),
      createdAtTo: windowEnd,
      cursor,
      limit
    });
    if (remaining === 0) {
      if (page.length > 0) reason = "query_limit";
      break;
    }
    events.push(...page);
    if (page.length < limit) break;
    const nextCursor = encodePersistenceEventCursor(page[page.length - 1]!);
    if (nextCursor === cursor) {
      reason = "read_incomplete";
      break;
    }
    cursor = nextCursor;
  }
  const result = new Map<string, UsageAggregate>();
  const unattributed = new Map<string, string>();
  let startedAt: string | undefined;
  let eventCount = 0;
  for (const event of events) {
    const payload = usagePayload(event, input.projectId);
    if (!payload) {
      reason ??= "read_incomplete";
      continue;
    }
    eventCount += 1;
    if (!startedAt || event.createdAt < startedAt) startedAt = event.createdAt;
    const key = usageEventKey(payload, event.createdAt);
    if (!key) continue;
    const aggregate = result.get(key) ?? emptyUsageAggregate();
    observeLastUsed(aggregate, event.createdAt);
    if (event.createdAt >= displayStart) {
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
    result.set(key, aggregate);
  }
  if (!reason && (!startedAt || startedAt > windowStart)) {
    // A separate boundary lookup lets old history support the evaluation without consuming its row budget.
    const [boundary] = await input.persistence.listEvents({ ...projectQuery, createdAtTo: windowStart, limit: 1 });
    const payload = boundary && usagePayload(boundary, input.projectId);
    if (boundary && payload) {
      startedAt = boundary.createdAt;
      const key = usageEventKey(payload, boundary.createdAt);
      if (key && (!input.objectTypeId || input.objectTypeId === payload.objectTypeId)) {
        const aggregate = result.get(key) ?? emptyUsageAggregate();
        observeLastUsed(aggregate, boundary.createdAt);
        result.set(key, aggregate);
      }
    } else if (boundary) {
      reason = "read_incomplete";
    }
  }
  if (!reason && (!startedAt || startedAt > windowStart)) reason = "history_pending";
  return {
    usage: result,
    unattributed,
    coverage: {
      ...window,
      ...(startedAt ? { startedAt } : {}),
      complete: reason === undefined,
      truncated: reason === "query_limit" || reason === "read_incomplete",
      eventCount,
      ...(reason ? { reason } : {})
    }
  };

  function usageEventKey(payload: UsageEventPayload, eventTime: string): string | undefined {
    if (payload.objectType) return ontologyScopedResourceKey(payload.objectType);
    if (!input.definitions) return payload.objectTypeId;
    const plausible = cleanupUsageTargets(input.definitions, input.projectId, payload.objectTypeId, payload.resourceBinding);
    if (plausible.length === 1) return ontologyScopedResourceKey(plausible[0]!);
    if (plausible.length > 1) {
      for (const candidate of plausible) {
        const key = ontologyScopedResourceKey(candidate);
        const previous = unattributed.get(key);
        if (!previous || eventTime > previous) unattributed.set(key, eventTime);
      }
    }
    return undefined;
  }
}

function hasUnattributedUsage(snapshot: OntologyUsageSnapshot, key: string, cutoff: number): boolean {
  return Date.parse(snapshot.unattributed.get(key) ?? "") >= cutoff;
}

function usagePayload(event: PlatformPersistenceStoredEvent, projectId: string): UsageEventPayload | undefined {
  const payload = event.payload as unknown as UsageEventPayload;
  if (payload?.projectId !== projectId || !isUsageOperation(payload.operation) || !payload.objectTypeId
    || !Number.isFinite(Date.parse(event.createdAt))) return undefined;
  if (payload.objectType && (payload.objectType.id !== payload.objectTypeId
    || (payload.objectType.projectId && payload.objectType.projectId !== projectId))) return undefined;
  return payload;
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

type CleanupHistory = { actions: Map<string, OntologyCleanupAction>; snoozes: Map<string, string> };

async function readCleanupHistory(input: ManagerPreferencesScope, definitions: CleanupObjectTypeIndex): Promise<CleanupHistory> {
  const actions = new Map<string, OntologyCleanupAction>();
  const snoozes = new Map<string, string>();
  if (!input.persistence.listEvents) return { actions, snoozes };
  let cursor: string | undefined;
  for (;;) {
    const events = await input.persistence.listEvents({
      ...persistenceScope(input), eventTypes: [CLEANUP_ACTION_EVENT],
      payloadTextFilters: [{ path: ["projectId"], equals: input.projectId }],
      cursor, limit: USAGE_EVENT_PAGE_SIZE
    });
    for (const event of events) {
      const payload = event.payload as unknown as CleanupActionEventPayload;
      if (payload.projectId !== input.projectId || !payload.objectTypeId || !isCleanupAction(payload.action)) continue;
      if (payload.action === "snoozed" && payload.userId !== input.userId) continue;
      const matches = definitions.byId.get(payload.objectTypeId);
      const target = payload.objectType ?? (matches?.length === 1 ? matches[0] : undefined);
      if (!target) continue;
      const key = ontologyScopedResourceKey(target);
      if (!actions.has(key)) actions.set(key, payload.action);
      if (payload.action === "snoozed" && !snoozes.has(key)
        && payload.until && Number.isFinite(Date.parse(payload.until))) snoozes.set(key, payload.until);
    }
    if (events.length < USAGE_EVENT_PAGE_SIZE) break;
    const nextCursor = encodePersistenceEventCursor(events[events.length - 1]!);
    if (nextCursor === cursor) throw new Error("Ontology cleanup action history could not be read completely");
    cursor = nextCursor;
  }
  return { actions, snoozes };
}

function evaluateCleanupCandidates(input: {
  registry: OntologyRegistryResponse;
  definitions: CleanupObjectTypeIndex;
  healthIssues: OntologyCatalogHealthIssue[];
  settings: OntologyCleanupSettings;
  legacySnoozes: Record<string, string>;
  history: CleanupHistory;
  usageSnapshot: OntologyUsageSnapshot;
  now: Date;
}): OntologyCleanupCandidate[] {
  const sourceById = new Map(input.registry.dataSources.map((source) => [source.id, source]));
  const indexingFindings = input.healthIssues.filter(issue => issue.resourceKind === "object_type" && issue.code === "indexing_failed");
  const deindexedObjectTypes = new Set(indexingFindings.flatMap(issue => issue.resourceScope
    ? [ontologyScopedResourceKey({ id: issue.resourceId, ...issue.resourceScope })] : []));
  const legacyDeindexedIds = new Set(indexingFindings.filter(issue => !issue.resourceScope).map(issue => issue.resourceId));
  const latestObservationBySource = new Map<string, number>();
  const observe = (sourceId: string, timestamp: string | undefined) => {
    const observedAt = Date.parse(timestamp ?? "");
    if (Number.isFinite(observedAt) && observedAt <= input.now.getTime()
      && observedAt > (latestObservationBySource.get(sourceId) ?? -Infinity)) {
      latestObservationBySource.set(sourceId, observedAt);
    }
  };
  for (const source of input.registry.dataSources) {
    const view = source.kernel?.activeView;
    observe(source.id, view?.transactionCommittedAt ?? view?.generatedAt);
  }
  const activeMappings = new Map(input.registry.sourceMappings
    .filter(mapping => mapping.targetObjectTypeId && mapping.promotion?.state !== "superseded" && mapping.status !== "rejected")
    .map(mapping => [mapping.id, mapping]));
  for (const finding of input.healthIssues) {
    if (finding.code !== "source_stale" || finding.resourceKind !== "source_mapping") continue;
    const mapping = activeMappings.get(finding.resourceId);
    if (!mapping) continue;
    for (const evidence of finding.evidence) {
      if (/^\d{4}-\d{2}-\d{2}T/u.test(evidence)) observe(mapping.dataSourceId, evidence);
    }
  }
  const mappedSourcesByObjectType = new Map<string, Set<string>>();
  for (const mapping of activeMappings.values()) {
    const target = cleanupMappingTarget(input.definitions, mapping);
    if (!target) continue;
    observe(mapping.dataSourceId, mapping.observedAt);
    const key = ontologyScopedResourceKey(target);
    const sources = mappedSourcesByObjectType.get(key) ?? new Set<string>();
    sources.add(mapping.dataSourceId);
    mappedSourcesByObjectType.set(key, sources);
  }
  const enabled = new Map(input.settings.flags.filter((flag) => flag.enabled).map((flag) => [flag.id, flag]));
  const rank: Record<OntologyCleanupPriority, number> = { high: 3, medium: 2, low: 1 };
  return input.registry.objectTypes.flatMap((objectType) => {
    const key = ontologyScopedResourceKey(objectType);
    const onlyDefinition = input.definitions.byId.get(objectType.id)?.length === 1;
    const snoozedUntil = input.history.snoozes.get(key) ?? (onlyDefinition ? input.legacySnoozes[objectType.id] : undefined);
    if (snoozedUntil && new Date(snoozedUntil).getTime() > input.now.getTime()) return [];
    const usage = input.usageSnapshot.usage.get(key) ?? emptyUsageAggregate();
    const flags: OntologyCleanupCandidate["flags"] = [];
    const add = (id: OntologyCleanupFlagId, matches: boolean) => {
      const setting = enabled.get(id);
      if (setting && matches) flags.push({ id, priority: setting.priority });
    };
    const sources = objectType.dataSources.map((id) => sourceById.get(id)).filter(Boolean);
    const observedSourceIds = [
      ...objectType.dataSources,
      ...(mappedSourcesByObjectType.get(key) ?? [])
    ];
    const unusedDays = enabled.get("unused")?.days ?? 30;
    const unusedCutoff = input.now.getTime() - unusedDays * DAY_MS;
    add(
      "unused",
      input.usageSnapshot.coverage.complete
        && !hasUnattributedUsage(input.usageSnapshot, key, unusedCutoff)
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
    add("stale_datasource", observedSourceIds.some(id => (latestObservationBySource.get(id) ?? Infinity) < staleCutoff));
    add("missing_description", localized(objectType.description).length === 0);
    const pattern = enabled.get("name_regex")?.pattern;
    add("name_regex", Boolean(pattern) && safeRegex(pattern ?? "", localized(objectType.label) || objectType.id));
    add("deindexed", deindexedObjectTypes.has(key) || Boolean(onlyDefinition && legacyDeindexedIds.has(objectType.id)));
    if (!flags.length) return [];
    flags.sort((left, right) => rank[right.priority] - rank[left.priority]);
    return [{
      objectTypeId: objectType.id,
      objectTypeBinding: ontologyResourceBinding(objectType),
      objectTypeReference: ontologyObjectTypeReference(objectType),
      flags,
      priority: flags[0]?.priority ?? "low",
      usage: {
        windowDays: 30 as const,
        reads: usage.reads,
        writes: usage.writes,
        interactions: usage.interactions,
        activeUsers: usage.users.size,
        ...(usage.lastUsedAt ? { lastUsedAt: usage.lastUsedAt } : {}),
        ...(hasUnattributedUsage(input.usageSnapshot, key, input.now.getTime() - USAGE_DISPLAY_DAYS * DAY_MS)
          ? { attributionComplete: false as const } : {})
      },
      ...(snoozedUntil ? { snoozedUntil } : {}),
      ...(input.history.actions.get(key) ? { lastAction: input.history.actions.get(key) } : {})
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
  const storedSections = Array.isArray(value?.sections) ? value.sections : DEFAULT_DISCOVER_SECTIONS;
  const validSections = storedSections.filter((section) => allowed.has(section));
  const sections = storedSections.length > 0 && validSections.length === 0 ? DEFAULT_DISCOVER_SECTIONS : validSections;
  const favoriteObjectTypes = normalizeDiscoverObjectTypes(value?.favoriteObjectTypes, 200);
  const recentObjectTypes = normalizeDiscoverObjectTypes(value?.recentObjectTypes, 20);
  return {
    projectId,
    favoriteObjectTypeIds: uniqueIds(value?.favoriteObjectTypeIds ?? []).slice(0, 200),
    ...(favoriteObjectTypes ? { favoriteObjectTypes } : {}),
    favoriteGroupIds: uniqueIds(value?.favoriteGroupIds ?? []).slice(0, 100),
    recentObjectTypeIds: uniqueIds(value?.recentObjectTypeIds ?? []).slice(0, 20),
    ...(recentObjectTypes ? { recentObjectTypes } : {}),
    sections: Array.from(new Set(sections)),
    updatedAt: value?.updatedAt && Number.isFinite(new Date(value.updatedAt).getTime())
      ? value.updatedAt
      : new Date().toISOString()
  };
}

function normalizeDiscoverObjectTypes(values: OntologyObjectTypeReference[] | undefined, limit: number): OntologyObjectTypeReference[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const refs = new Map<string, OntologyObjectTypeReference>();
  for (const value of values) {
    if (!value || typeof value.id !== "string" || !value.id.trim()) continue;
    const ref = ontologyObjectTypeReference(value);
    const key = ontologyScopedResourceKey(ref);
    if (!refs.has(key)) refs.set(key, ref);
    if (refs.size === limit) break;
  }
  return [...refs.values()];
}

function cleanupActionOperation(input: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId: string;
  branchId?: string;
  userId: string;
  objectTypeId: string;
  objectType?: OntologyObjectTypeReference;
  action: OntologyCleanupAction;
  until?: string;
}): PlatformPersistenceWriteOperation {
  const payload: CleanupActionEventPayload = {
    projectId: input.projectId,
    ...(input.branchId && input.branchId !== "main" ? { branchId: input.branchId } : {}),
    objectTypeId: input.objectTypeId,
    ...(input.objectType ? { objectType: input.objectType } : {}),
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

function cleanupQueueScope<T extends { namespace: string; projectId: string; branchId?: string }>(input: T): T {
  if (!input.branchId || input.branchId === "main") return input;
  return {
    ...input,
    namespace: `${input.namespace}::cleanup::${encodeURIComponent(input.projectId)}::branch::${encodeURIComponent(input.branchId)}`
  };
}

function persistenceScope(input: { namespace: string; tenant: PlatformTenantScope }) {
  return { namespace: input.namespace, area: AREA, ...input.tenant };
}

function withManagerPreferencesLock<T>(input: ManagerPreferencesScope, recordType: string, task: () => Promise<T>): Promise<T> {
  const { organizationId, spaceId } = platformTenantScope(input.tenant);
  const key = JSON.stringify([AREA, input.namespace, organizationId, spaceId, recordType, preferencesId(input.projectId, input.userId)]);
  return input.persistence.withAdvisoryLock?.(key, task) ?? task();
}

async function readManagerState<T>(input: ManagerPreferencesScope, recordType: string): Promise<T | null> {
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

async function writeManagerState<T>(input: ManagerPreferencesScope, recordType: string, payload: T, updatedAt: string): Promise<void> {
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

function cleanupActionTargets(selection: OntologyCleanupObjectTypes): Array<Pick<CleanupActionEventPayload, "objectTypeId" | "objectType">> {
  if (!selection.objectTypes) return cleanupObjectTypeIds(selection.objectTypeIds).map(objectTypeId => ({ objectTypeId }));
  if (!selection.objectTypes.length || selection.objectTypes.length > ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES) {
    throw new Error(`ontology cleanup supports 1 to ${ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES} object types per request`);
  }
  const refs = selection.objectTypes.map(ontologyObjectTypeReference);
  return [...new Map(refs.map(objectType => [ontologyScopedResourceKey(objectType), objectType])).values()]
    .map(objectType => ({ objectTypeId: objectType.id, objectType }));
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
