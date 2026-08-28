import { describe, expect, it } from "vitest";
import type { WriteExecutionOutboxRecord } from "#shared/actions";
import {
  actionMonitoringRuleIssues,
  actionMonitoringSnapshot,
  evaluateActionMonitoringRule,
  newActionMonitoringRule
} from "./ActionTypeMonitoringModel";

describe("ActionTypeMonitoringModel", () => {
  it("calculates duration p95 and failures only inside the requested window", () => {
    const snapshot = actionMonitoringSnapshot([
      outbox("one", "executed", "2026-07-25T09:30:00.000Z", "2026-07-25T09:30:01.000Z"),
      outbox("two", "executed", "2026-07-25T09:40:00.000Z", "2026-07-25T09:40:03.000Z"),
      outbox("three", "failed", "2026-07-25T09:50:00.000Z", "2026-07-25T09:50:02.000Z"),
      outbox("old", "failed", "2026-07-25T07:00:00.000Z", "2026-07-25T07:00:09.000Z")
    ], 60, new Date("2026-07-25T10:00:00.000Z"));

    expect(snapshot.completedRuns).toBe(3);
    expect(snapshot.durationP95Ms).toBe(3_000);
    expect(snapshot.objectWriteFailures).toBe(1);
    expect(snapshot.postEffectFailedRuns).toBe(0);
    expect(snapshot.failures).toBe(1);
  });

  it("counts a failed post-write side effect as a degraded failed run", () => {
    const degraded = outbox(
      "degraded",
      "executed",
      "2026-07-25T09:50:00.000Z",
      "2026-07-25T09:50:02.000Z"
    );
    degraded.sideEffectExecutions = [{
      effectId: "notify-operator",
      effectKind: "notify",
      phase: "post_object_write",
      startedAt: "2026-07-25T09:50:02.000Z",
      completedAt: "2026-07-25T09:50:03.000Z",
      status: "failed",
      ok: false,
      dispatcherName: "notification-dispatcher",
      retryable: false,
      blockers: ["Recipient is unavailable."],
      warnings: [],
      failureVisibleToUser: false
    }];

    const snapshot = actionMonitoringSnapshot(
      [degraded],
      60,
      new Date("2026-07-25T10:00:00.000Z")
    );

    expect(snapshot.objectWriteFailures).toBe(0);
    expect(snapshot.postEffectFailedRuns).toBe(1);
    expect(snapshot.failures).toBe(1);
  });

  it("evaluates only enabled rules against measured evidence", () => {
    const records = [
      outbox("failed", "failed", "2026-07-25T09:50:00.000Z", "2026-07-25T09:50:02.000Z")
    ];
    expect(evaluateActionMonitoringRule({
      id: "failure",
      kind: "failures",
      windowMinutes: 60,
      thresholdCount: 1,
      severity: "critical",
      enabled: true
    }, records, new Date("2026-07-25T10:00:00.000Z")).triggered).toBe(true);
    expect(evaluateActionMonitoringRule({
      id: "duration",
      kind: "duration_p95",
      windowMinutes: 60,
      thresholdMs: 1_000,
      severity: "warning",
      enabled: false
    }, records, new Date("2026-07-25T10:00:00.000Z")).triggered).toBe(false);
  });

  it("creates unique defaults and rejects invalid governed rules", () => {
    const first = newActionMonitoringRule("failures", []);
    const second = newActionMonitoringRule("failures", [first]);
    expect(second.id).toBe("failures_2");
    if (first.kind !== "failures" || second.kind !== "failures") {
      throw new Error("Expected failure monitor defaults.");
    }
    expect(actionMonitoringRuleIssues([
      first,
      { ...second, id: first.id, thresholdCount: 0 }
    ])).toEqual([
      "Monitor rule ID 'failures' is duplicated.",
      "Monitor 'failures' requires a positive failure threshold."
    ]);
  });
});

function outbox(
  id: string,
  status: WriteExecutionOutboxRecord["status"],
  startedAt: string,
  executedAt: string
): WriteExecutionOutboxRecord {
  return {
    outboxId: id,
    proposalId: id,
    operation: "unknown",
    status,
    attempt: 1,
    maxAttempts: 3,
    createdAt: startedAt,
    updatedAt: executedAt,
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    executorExecution: {
      ok: status === "executed",
      executed: status === "executed",
      startedAt,
      executedAt,
      executorName: "test",
      operation: "unknown",
      mutationSubmitted: true,
      retryable: false,
      blockers: [],
      warnings: []
    }
  };
}
