import type {
  PlatformAgentProviderUsageAlertPublisher,
  PlatformAgentProviderUsageDecision,
  PlatformAgentProviderUsageScope,
  PlatformAgentProviderUsageLedger,
  PlatformAgentProviderUsageWindowSnapshot
} from "../platform_agent_contract.js";
import type {
  PlatformAgentProviderUsageState,
  PlatformAgentProviderUsageStateMutation,
  PlatformAgentProviderUsageWindowEvent
} from "../support/platform_agent_persistence.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";

type WindowEvent = PlatformAgentProviderUsageWindowEvent;

const PROVIDER_USAGE_WINDOW_MS = 60_000;
const PROVIDER_USAGE_COST_HOUR_WINDOW_MS = 60 * 60_000;
const PROVIDER_USAGE_COST_DAY_WINDOW_MS = 24 * PROVIDER_USAGE_COST_HOUR_WINDOW_MS;
const PROVIDER_USAGE_COST_MONTH_WINDOW_MS = 30 * PROVIDER_USAGE_COST_DAY_WINDOW_MS;
const DEFAULT_PROVIDER_USAGE_ALERT_THRESHOLD_RATIO = 0.8;

export interface PlatformAgentProviderUsageLedgerOptions {
  alertPublisher?: PlatformAgentProviderUsageAlertPublisher;
  alertThresholdRatio?: number;
}

function positiveInteger(value: unknown): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function missingProviderUsageScopeDecision(
  scope: PlatformAgentProviderUsageScope
): PlatformAgentProviderUsageDecision | undefined {
  const requiresUser = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerDay) !== undefined
    || positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerMonth) !== undefined;
  if (requiresUser && !scope.userId?.trim()) {
    return { allowed: false, reason: "user_scope_required" };
  }
  const requiresTeam = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerDay) !== undefined
    || positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerMonth) !== undefined;
  if (requiresTeam && !scope.teamId?.trim()) {
    return { allowed: false, reason: "team_scope_required" };
  }
  return undefined;
}

function providerUsageKey(scope: PlatformAgentProviderUsageScope): string {
  const tenant = platformTenantScope(scope);
  return [
    scope.namespace,
    tenant.organizationId,
    tenant.spaceId,
    scope.projectId,
    scope.resourceId,
    scope.resourceType,
    scope.provider,
    scope.model
  ].join("|");
}

function providerOrganizationUsageKey(scope: PlatformAgentProviderUsageScope): string {
  const tenant = platformTenantScope(scope);
  return [
    scope.namespace,
    tenant.organizationId,
    tenant.spaceId,
    "organization",
    scope.provider,
    scope.model
  ].join("|");
}

function providerUserUsageKey(scope: PlatformAgentProviderUsageScope): string {
  const tenant = platformTenantScope(scope);
  return [
    scope.namespace,
    tenant.organizationId,
    tenant.spaceId,
    scope.userId ?? "anonymous",
    "user",
    scope.provider,
    scope.model
  ].join("|");
}

function providerTeamUsageKey(scope: PlatformAgentProviderUsageScope): string {
  const tenant = platformTenantScope(scope);
  return [
    scope.namespace,
    tenant.organizationId,
    tenant.spaceId,
    scope.teamId ?? "default-team",
    "team",
    scope.provider,
    scope.model
  ].join("|");
}

function providerUsagePersistenceKey(scope: PlatformAgentProviderUsageScope): string {
  return `provider-usage:${encodeURIComponent(providerUsageKey(scope))}`;
}

function providerOrganizationUsagePersistenceKey(scope: PlatformAgentProviderUsageScope): string {
  return `provider-usage-organization:${encodeURIComponent(providerOrganizationUsageKey(scope))}`;
}

function providerUserUsagePersistenceKey(scope: PlatformAgentProviderUsageScope): string {
  return `provider-usage-user:${encodeURIComponent(providerUserUsageKey(scope))}`;
}

function providerTeamUsagePersistenceKey(scope: PlatformAgentProviderUsageScope): string {
  return `provider-usage-team:${encodeURIComponent(providerTeamUsageKey(scope))}`;
}

function pruneWindow(
  events: WindowEvent[],
  now: number,
  windowMs: number = PROVIDER_USAGE_WINDOW_MS
): WindowEvent[] {
  const cutoff = now - windowMs;
  return events.filter((event) => event.at > cutoff);
}

function windowReset(
  events: WindowEvent[],
  now: number,
  windowMs: number
): Pick<PlatformAgentProviderUsageDecision, "resetAt" | "resetInSeconds"> {
  const oldest = events.at(0);
  if (!oldest) return {};
  const resetInMs = Math.max(0, oldest.at + windowMs - now);
  return {
    resetAt: new Date(now + resetInMs).toISOString(),
    resetInSeconds: Math.ceil(resetInMs / 1000)
  };
}

