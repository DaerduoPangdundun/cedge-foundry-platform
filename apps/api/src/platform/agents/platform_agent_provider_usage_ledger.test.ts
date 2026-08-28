import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createInMemoryPlatformAgentProviderUsageLedger,
  createPlatformAgentPersistenceProviderUsageLedger
} from "./platform_agent_provider_usage_ledger.js";
import { providerLedgerRateLimitExceededError } from "./platform_agent_runtime_limits.js";
import type {
  PlatformAgentProviderUsageAlert,
  PlatformAgentProviderUsageScope
} from "./platform_agent_contract.js";
import type {
  PlatformAgentProviderUsageState,
  PlatformAgentProviderUsageStateMutation
} from "./platform_agent_persistence.js";

function scope(overrides: Partial<PlatformAgentProviderUsageScope> = {}): PlatformAgentProviderUsageScope {
  return {
    organizationId: "org-agent-provider-ledger-test",
    spaceId: "space-agent-provider-ledger-test",
    namespace: "agent-provider-ledger-test",
    projectId: "demo-manufacturing-ops",
    resourceId: "runtime-agent-resource-1",
    resourceType: "runtime-agent",
    agentId: "agent-1",
    provider: "openai-compatible",
    model: "registered-chat-model",
    rateLimits: {
      requestsPerMinute: 1,
      tokensPerMinute: 20,
      concurrentRequests: 1
    },
    ...overrides
  };
}

function memoryAgentProviderUsagePersistence() {
  const values = new Map<string, PlatformAgentProviderUsageState>();
  const locks: string[] = [];
  const tenantScopes: Array<{ organizationId?: string; spaceId?: string }> = [];
  const keyString = (namespace: string, key: string): string => `${namespace}:${key}`;
  return {
    values,
    locks,
    persistence: {
      async loadAgentProviderUsageState(namespace: string, key: string, tenantScope: { organizationId?: string; spaceId?: string }): Promise<PlatformAgentProviderUsageState | null> {
        tenantScopes.push(tenantScope);
        return values.get(keyString(namespace, key)) ?? null;
      },
      async withAgentProviderUsageState<T>(
        namespace: string,
        key: string,
        task: (state: PlatformAgentProviderUsageState | null) => Promise<PlatformAgentProviderUsageStateMutation<T>>,
        tenantScope: { organizationId?: string; spaceId?: string }
      ): Promise<T> {
        tenantScopes.push(tenantScope);
        locks.push(keyString(namespace, key));
        const mutation = await task(values.get(keyString(namespace, key)) ?? null);
        values.set(keyString(namespace, key), mutation.state);
        return mutation.result;
      }
    },
    tenantScopes
  };
}

