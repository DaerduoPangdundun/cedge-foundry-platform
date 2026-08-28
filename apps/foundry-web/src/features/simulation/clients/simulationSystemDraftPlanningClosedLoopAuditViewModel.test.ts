import { describe, expect, it } from "vitest";
import type {
  SimulationSystemDraftPlanningClosedLoopAudit
} from "./simulationSystemDraftPlanningClosedLoopAudit";
import { viewModelForSimulationSystemDraftPlanningClosedLoopAudit } from "./simulationSystemDraftPlanningClosedLoopAuditViewModel";

describe("simulationSystemDraftPlanningClosedLoopAuditViewModel", () => {
  it("routes rejected audits to issue inspection", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopAudit({
      issueCount: 1,
      issues: ["current: closedLoop.timeline length must match stepCount"],
      status: "rejected"
    })).toEqual({
      allowMerge: false,
      counterChangeCount: 0,
      issueCount: 1,
      messages: ["current: closedLoop.timeline length must match stepCount"],
      policyStatus: undefined,
      primaryAction: "inspect_issues",
      severity: "none",
      status: "rejected",
      stopReasonChanged: false,
      summaryChangeCount: 0,
      surfaceChangeCount: 0,
      totalChangeCount: 0
    });
  });

  it("routes missing baselines to baseline capture", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopAudit({
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: ["simulation closed-loop baseline not supplied"],
        status: "pass"
      },
      status: "no_baseline"
    })).toMatchObject({
      allowMerge: true,
      messages: ["simulation closed-loop baseline not supplied"],
      policyStatus: "pass",
      primaryAction: "capture_baseline",
      severity: "none",
      status: "no_baseline"
    });
  });

  it("summarizes receipt drift for review", () => {
    const viewModel = viewModelForSimulationSystemDraftPlanningClosedLoopAudit(auditWithDrift());

    expect(viewModel).toEqual({
      allowMerge: true,
      counterChangeCount: 1,
      issueCount: 0,
      messages: [
        "1 simulation closed-loop counter changes",
        "1 simulation closed-loop summary changes",
        "stepCount changed: 2 -> 3",
        "resultSummary.committedTickCount changed: 1 -> 2"
      ],
      policyStatus: "warn",
      primaryAction: "review_receipt_changes",
      severity: "info",
      status: "accepted",
      stopReasonChanged: false,
      summaryChangeCount: 1,
      surfaceChangeCount: 0,
      totalChangeCount: 2
    });
  });
});

function auditWithDrift(): SimulationSystemDraftPlanningClosedLoopAudit {
  return {
    diff: {
      counterChanges: [
        { after: 3, before: 2, key: "stepCount" }
      ],
      hasChanges: true,
      severity: "info",
      statusChanged: false,
      stopReasonChanged: false,
      surfaceChanges: [],
      summaryChanges: [
        { after: 2, before: 1, key: "resultSummary.committedTickCount" }
      ],
      summaries: [
        "stepCount changed: 2 -> 3",
        "resultSummary.committedTickCount changed: 1 -> 2"
      ],
      totalChangeCount: 2
    },
    issueCount: 0,
    issues: [],
    policy: {
      allowMerge: true,
      reasons: [
        "1 simulation closed-loop counter changes",
        "1 simulation closed-loop summary changes"
      ],
      status: "warn"
    },
    status: "accepted"
  };
}