function usageDecision(
  allowed: boolean,
  reason: NonNullable<PlatformAgentProviderUsageDecision["reason"]>,
  used: number,
  limit: number,
  windowMs: number = PROVIDER_USAGE_WINDOW_MS,
  events: WindowEvent[] = [],
  now: number = Date.now()
): PlatformAgentProviderUsageDecision {
  return {
    allowed,
    reason,
    used,
    limit,
    windowSeconds: windowMs / 1000,
    usageRatio: limit > 0 ? used / limit : undefined,
    ...windowReset(events, now, windowMs)
  };
}

function denied(
  reason: NonNullable<PlatformAgentProviderUsageDecision["reason"]>,
  used: number,
  limit: number,
  windowMs: number = PROVIDER_USAGE_WINDOW_MS,
  events: WindowEvent[] = [],
  now: number = Date.now()
): PlatformAgentProviderUsageDecision {
  return usageDecision(false, reason, used, limit, windowMs, events, now);
}

function usageWindowSnapshot(
  reason: PlatformAgentProviderUsageWindowSnapshot["reason"],
  events: WindowEvent[],
  now: number,
  limit: number | undefined,
  windowMs: number = PROVIDER_USAGE_WINDOW_MS
): PlatformAgentProviderUsageWindowSnapshot | undefined {
  if (limit === undefined) return undefined;
  const current = pruneWindow(events, now, windowMs);
  const used = current.reduce((sum, event) => sum + event.value, 0);
  return {
    reason,
    used,
    limit,
    usageRatio: limit > 0 ? used / limit : 0,
    windowSeconds: windowMs / 1000,
    ...windowReset(current, now, windowMs)
  };
}

type ProviderUsageLedgerState = PlatformAgentProviderUsageState;

function normalizedState(value: ProviderUsageLedgerState | null | undefined): Required<ProviderUsageLedgerState> {
  return {
    requestWindow: Array.isArray(value?.requestWindow) ? value.requestWindow : [],
    tokenWindow: Array.isArray(value?.tokenWindow) ? value.tokenWindow : [],
    costWindow: Array.isArray(value?.costWindow) ? value.costWindow : [],
    costDayWindow: Array.isArray(value?.costDayWindow) ? value.costDayWindow : [],
    costMonthWindow: Array.isArray(value?.costMonthWindow) ? value.costMonthWindow : [],
    activeWindow: Array.isArray(value?.activeWindow) ? value.activeWindow : [],
    alertWindow: value?.alertWindow && typeof value.alertWindow === "object" && !Array.isArray(value.alertWindow)
      ? value.alertWindow
      : {}
  };
}

function recordCostWindow(
  events: WindowEvent[],
  currentNow: number,
  estimatedCost: number,
  limit: number,
  windowMs: number,
  reason: Extract<
    NonNullable<PlatformAgentProviderUsageDecision["reason"]>,
    | "estimated_cost_per_hour"
    | "estimated_cost_per_day"
    | "estimated_cost_per_month"
    | "user_estimated_cost_per_day"
    | "user_estimated_cost_per_month"
    | "team_estimated_cost_per_day"
    | "team_estimated_cost_per_month"
    | "organization_estimated_cost_per_day"
    | "organization_estimated_cost_per_month"
  >
): {
  events: WindowEvent[];
  decision: PlatformAgentProviderUsageDecision;
} {
  const current = pruneWindow(events, currentNow, windowMs);
  if (estimatedCost > 0) {
    current.push({ at: currentNow, value: estimatedCost });
  }
  const total = current.reduce((sum, event) => sum + event.value, 0);
  return {
    events: current,
    decision: total > limit
      ? denied(reason, total, limit, windowMs, current, currentNow)
      : usageDecision(true, reason, total, limit, windowMs, current, currentNow)
  };
}

function providerUsageAlertThreshold(options: PlatformAgentProviderUsageLedgerOptions): number {
  const threshold = Number(options.alertThresholdRatio ?? DEFAULT_PROVIDER_USAGE_ALERT_THRESHOLD_RATIO);
  return Number.isFinite(threshold) && threshold > 0 ? Math.min(threshold, 1) : DEFAULT_PROVIDER_USAGE_ALERT_THRESHOLD_RATIO;
}

function providerUsageAlertDedupKey(decision: PlatformAgentProviderUsageDecision): string | null {
  if (!decision.reason || decision.limit === undefined || decision.windowSeconds === undefined || !decision.resetAt) {
    return null;
  }
  return `${decision.reason}:${decision.limit}:${decision.windowSeconds}`;
}