describe("platform agent provider usage ledger", () => {
  it("isolates in-memory usage windows by organization and space", async () => {
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => 1_000);
    const tenantA = scope({
      organizationId: "org-one",
      spaceId: "space-a",
      rateLimits: { requestsPerMinute: 1 }
    });
    const tenantB = scope({
      organizationId: "org-one",
      spaceId: "space-b",
      rateLimits: { requestsPerMinute: 1 }
    });

    assert.equal((await ledger.reserveProviderCall(tenantA)).allowed, true);
    assert.equal((await ledger.reserveProviderCall(tenantA)).allowed, false);
    assert.equal((await ledger.reserveProviderCall(tenantB)).allowed, true);
  });

  it("shares request windows through dedicated agent persistence locks", async () => {
    const store = memoryAgentProviderUsagePersistence();
    const firstLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence);
    const secondLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence);

    const providerScope = scope({ rateLimits: { requestsPerMinute: 1 } });
    assert.equal((await firstLedger.reserveProviderCall(providerScope)).allowed, true);
    const denied = await secondLedger.reserveProviderCall(providerScope);

    assert.equal(denied.allowed, false);
    assert.equal(denied.reason, "requests_per_minute");
    assert.equal(store.locks.length, 2);
    assert.equal(store.tenantScopes[0]?.organizationId, providerScope.organizationId);
    assert.equal(store.tenantScopes[0]?.spaceId, providerScope.spaceId);
    assert.equal(Array.from(store.values.keys()).some((key) => key.includes("provider-usage:")), true);
  });

  it("fails closed before persistence when scoped budgets omit their billing principal", async () => {
    const store = memoryAgentProviderUsagePersistence();
    const ledgers = [
      createInMemoryPlatformAgentProviderUsageLedger(),
      createPlatformAgentPersistenceProviderUsageLedger(store.persistence)
    ];
    for (const ledger of ledgers) {
      assert.deepEqual(await ledger.recordProviderUsage(scope({
        userId: undefined,
        rateLimits: { userEstimatedCostUsdPerDay: 1 }
      })), { allowed: false, reason: "user_scope_required" });
      assert.deepEqual(await ledger.recordProviderUsage(scope({
        teamId: undefined,
        rateLimits: { teamEstimatedCostUsdPerMonth: 1 }
      })), { allowed: false, reason: "team_scope_required" });
    }
    assert.equal(store.values.size, 0);
    assert.equal(store.locks.length, 0);
    const error = providerLedgerRateLimitExceededError({ allowed: false, reason: "user_scope_required" });
    assert.equal(error.name, "AgentRuntimeProviderUsageScopeError");
    assert.match(error.message, /requires userId/);
  });

  it("enforces token windows and prunes expired persistence entries", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const ledger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const providerScope = scope({ rateLimits: { tokensPerMinute: 20 } });

    assert.equal((await ledger.recordProviderUsage({ ...providerScope, usage: { totalTokens: 12 } })).allowed, true);
    const denied = await ledger.recordProviderUsage({ ...providerScope, usage: { totalTokens: 10 } });
    assert.equal(denied.allowed, false);
    assert.equal(denied.reason, "tokens_per_minute");

    now += 61_000;
    const allowed = await ledger.recordProviderUsage({ ...providerScope, usage: { totalTokens: 10 } });
    assert.equal(allowed.allowed, true);
  });

  it("enforces shared estimated cost windows through dedicated agent persistence", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const firstLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const secondLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const providerScope = scope({
      rateLimits: {
        estimatedCostUsdPerHour: 0.05
      }
    });

    assert.equal((await firstLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.03,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    const denied = await secondLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.03,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    });

    assert.equal(denied.allowed, false);
    assert.equal(denied.reason, "estimated_cost_per_hour");
    assert.equal(denied.windowSeconds, 3600);

    now += 3_601_000;
    assert.equal((await secondLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.03,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
  });

  it("enforces shared daily and monthly estimated cost windows through dedicated agent persistence", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const ledger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const dailyScope = scope({
      rateLimits: {
        estimatedCostUsdPerDay: 0.05
      }
    });
    const monthlyScope = scope({
      model: "registered-chat-model-monthly",
      rateLimits: {
        estimatedCostUsdPerMonth: 0.05
      }
    });
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await ledger.recordProviderUsage({ ...dailyScope, cost })).allowed, true);
    const dailyDenied = await ledger.recordProviderUsage({ ...dailyScope, cost });
    assert.equal(dailyDenied.reason, "estimated_cost_per_day");
    assert.equal(dailyDenied.windowSeconds, 86400);
    assert.equal(dailyDenied.resetAt, "1970-01-02T00:00:01.000Z");
    assert.equal(dailyDenied.resetInSeconds, 86400);
    assert.equal(dailyDenied.usageRatio, 1.2);

    now += 86_401_000;
    assert.equal((await ledger.recordProviderUsage({ ...dailyScope, cost })).allowed, true);

    now = 1_000;
    assert.equal((await ledger.recordProviderUsage({ ...monthlyScope, cost })).allowed, true);
    const monthlyDenied = await ledger.recordProviderUsage({ ...monthlyScope, cost });
    assert.equal(monthlyDenied.reason, "estimated_cost_per_month");
    assert.equal(monthlyDenied.windowSeconds, 2592000);
    assert.equal(monthlyDenied.resetAt, "1970-01-31T00:00:01.000Z");
    assert.equal(monthlyDenied.resetInSeconds, 2592000);

    now += 2_592_001_000;
    assert.equal((await ledger.recordProviderUsage({ ...monthlyScope, cost })).allowed, true);
  });

  it("publishes provider usage budget alerts when usage crosses the configured threshold", async () => {
    const alerts: PlatformAgentProviderUsageAlert[] = [];
    let now = 1_000;
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => now, {
      alertThresholdRatio: 0.75,
      alertPublisher: {
        publish(alert) {
          alerts.push(alert);
        }
      }
    });
    const providerScope = scope({
      runId: "run-1",
      userId: "user-alice",
      teamId: "team-blue",
      rateLimits: {
        estimatedCostUsdPerDay: 0.1
      }
    });

    const decision = await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    });

    assert.equal(decision.allowed, true);
    assert.equal(decision.reason, "estimated_cost_per_day");
    assert.ok(Math.abs((decision.usageRatio ?? 0) - 0.8) < 1e-9);
    assert.equal(decision.resetAt, "1970-01-02T00:00:01.000Z");
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0]?.reason, "estimated_cost_per_day");
    assert.equal(alerts[0]?.used, 0.08);
    assert.equal(alerts[0]?.limit, 0.1);
    assert.ok(Math.abs((alerts[0]?.usageRatio ?? 0) - 0.8) < 1e-9);
    assert.equal(alerts[0]?.resetAt, "1970-01-02T00:00:01.000Z");
    assert.equal(alerts[0]?.scope.runId, "run-1");
    assert.equal(alerts[0]?.scope.userId, "user-alice");
    assert.equal(alerts[0]?.scope.teamId, "team-blue");

    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.005,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal(alerts.length, 1);

    now += 86_401_000;
    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal(alerts.length, 2);
    assert.equal(alerts[1]?.resetAt, "1970-01-03T00:00:02.000Z");
  });

  it("isolates in-memory provider usage alert deduplication by agent scope", async () => {
    const alerts: PlatformAgentProviderUsageAlert[] = [];
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => 1_000, {
      alertThresholdRatio: 0.75,
      alertPublisher: {
        publish(alert) {
          alerts.push(alert);
        }
      }
    });
    const rateLimits = { estimatedCostUsdPerDay: 0.1 };
    const cost = {
      estimatedUsd: 0.08,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await ledger.recordProviderUsage({
      ...scope({ agentId: "agent-1", resourceId: "runtime-agent-resource-1", rateLimits }),
      cost
    })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...scope({ agentId: "agent-2", resourceId: "runtime-agent-resource-2", rateLimits }),
      cost
    })).allowed, true);

    assert.deepEqual(alerts.map((alert) => alert.scope.agentId), ["agent-1", "agent-2"]);
  });

  it("deduplicates persistence-backed provider usage alerts across ledger instances", async () => {
    const store = memoryAgentProviderUsagePersistence();
    const alerts: PlatformAgentProviderUsageAlert[] = [];
    let now = 1_000;
    const options = {
      alertThresholdRatio: 0.75,
      alertPublisher: {
        publish(alert: PlatformAgentProviderUsageAlert) {
          alerts.push(alert);
        }
      }
    };
    const firstLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now, options);
    const secondLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now, options);
    const providerScope = scope({
      rateLimits: {
        estimatedCostUsdPerDay: 0.1
      }
    });

    assert.equal((await firstLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal((await secondLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.005,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal(alerts.length, 1);

    now += 86_401_000;
    assert.equal((await secondLedger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal(alerts.length, 2);
    assert.equal(Array.from(store.values.values()).some((value) =>
      typeof value === "object" &&
      value !== null &&
      "alertWindow" in value
    ), true);
  });

  it("returns persistence-backed provider usage snapshots without consuming budget", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const ledger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const providerScope = scope({
      organizationId: "foundry-org",
      userId: "user-alice",
      teamId: "team-blue",
      rateLimits: {
        requestsPerMinute: 2,
        tokensPerMinute: 100,
        concurrentRequests: 2,
        estimatedCostUsdPerDay: 0.1,
        userEstimatedCostUsdPerDay: 0.2,
        teamEstimatedCostUsdPerMonth: 0.3,
        organizationEstimatedCostUsdPerDay: 0.4
      }
    });

    assert.equal((await ledger.reserveProviderCall(providerScope)).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      usage: { totalTokens: 40 },
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);

    const snapshot = await ledger.getProviderUsageSnapshot?.(providerScope);
    assert.equal(snapshot?.generatedAt, "1970-01-01T00:00:01.000Z");
    const windows = new Map(snapshot?.windows.map((window) => [window.reason, window]));

    assert.equal(windows.get("requests_per_minute")?.used, 1);
    assert.equal(windows.get("requests_per_minute")?.limit, 2);
    assert.equal(windows.get("requests_per_minute")?.resetAt, "1970-01-01T00:01:01.000Z");
    assert.equal(windows.get("tokens_per_minute")?.used, 40);
    assert.equal(windows.get("tokens_per_minute")?.usageRatio, 0.4);
    assert.equal(windows.get("concurrent_requests")?.used, 1);
    assert.equal(windows.get("estimated_cost_per_day")?.used, 0.08);
    assert.ok(Math.abs((windows.get("user_estimated_cost_per_day")?.usageRatio ?? 0) - 0.4) < 1e-9);
    assert.ok(Math.abs((windows.get("team_estimated_cost_per_month")?.usageRatio ?? 0) - (0.08 / 0.3)) < 1e-9);
    assert.ok(Math.abs((windows.get("organization_estimated_cost_per_day")?.usageRatio ?? 0) - 0.2) < 1e-9);

    await ledger.releaseProviderCall?.(providerScope);
    const releasedSnapshot = await ledger.getProviderUsageSnapshot?.(providerScope);
    const releasedWindows = new Map(releasedSnapshot?.windows.map((window) => [window.reason, window]));
    assert.equal(releasedWindows.get("concurrent_requests")?.used, 0);
    assert.equal(releasedWindows.get("requests_per_minute")?.used, 1);
  });

  it("returns in-memory provider usage snapshots with pruned short windows", async () => {
    let now = 1_000;
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => now);
    const providerScope = scope({
      rateLimits: {
        requestsPerMinute: 2,
        tokensPerMinute: 100,
        estimatedCostUsdPerDay: 0.1
      }
    });

    assert.equal((await ledger.reserveProviderCall(providerScope)).allowed, true);
    await ledger.releaseProviderCall?.(providerScope);
    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      usage: { totalTokens: 40 },
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);

    now += 61_000;
    const snapshot = await ledger.getProviderUsageSnapshot?.(providerScope);
    const windows = new Map(snapshot?.windows.map((window) => [window.reason, window]));

    assert.equal(windows.get("requests_per_minute")?.used, 0);
    assert.equal(windows.get("requests_per_minute")?.resetAt, undefined);
    assert.equal(windows.get("tokens_per_minute")?.used, 0);
    assert.equal(windows.get("estimated_cost_per_day")?.used, 0.08);
    assert.equal(windows.get("estimated_cost_per_day")?.resetAt, "1970-01-02T00:00:01.000Z");
  });

  it("enforces organization estimated cost windows across project resources through dedicated agent persistence", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const firstLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const secondLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const dailyRateLimits = {
      organizationEstimatedCostUsdPerDay: 0.05
    };
    const monthlyRateLimits = {
      organizationEstimatedCostUsdPerMonth: 0.08
    };
    const firstScope = scope({
      projectId: "project-a",
      resourceId: "agent-a",
      organizationId: "foundry-org",
      rateLimits: dailyRateLimits
    });
    const secondScope = scope({
      projectId: "project-b",
      resourceId: "agent-b",
      organizationId: "foundry-org",
      rateLimits: dailyRateLimits
    });
    const monthlyFirstScope = scope({
      projectId: "project-a",
      resourceId: "agent-a",
      organizationId: "foundry-org",
      model: "registered-chat-model-monthly-org",
      rateLimits: monthlyRateLimits
    });
    const monthlySecondScope = scope({
      projectId: "project-b",
      resourceId: "agent-b",
      organizationId: "foundry-org",
      model: "registered-chat-model-monthly-org",
      rateLimits: monthlyRateLimits
    });
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await firstLedger.recordProviderUsage({ ...firstScope, cost })).allowed, true);
    const dailyDenied = await secondLedger.recordProviderUsage({ ...secondScope, cost });
    assert.equal(dailyDenied.reason, "organization_estimated_cost_per_day");
    assert.equal(dailyDenied.windowSeconds, 86400);
    assert.equal(Array.from(store.values.keys()).some((key) => key.includes("provider-usage-organization:")), true);

    now += 86_401_000;
    assert.equal((await secondLedger.recordProviderUsage({ ...secondScope, cost })).allowed, true);
    assert.equal((await firstLedger.recordProviderUsage({ ...monthlyFirstScope, cost })).allowed, true);
    assert.equal((await secondLedger.recordProviderUsage({ ...monthlySecondScope, cost })).allowed, true);
    const monthlyDenied = await firstLedger.recordProviderUsage({ ...monthlyFirstScope, cost });
    assert.equal(monthlyDenied.reason, "organization_estimated_cost_per_month");
    assert.equal(monthlyDenied.windowSeconds, 2592000);
  });

  it("enforces user and team estimated cost windows across project resources through dedicated agent persistence", async () => {
    const store = memoryAgentProviderUsagePersistence();
    let now = 1_000;
    const firstLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const secondLedger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence, () => now);
    const userRateLimits = {
      userEstimatedCostUsdPerDay: 0.05
    };
    const teamRateLimits = {
      teamEstimatedCostUsdPerMonth: 0.08
    };
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await firstLedger.recordProviderUsage({
      ...scope({
        projectId: "project-a",
        resourceId: "agent-a",
        userId: "user-alice",
        rateLimits: userRateLimits
      }),
      cost
    })).allowed, true);
    const userDenied = await secondLedger.recordProviderUsage({
      ...scope({
        projectId: "project-b",
        resourceId: "agent-b",
        userId: "user-alice",
        rateLimits: userRateLimits
      }),
      cost
    });
    assert.equal(userDenied.reason, "user_estimated_cost_per_day");
    assert.equal(userDenied.windowSeconds, 86400);
    assert.equal(Array.from(store.values.keys()).some((key) => key.includes("provider-usage-user:")), true);

    now += 86_401_000;
    assert.equal((await secondLedger.recordProviderUsage({
      ...scope({
        projectId: "project-b",
        resourceId: "agent-b",
        userId: "user-alice",
        rateLimits: userRateLimits
      }),
      cost
    })).allowed, true);

    now = 1_000;
    assert.equal((await firstLedger.recordProviderUsage({
      ...scope({
        projectId: "project-a",
        resourceId: "agent-a",
        teamId: "team-blue",
        model: "registered-chat-model-team",
        rateLimits: teamRateLimits
      }),
      cost
    })).allowed, true);
    assert.equal((await secondLedger.recordProviderUsage({
      ...scope({
        projectId: "project-b",
        resourceId: "agent-b",
        teamId: "team-blue",
        model: "registered-chat-model-team",
        rateLimits: teamRateLimits
      }),
      cost
    })).allowed, true);
    const teamDenied = await firstLedger.recordProviderUsage({
      ...scope({
        projectId: "project-c",
        resourceId: "agent-c",
        teamId: "team-blue",
        model: "registered-chat-model-team",
        rateLimits: teamRateLimits
      }),
      cost
    });
    assert.equal(teamDenied.reason, "team_estimated_cost_per_month");
    assert.equal(teamDenied.windowSeconds, 2592000);
    assert.equal(Array.from(store.values.keys()).some((key) => key.includes("provider-usage-team:")), true);
  });

  it("releases persistence-backed concurrent reservations", async () => {
    const store = memoryAgentProviderUsagePersistence();
    const ledger = createPlatformAgentPersistenceProviderUsageLedger(store.persistence);
    const providerScope = scope({ rateLimits: { concurrentRequests: 1 } });

    assert.equal((await ledger.reserveProviderCall(providerScope)).allowed, true);
    assert.equal((await ledger.reserveProviderCall(providerScope)).reason, "concurrent_requests");
    await ledger.releaseProviderCall?.(providerScope);
    assert.equal((await ledger.reserveProviderCall(providerScope)).allowed, true);
  });

  it("keeps in-memory ledger behavior for no-persistence services", async () => {
    const ledger = createInMemoryPlatformAgentProviderUsageLedger();
    const providerScope = scope({ rateLimits: { requestsPerMinute: 1 } });

    assert.equal((await ledger.reserveProviderCall(providerScope)).allowed, true);
    await ledger.releaseProviderCall?.(providerScope);
    const denied = await ledger.reserveProviderCall(providerScope);
    assert.equal(denied.allowed, false);
    assert.equal(denied.reason, "requests_per_minute");
  });

  it("keeps in-memory estimated cost windows for no-persistence services", async () => {
    let now = 1_000;
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => now);
    const providerScope = scope({
      rateLimits: {
        estimatedCostUsdPerHour: 0.05
      }
    });

    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.02,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.04,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).reason, "estimated_cost_per_hour");

    now += 3_601_000;
    assert.equal((await ledger.recordProviderUsage({
      ...providerScope,
      cost: {
        estimatedUsd: 0.04,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    })).allowed, true);
  });

  it("keeps in-memory daily estimated cost windows for no-persistence services", async () => {
    let now = 1_000;
    const ledger = createInMemoryPlatformAgentProviderUsageLedger(() => now);
    const providerScope = scope({
      rateLimits: {
        estimatedCostUsdPerDay: 0.05
      }
    });
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await ledger.recordProviderUsage({ ...providerScope, cost })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({ ...providerScope, cost })).reason, "estimated_cost_per_day");

    now += 86_401_000;
    assert.equal((await ledger.recordProviderUsage({ ...providerScope, cost })).allowed, true);
  });

  it("keeps in-memory organization estimated cost windows across projects", async () => {
    const ledger = createInMemoryPlatformAgentProviderUsageLedger();
    const rateLimits = {
      organizationEstimatedCostUsdPerDay: 0.05
    };
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await ledger.recordProviderUsage({
      ...scope({ projectId: "project-a", resourceId: "agent-a", organizationId: "foundry-org", rateLimits }),
      cost
    })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...scope({ projectId: "project-b", resourceId: "agent-b", organizationId: "foundry-org", rateLimits }),
      cost
    })).reason, "organization_estimated_cost_per_day");
  });

  it("keeps in-memory user and team estimated cost windows across projects", async () => {
    const ledger = createInMemoryPlatformAgentProviderUsageLedger();
    const cost = {
      estimatedUsd: 0.03,
      currency: "USD" as const,
      pricingUnit: "per_million_tokens" as const
    };

    assert.equal((await ledger.recordProviderUsage({
      ...scope({
        projectId: "project-a",
        resourceId: "agent-a",
        userId: "user-bob",
        rateLimits: { userEstimatedCostUsdPerDay: 0.05 }
      }),
      cost
    })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...scope({
        projectId: "project-b",
        resourceId: "agent-b",
        userId: "user-bob",
        rateLimits: { userEstimatedCostUsdPerDay: 0.05 }
      }),
      cost
    })).reason, "user_estimated_cost_per_day");

    assert.equal((await ledger.recordProviderUsage({
      ...scope({
        projectId: "project-a",
        resourceId: "agent-a",
        teamId: "team-red",
        model: "registered-chat-model-team-memory",
        rateLimits: { teamEstimatedCostUsdPerDay: 0.05 }
      }),
      cost
    })).allowed, true);
    assert.equal((await ledger.recordProviderUsage({
      ...scope({
        projectId: "project-b",
        resourceId: "agent-b",
        teamId: "team-red",
        model: "registered-chat-model-team-memory",
        rateLimits: { teamEstimatedCostUsdPerDay: 0.05 }
      }),
      cost
    })).reason, "team_estimated_cost_per_day");
  });
});
