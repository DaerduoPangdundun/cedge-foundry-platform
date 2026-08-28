import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentProviderUsageWindowSnapshot
} from "#shared/agents";
import {
  platformAgentProviderUsageAlertSummary,
  platformAgentProviderUsagePressure
} from "./platform_agent_provider_usage_diagnostics.js";

describe("platform agent provider usage diagnostics", () => {
  it("classifies empty provider usage pressure as idle", () => {
    assert.deepEqual(platformAgentProviderUsagePressure([]), {
      status: "idle",
      reasons: [],
      windowCount: 0,
      maxUsageRatio: 0,
      warningWindows: 0,
      criticalWindows: 0,
      overLimitWindows: 0
    });
  });

  it("classifies near-threshold usage windows with stable limiting metadata", () => {
    const windows: PlatformAgentProviderUsageWindowSnapshot[] = [{
      reason: "estimated_cost_per_day",
      used: 0.08,
      limit: 0.1,
      usageRatio: 0.8 - 5e-10,
      windowSeconds: 86400,
      resetAt: "2026-06-16T00:00:00.000Z",
      resetInSeconds: 3600
    }, {
      reason: "estimated_cost_per_day",
      used: 0.04,
      limit: 0.1,
      usageRatio: 0.4,
      windowSeconds: 86400
    }];

    assert.deepEqual(platformAgentProviderUsagePressure(windows), {
      status: "warning",
      reasons: ["estimated_cost_per_day"],
      windowCount: 2,
      maxUsageRatio: 0.8 - 5e-10,
      warningWindows: 1,
      criticalWindows: 0,
      overLimitWindows: 0,
      limitingReason: "estimated_cost_per_day",
      limitingResetAt: "2026-06-16T00:00:00.000Z",
      limitingResetInSeconds: 3600
    });
  });

  it("classifies over-limit provider usage windows as critical", () => {
    const windows: PlatformAgentProviderUsageWindowSnapshot[] = [{
      reason: "requests_per_minute",
      used: 10,
      limit: 10,
      usageRatio: 1,
      windowSeconds: 60
    }, {
      reason: "tokens_per_minute",
      used: 105,
      limit: 100,
      usageRatio: 1.05,
      windowSeconds: 60,
      resetAt: "2026-06-16T00:01:00.000Z"
    }];

    assert.deepEqual(platformAgentProviderUsagePressure(windows), {
      status: "critical",
      reasons: ["requests_per_minute", "tokens_per_minute"],
      windowCount: 2,
      maxUsageRatio: 1.05,
      warningWindows: 0,
      criticalWindows: 2,
      overLimitWindows: 1,
      limitingReason: "tokens_per_minute",
      limitingResetAt: "2026-06-16T00:01:00.000Z"
    });
  });

  it("classifies provider usage alert summaries without duplicating reasons", () => {
    const alerts: PlatformAgentProviderUsageAlertRecord[] = [
      alertRecord("alert-one", "estimated_cost_per_day", 0.85),
      alertRecord("alert-two", "estimated_cost_per_day", 1.2, "2026-06-16T00:00:00.000Z"),
      alertRecord("alert-three", "tokens_per_minute", 1)
    ];

    assert.deepEqual(platformAgentProviderUsageAlertSummary(alerts), {
      status: "critical",
      reasons: ["estimated_cost_per_day", "tokens_per_minute"],
      alertCount: 3,
      maxUsageRatio: 1.2,
      warningAlerts: 1,
      criticalAlerts: 2,
      overLimitAlerts: 1,
      limitingReason: "estimated_cost_per_day",
      limitingResetAt: "2026-06-16T00:00:00.000Z",
      limitingAlertId: "alert-two"
    });
  });

  it("classifies empty provider usage alert summaries as idle", () => {
    assert.deepEqual(platformAgentProviderUsageAlertSummary([]), {
      status: "idle",
      reasons: [],
      alertCount: 0,
      maxUsageRatio: 0,
      warningAlerts: 0,
      criticalAlerts: 0,
      overLimitAlerts: 0
    });
  });
});

function alertRecord(
  alertId: string,
  reason: PlatformAgentProviderUsageAlertRecord["reason"],
  usageRatio: number,
  resetAt?: string
): PlatformAgentProviderUsageAlertRecord {
  return {
    alertId,
    generatedAt: "2026-06-16T00:00:00.000Z",
    reason,
    used: usageRatio,
    limit: 1,
    usageRatio,
    windowSeconds: 60,
    ...(resetAt ? { resetAt } : {}),
    namespace: "default",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    agentId: "agent-one",
    provider: "openai-compatible",
    model: "registered-chat-model"
  };
}