function claimProviderUsageAlert(
  alertWindow: Record<string, string>,
  decision: PlatformAgentProviderUsageDecision,
  options: PlatformAgentProviderUsageLedgerOptions
): boolean {
  if (!options.alertPublisher || !decision.allowed || !decision.reason || decision.used === undefined || decision.limit === undefined) {
    return false;
  }
  const usageRatio = decision.usageRatio ?? (decision.limit > 0 ? decision.used / decision.limit : 0);
  if (usageRatio < providerUsageAlertThreshold(options)) return false;
  const key = providerUsageAlertDedupKey(decision);
  if (!key) return true;
  const resetAt = decision.resetAt;
  if (!resetAt) return true;
  if (alertWindow[key] === resetAt) return false;
  alertWindow[key] = resetAt;
  return true;
}

function claimScopedProviderUsageAlert(
  alertWindowsByScope: Map<string, Record<string, string>>,
  scopeKey: string,
  decision: PlatformAgentProviderUsageDecision,
  options: PlatformAgentProviderUsageLedgerOptions
): boolean {
  const alertWindow = alertWindowsByScope.get(scopeKey) ?? {};
  const claimed = claimProviderUsageAlert(alertWindow, decision, options);
  if (claimed) alertWindowsByScope.set(scopeKey, alertWindow);
  return claimed;
}

async function publishProviderUsageAlert(
  scope: PlatformAgentProviderUsageScope,
  decision: PlatformAgentProviderUsageDecision,
  now: number,
  options: PlatformAgentProviderUsageLedgerOptions
): Promise<void> {
  if (!options.alertPublisher || !decision.allowed || !decision.reason || decision.used === undefined || decision.limit === undefined) {
    return;
  }
  const reason = providerUsageWindowReason(decision.reason);
  if (!reason) return;
  const usageRatio = decision.usageRatio ?? (decision.limit > 0 ? decision.used / decision.limit : 0);
  if (usageRatio < providerUsageAlertThreshold(options)) return;
  try {
    await options.alertPublisher.publish({
      generatedAt: new Date(now).toISOString(),
      reason,
      used: decision.used,
      limit: decision.limit,
      usageRatio,
      ...(decision.windowSeconds !== undefined ? { windowSeconds: decision.windowSeconds } : {}),
      ...(decision.resetAt ? { resetAt: decision.resetAt } : {}),
      scope: {
        namespace: scope.namespace,
        projectId: scope.projectId,
        resourceId: scope.resourceId,
        resourceType: scope.resourceType,
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
        ...(scope.userId ? { userId: scope.userId } : {}),
        ...(scope.teamId ? { teamId: scope.teamId } : {}),
        agentId: scope.agentId,
        ...(scope.runId ? { runId: scope.runId } : {}),
        provider: scope.provider,
        model: scope.model
      }
    });
  } catch {
    // Usage alerts are operational hints; budget enforcement remains authoritative.
  }
}

function providerUsageWindowReason(
  reason: NonNullable<PlatformAgentProviderUsageDecision["reason"]>
): PlatformAgentProviderUsageWindowSnapshot["reason"] | undefined {
  return reason === "user_scope_required" || reason === "team_scope_required" ? undefined : reason;
}

function recordScopedCostWindows(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number,
  estimatedCost: number
): PlatformAgentProviderUsageDecision {
  const costPerHour = positiveNumber(scope.rateLimits?.estimatedCostUsdPerHour);
  const costPerDay = positiveNumber(scope.rateLimits?.estimatedCostUsdPerDay);
  const costPerMonth = positiveNumber(scope.rateLimits?.estimatedCostUsdPerMonth);
  let allowedDecision: PlatformAgentProviderUsageDecision | undefined;
  if (costPerHour !== undefined) {
    const result = recordCostWindow(state.costWindow, currentNow, estimatedCost, costPerHour, PROVIDER_USAGE_COST_HOUR_WINDOW_MS, "estimated_cost_per_hour");
    state.costWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  if (costPerDay !== undefined) {
    const result = recordCostWindow(state.costDayWindow, currentNow, estimatedCost, costPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "estimated_cost_per_day");
    state.costDayWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  if (costPerMonth !== undefined) {
    const result = recordCostWindow(state.costMonthWindow, currentNow, estimatedCost, costPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "estimated_cost_per_month");
    state.costMonthWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  return allowedDecision ?? { allowed: true };
}

function recordOrganizationCostWindows(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number,
  estimatedCost: number
): PlatformAgentProviderUsageDecision {
  const costPerDay = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerDay);
  const costPerMonth = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerMonth);
  let allowedDecision: PlatformAgentProviderUsageDecision | undefined;
  if (costPerDay !== undefined) {
    const result = recordCostWindow(state.costDayWindow, currentNow, estimatedCost, costPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "organization_estimated_cost_per_day");
    state.costDayWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  if (costPerMonth !== undefined) {
    const result = recordCostWindow(state.costMonthWindow, currentNow, estimatedCost, costPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "organization_estimated_cost_per_month");
    state.costMonthWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  return allowedDecision ?? { allowed: true };
}

function recordUserCostWindows(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number,
  estimatedCost: number
): PlatformAgentProviderUsageDecision {
  if (!scope.userId) return { allowed: true };
  const costPerDay = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerDay);
  const costPerMonth = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerMonth);
  let allowedDecision: PlatformAgentProviderUsageDecision | undefined;
  if (costPerDay !== undefined) {
    const result = recordCostWindow(state.costDayWindow, currentNow, estimatedCost, costPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "user_estimated_cost_per_day");
    state.costDayWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  if (costPerMonth !== undefined) {
    const result = recordCostWindow(state.costMonthWindow, currentNow, estimatedCost, costPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "user_estimated_cost_per_month");
    state.costMonthWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  return allowedDecision ?? { allowed: true };
}

function recordTeamCostWindows(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number,
  estimatedCost: number
): PlatformAgentProviderUsageDecision {
  if (!scope.teamId) return { allowed: true };
  const costPerDay = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerDay);
  const costPerMonth = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerMonth);
  let allowedDecision: PlatformAgentProviderUsageDecision | undefined;
  if (costPerDay !== undefined) {
    const result = recordCostWindow(state.costDayWindow, currentNow, estimatedCost, costPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "team_estimated_cost_per_day");
    state.costDayWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  if (costPerMonth !== undefined) {
    const result = recordCostWindow(state.costMonthWindow, currentNow, estimatedCost, costPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "team_estimated_cost_per_month");
    state.costMonthWindow = result.events;
    if (!result.decision.allowed) return result.decision;
    allowedDecision = result.decision;
  }
  return allowedDecision ?? { allowed: true };
}

function scopedProviderUsageSnapshots(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number
): PlatformAgentProviderUsageWindowSnapshot[] {
  return [
    usageWindowSnapshot("concurrent_requests", state.activeWindow, currentNow, positiveInteger(scope.rateLimits?.concurrentRequests)),
    usageWindowSnapshot("requests_per_minute", state.requestWindow, currentNow, positiveInteger(scope.rateLimits?.requestsPerMinute)),
    usageWindowSnapshot("tokens_per_minute", state.tokenWindow, currentNow, positiveInteger(scope.rateLimits?.tokensPerMinute)),
    usageWindowSnapshot("estimated_cost_per_hour", state.costWindow, currentNow, positiveNumber(scope.rateLimits?.estimatedCostUsdPerHour), PROVIDER_USAGE_COST_HOUR_WINDOW_MS),
    usageWindowSnapshot("estimated_cost_per_day", state.costDayWindow, currentNow, positiveNumber(scope.rateLimits?.estimatedCostUsdPerDay), PROVIDER_USAGE_COST_DAY_WINDOW_MS),
    usageWindowSnapshot("estimated_cost_per_month", state.costMonthWindow, currentNow, positiveNumber(scope.rateLimits?.estimatedCostUsdPerMonth), PROVIDER_USAGE_COST_MONTH_WINDOW_MS)
  ].filter((snapshot): snapshot is PlatformAgentProviderUsageWindowSnapshot => Boolean(snapshot));
}

function userProviderUsageSnapshots(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number
): PlatformAgentProviderUsageWindowSnapshot[] {
  if (!scope.userId) return [];
  return [
    usageWindowSnapshot("user_estimated_cost_per_day", state.costDayWindow, currentNow, positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerDay), PROVIDER_USAGE_COST_DAY_WINDOW_MS),
    usageWindowSnapshot("user_estimated_cost_per_month", state.costMonthWindow, currentNow, positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerMonth), PROVIDER_USAGE_COST_MONTH_WINDOW_MS)
  ].filter((snapshot): snapshot is PlatformAgentProviderUsageWindowSnapshot => Boolean(snapshot));
}

function teamProviderUsageSnapshots(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number
): PlatformAgentProviderUsageWindowSnapshot[] {
  if (!scope.teamId) return [];
  return [
    usageWindowSnapshot("team_estimated_cost_per_day", state.costDayWindow, currentNow, positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerDay), PROVIDER_USAGE_COST_DAY_WINDOW_MS),
    usageWindowSnapshot("team_estimated_cost_per_month", state.costMonthWindow, currentNow, positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerMonth), PROVIDER_USAGE_COST_MONTH_WINDOW_MS)
  ].filter((snapshot): snapshot is PlatformAgentProviderUsageWindowSnapshot => Boolean(snapshot));
}

function organizationProviderUsageSnapshots(
  state: Required<ProviderUsageLedgerState>,
  scope: PlatformAgentProviderUsageScope,
  currentNow: number
): PlatformAgentProviderUsageWindowSnapshot[] {
  return [
    usageWindowSnapshot("organization_estimated_cost_per_day", state.costDayWindow, currentNow, positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerDay), PROVIDER_USAGE_COST_DAY_WINDOW_MS),
    usageWindowSnapshot("organization_estimated_cost_per_month", state.costMonthWindow, currentNow, positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerMonth), PROVIDER_USAGE_COST_MONTH_WINDOW_MS)
  ].filter((snapshot): snapshot is PlatformAgentProviderUsageWindowSnapshot => Boolean(snapshot));
}

interface PlatformAgentProviderUsagePersistence {
  loadAgentProviderUsageState(
    namespace: string,
    key: string,
    tenantScope: Pick<PlatformAgentProviderUsageScope, "organizationId" | "spaceId">
  ): Promise<PlatformAgentProviderUsageState | null>;
  withAgentProviderUsageState<T>(
    namespace: string,
    key: string,
    task: (state: PlatformAgentProviderUsageState | null) => Promise<PlatformAgentProviderUsageStateMutation<T>>,
    tenantScope: Pick<PlatformAgentProviderUsageScope, "organizationId" | "spaceId">
  ): Promise<T>;
}

export function createPlatformAgentPersistenceProviderUsageLedger(
  persistence: PlatformAgentProviderUsagePersistence,
  now: () => number = () => Date.now(),
  options: PlatformAgentProviderUsageLedgerOptions = {}
): PlatformAgentProviderUsageLedger {
  async function withProviderUsageState<T>(
    scope: PlatformAgentProviderUsageScope,
    persistenceKey: string,
    task: (state: Required<ProviderUsageLedgerState>) => Promise<T>
  ): Promise<T> {
    return await persistence.withAgentProviderUsageState(scope.namespace, persistenceKey, async (storedState) => {
      const state = normalizedState(storedState);
      const result = await task(state);
      return {
        state,
        result
      };
    }, scope);
  }

  async function loadProviderUsageState(
    scope: PlatformAgentProviderUsageScope,
    persistenceKey: string
  ): Promise<Required<ProviderUsageLedgerState>> {
    return normalizedState(await persistence.loadAgentProviderUsageState(scope.namespace, persistenceKey, scope));
  }

  return {
    async reserveProviderCall(scope) {
      return await withProviderUsageState(scope, providerUsagePersistenceKey(scope), async (state) => {
        const currentNow = now();
        state.activeWindow = pruneWindow(state.activeWindow, currentNow);
        const concurrentRequests = positiveInteger(scope.rateLimits?.concurrentRequests);
        if (concurrentRequests !== undefined && state.activeWindow.length >= concurrentRequests) {
          return denied("concurrent_requests", state.activeWindow.length, concurrentRequests, PROVIDER_USAGE_WINDOW_MS, state.activeWindow, currentNow);
        }

        const requestsPerMinute = positiveInteger(scope.rateLimits?.requestsPerMinute);
        if (requestsPerMinute !== undefined) {
          state.requestWindow = pruneWindow(state.requestWindow, currentNow);
          if (state.requestWindow.length >= requestsPerMinute) {
            return denied("requests_per_minute", state.requestWindow.length, requestsPerMinute, PROVIDER_USAGE_WINDOW_MS, state.requestWindow, currentNow);
          }
          state.requestWindow.push({ at: currentNow, value: 1 });
        }

        state.activeWindow.push({ at: currentNow, value: 1 });
        return { allowed: true };
      });
    },

    async recordProviderUsage(scope) {
      const missingScope = missingProviderUsageScopeDecision(scope);
      if (missingScope) return missingScope;
      const tokensPerMinute = positiveInteger(scope.rateLimits?.tokensPerMinute);
      const costPerHour = positiveNumber(scope.rateLimits?.estimatedCostUsdPerHour);
      const costPerDay = positiveNumber(scope.rateLimits?.estimatedCostUsdPerDay);
      const costPerMonth = positiveNumber(scope.rateLimits?.estimatedCostUsdPerMonth);
      const userCostPerDay = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerDay);
      const userCostPerMonth = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerMonth);
      const teamCostPerDay = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerDay);
      const teamCostPerMonth = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerMonth);
      const organizationCostPerDay = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerDay);
      const organizationCostPerMonth = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerMonth);
      if (
        tokensPerMinute === undefined &&
        costPerHour === undefined &&
        costPerDay === undefined &&
        costPerMonth === undefined &&
        userCostPerDay === undefined &&
        userCostPerMonth === undefined &&
        teamCostPerDay === undefined &&
        teamCostPerMonth === undefined &&
        organizationCostPerDay === undefined &&
        organizationCostPerMonth === undefined
      ) return { allowed: true };
      const estimatedCost = Math.max(0, Number(scope.cost?.estimatedUsd ?? 0));
      let scopedAlert: { decision: PlatformAgentProviderUsageDecision; at: number } | undefined;
      const scopedDecision = await withProviderUsageState(scope, providerUsagePersistenceKey(scope), async (state) => {
        const currentNow = now();
        let tokenDecision: PlatformAgentProviderUsageDecision | undefined;
        if (tokensPerMinute !== undefined) {
          state.tokenWindow = pruneWindow(state.tokenWindow, currentNow);
          const tokens = Math.max(0, Math.trunc(Number(scope.usage?.totalTokens ?? 0)));
          if (tokens > 0) {
            state.tokenWindow.push({ at: currentNow, value: tokens });
          }
          const total = state.tokenWindow.reduce((sum, event) => sum + event.value, 0);
          if (total > tokensPerMinute) {
            return denied("tokens_per_minute", total, tokensPerMinute, PROVIDER_USAGE_WINDOW_MS, state.tokenWindow, currentNow);
          }
          tokenDecision = usageDecision(true, "tokens_per_minute", total, tokensPerMinute, PROVIDER_USAGE_WINDOW_MS, state.tokenWindow, currentNow);
        }

        const costDecision = recordScopedCostWindows(state, scope, currentNow, estimatedCost);
        const decision = costDecision.reason ? costDecision : tokenDecision ?? costDecision;
        if (claimProviderUsageAlert(state.alertWindow, decision, options)) {
          scopedAlert = { decision, at: currentNow };
        }
        return decision;
      });
      if (scopedAlert) await publishProviderUsageAlert(scope, scopedAlert.decision, scopedAlert.at, options);
      if (!scopedDecision.allowed) return scopedDecision;
      if ((userCostPerDay !== undefined || userCostPerMonth !== undefined) && scope.userId) {
        let userAlert: { decision: PlatformAgentProviderUsageDecision; at: number } | undefined;
        const userDecision = await withProviderUsageState(scope, providerUserUsagePersistenceKey(scope), async (state) =>
        {
          const currentNow = now();
          const decision = recordUserCostWindows(state, scope, currentNow, estimatedCost);
          if (claimProviderUsageAlert(state.alertWindow, decision, options)) {
            userAlert = { decision, at: currentNow };
          }
          return decision;
        });
        if (userAlert) await publishProviderUsageAlert(scope, userAlert.decision, userAlert.at, options);
        if (!userDecision.allowed) return userDecision;
      }
      if ((teamCostPerDay !== undefined || teamCostPerMonth !== undefined) && scope.teamId) {
        let teamAlert: { decision: PlatformAgentProviderUsageDecision; at: number } | undefined;
        const teamDecision = await withProviderUsageState(scope, providerTeamUsagePersistenceKey(scope), async (state) =>
        {
          const currentNow = now();
          const decision = recordTeamCostWindows(state, scope, currentNow, estimatedCost);
          if (claimProviderUsageAlert(state.alertWindow, decision, options)) {
            teamAlert = { decision, at: currentNow };
          }
          return decision;
        });
        if (teamAlert) await publishProviderUsageAlert(scope, teamAlert.decision, teamAlert.at, options);
        if (!teamDecision.allowed) return teamDecision;
      }
      if (organizationCostPerDay === undefined && organizationCostPerMonth === undefined) return scopedDecision;
      let organizationAlert: { decision: PlatformAgentProviderUsageDecision; at: number } | undefined;
      const organizationDecision = await withProviderUsageState(scope, providerOrganizationUsagePersistenceKey(scope), async (state) =>
      {
        const currentNow = now();
        const decision = recordOrganizationCostWindows(state, scope, currentNow, estimatedCost);
        if (claimProviderUsageAlert(state.alertWindow, decision, options)) {
          organizationAlert = { decision, at: currentNow };
        }
        return decision;
      });
      if (organizationAlert) await publishProviderUsageAlert(scope, organizationAlert.decision, organizationAlert.at, options);
      return organizationDecision;
    },

    async releaseProviderCall(scope) {
      await withProviderUsageState(scope, providerUsagePersistenceKey(scope), async (state) => {
        state.activeWindow = pruneWindow(state.activeWindow, now());
        state.activeWindow.shift();
      });
    },

    async getProviderUsageSnapshot(scope) {
      const currentNow = now();
      const windows = [
        ...scopedProviderUsageSnapshots(
          await loadProviderUsageState(scope, providerUsagePersistenceKey(scope)),
          scope,
          currentNow
        ),
        ...userProviderUsageSnapshots(
          await loadProviderUsageState(scope, providerUserUsagePersistenceKey(scope)),
          scope,
          currentNow
        ),
        ...teamProviderUsageSnapshots(
          await loadProviderUsageState(scope, providerTeamUsagePersistenceKey(scope)),
          scope,
          currentNow
        ),
        ...organizationProviderUsageSnapshots(
          await loadProviderUsageState(scope, providerOrganizationUsagePersistenceKey(scope)),
          scope,
          currentNow
        )
      ];
      return {
        generatedAt: new Date(currentNow).toISOString(),
        windows
      };
    }
  };
}

export function createInMemoryPlatformAgentProviderUsageLedger(
  now: () => number = () => Date.now(),
  options: PlatformAgentProviderUsageLedgerOptions = {}
): PlatformAgentProviderUsageLedger {
  const requestWindows = new Map<string, WindowEvent[]>();
  const tokenWindows = new Map<string, WindowEvent[]>();
  const costWindows = new Map<string, WindowEvent[]>();
  const costDayWindows = new Map<string, WindowEvent[]>();
  const costMonthWindows = new Map<string, WindowEvent[]>();
  const userCostDayWindows = new Map<string, WindowEvent[]>();
  const userCostMonthWindows = new Map<string, WindowEvent[]>();
  const teamCostDayWindows = new Map<string, WindowEvent[]>();
  const teamCostMonthWindows = new Map<string, WindowEvent[]>();
  const organizationCostDayWindows = new Map<string, WindowEvent[]>();
  const organizationCostMonthWindows = new Map<string, WindowEvent[]>();
  const activeRequests = new Map<string, WindowEvent[]>();
  const alertWindowsByScope = new Map<string, Record<string, string>>();

  return {
    async reserveProviderCall(scope) {
      const key = providerUsageKey(scope);
      const currentNow = now();
      const currentActive = pruneWindow(activeRequests.get(key) ?? [], currentNow);
      const concurrentRequests = positiveInteger(scope.rateLimits?.concurrentRequests);
      if (concurrentRequests !== undefined && currentActive.length >= concurrentRequests) {
        activeRequests.set(key, currentActive);
        return denied("concurrent_requests", currentActive.length, concurrentRequests, PROVIDER_USAGE_WINDOW_MS, currentActive, currentNow);
      }

      const requestsPerMinute = positiveInteger(scope.rateLimits?.requestsPerMinute);
      if (requestsPerMinute !== undefined) {
        const current = pruneWindow(requestWindows.get(key) ?? [], currentNow);
        if (current.length >= requestsPerMinute) {
          requestWindows.set(key, current);
          return denied("requests_per_minute", current.length, requestsPerMinute, PROVIDER_USAGE_WINDOW_MS, current, currentNow);
        }
        current.push({ at: currentNow, value: 1 });
        requestWindows.set(key, current);
      }

      currentActive.push({ at: currentNow, value: 1 });
      activeRequests.set(key, currentActive);
      return { allowed: true };
    },

    async recordProviderUsage(scope) {
      const missingScope = missingProviderUsageScopeDecision(scope);
      if (missingScope) return missingScope;
      const tokensPerMinute = positiveInteger(scope.rateLimits?.tokensPerMinute);
      const costPerHour = positiveNumber(scope.rateLimits?.estimatedCostUsdPerHour);
      const costPerDay = positiveNumber(scope.rateLimits?.estimatedCostUsdPerDay);
      const costPerMonth = positiveNumber(scope.rateLimits?.estimatedCostUsdPerMonth);
      const userCostPerDay = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerDay);
      const userCostPerMonth = positiveNumber(scope.rateLimits?.userEstimatedCostUsdPerMonth);
      const teamCostPerDay = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerDay);
      const teamCostPerMonth = positiveNumber(scope.rateLimits?.teamEstimatedCostUsdPerMonth);
      const organizationCostPerDay = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerDay);
      const organizationCostPerMonth = positiveNumber(scope.rateLimits?.organizationEstimatedCostUsdPerMonth);
      if (
        tokensPerMinute === undefined &&
        costPerHour === undefined &&
        costPerDay === undefined &&
        costPerMonth === undefined &&
        userCostPerDay === undefined &&
        userCostPerMonth === undefined &&
        teamCostPerDay === undefined &&
        teamCostPerMonth === undefined &&
        organizationCostPerDay === undefined &&
        organizationCostPerMonth === undefined
      ) return { allowed: true };
      const key = providerUsageKey(scope);
      const userKey = providerUserUsageKey(scope);
      const teamKey = providerTeamUsageKey(scope);
      const organizationKey = providerOrganizationUsageKey(scope);
      const currentNow = now();
      let lastAllowedDecision: PlatformAgentProviderUsageDecision | undefined;
      if (tokensPerMinute !== undefined) {
        const tokens = Math.max(0, Math.trunc(Number(scope.usage?.totalTokens ?? 0)));
        const current = pruneWindow(tokenWindows.get(key) ?? [], currentNow);
        if (tokens > 0) {
          current.push({ at: currentNow, value: tokens });
        }
        tokenWindows.set(key, current);
        const total = current.reduce((sum, event) => sum + event.value, 0);
        if (total > tokensPerMinute) {
          return denied("tokens_per_minute", total, tokensPerMinute, PROVIDER_USAGE_WINDOW_MS, current, currentNow);
        }
        lastAllowedDecision = usageDecision(true, "tokens_per_minute", total, tokensPerMinute, PROVIDER_USAGE_WINDOW_MS, current, currentNow);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `agent:${key}`, lastAllowedDecision, options)) {
          await publishProviderUsageAlert(scope, lastAllowedDecision, currentNow, options);
        }
      }

      const estimatedCost = Math.max(0, Number(scope.cost?.estimatedUsd ?? 0));
      if (costPerHour !== undefined) {
        const result = recordCostWindow(costWindows.get(key) ?? [], currentNow, estimatedCost, costPerHour, PROVIDER_USAGE_COST_HOUR_WINDOW_MS, "estimated_cost_per_hour");
        costWindows.set(key, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `agent:${key}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (costPerDay !== undefined) {
        const result = recordCostWindow(costDayWindows.get(key) ?? [], currentNow, estimatedCost, costPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "estimated_cost_per_day");
        costDayWindows.set(key, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `agent:${key}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (costPerMonth !== undefined) {
        const result = recordCostWindow(costMonthWindows.get(key) ?? [], currentNow, estimatedCost, costPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "estimated_cost_per_month");
        costMonthWindows.set(key, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `agent:${key}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (userCostPerDay !== undefined && scope.userId) {
        const result = recordCostWindow(userCostDayWindows.get(userKey) ?? [], currentNow, estimatedCost, userCostPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "user_estimated_cost_per_day");
        userCostDayWindows.set(userKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `user:${userKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (userCostPerMonth !== undefined && scope.userId) {
        const result = recordCostWindow(userCostMonthWindows.get(userKey) ?? [], currentNow, estimatedCost, userCostPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "user_estimated_cost_per_month");
        userCostMonthWindows.set(userKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `user:${userKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (teamCostPerDay !== undefined && scope.teamId) {
        const result = recordCostWindow(teamCostDayWindows.get(teamKey) ?? [], currentNow, estimatedCost, teamCostPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "team_estimated_cost_per_day");
        teamCostDayWindows.set(teamKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `team:${teamKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (teamCostPerMonth !== undefined && scope.teamId) {
        const result = recordCostWindow(teamCostMonthWindows.get(teamKey) ?? [], currentNow, estimatedCost, teamCostPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "team_estimated_cost_per_month");
        teamCostMonthWindows.set(teamKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `team:${teamKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (organizationCostPerDay !== undefined) {
        const result = recordCostWindow(organizationCostDayWindows.get(organizationKey) ?? [], currentNow, estimatedCost, organizationCostPerDay, PROVIDER_USAGE_COST_DAY_WINDOW_MS, "organization_estimated_cost_per_day");
        organizationCostDayWindows.set(organizationKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `organization:${organizationKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      if (organizationCostPerMonth !== undefined) {
        const result = recordCostWindow(organizationCostMonthWindows.get(organizationKey) ?? [], currentNow, estimatedCost, organizationCostPerMonth, PROVIDER_USAGE_COST_MONTH_WINDOW_MS, "organization_estimated_cost_per_month");
        organizationCostMonthWindows.set(organizationKey, result.events);
        if (claimScopedProviderUsageAlert(alertWindowsByScope, `organization:${organizationKey}`, result.decision, options)) {
          await publishProviderUsageAlert(scope, result.decision, currentNow, options);
        }
        if (!result.decision.allowed) return result.decision;
        lastAllowedDecision = result.decision;
      }
      return lastAllowedDecision ?? { allowed: true };
    },

    async releaseProviderCall(scope) {
      const key = providerUsageKey(scope);
      const currentActive = pruneWindow(activeRequests.get(key) ?? [], now());
      currentActive.shift();
      if (!currentActive.length) {
        activeRequests.delete(key);
      } else {
        activeRequests.set(key, currentActive);
      }
    },

    async getProviderUsageSnapshot(scope) {
      const key = providerUsageKey(scope);
      const userKey = providerUserUsageKey(scope);
      const teamKey = providerTeamUsageKey(scope);
      const organizationKey = providerOrganizationUsageKey(scope);
      const currentNow = now();
      const windows = [
        ...scopedProviderUsageSnapshots(normalizedState({
          requestWindow: requestWindows.get(key),
          tokenWindow: tokenWindows.get(key),
          costWindow: costWindows.get(key),
          costDayWindow: costDayWindows.get(key),
          costMonthWindow: costMonthWindows.get(key),
          activeWindow: activeRequests.get(key)
        }), scope, currentNow),
        ...userProviderUsageSnapshots(normalizedState({
          costDayWindow: userCostDayWindows.get(userKey),
          costMonthWindow: userCostMonthWindows.get(userKey)
        }), scope, currentNow),
        ...teamProviderUsageSnapshots(normalizedState({
          costDayWindow: teamCostDayWindows.get(teamKey),
          costMonthWindow: teamCostMonthWindows.get(teamKey)
        }), scope, currentNow),
        ...organizationProviderUsageSnapshots(normalizedState({
          costDayWindow: organizationCostDayWindows.get(organizationKey),
          costMonthWindow: organizationCostMonthWindows.get(organizationKey)
        }), scope, currentNow)
      ];
      return {
        generatedAt: new Date(currentNow).toISOString(),
        windows
      };
    }
  };
}
