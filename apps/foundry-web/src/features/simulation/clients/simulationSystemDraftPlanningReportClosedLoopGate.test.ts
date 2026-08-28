import { describe, expect, it } from "vitest";
import type {
  SimulationSystemDraftPlanningReportClosedLoopAuditResult
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";
import {
  gateSimulationSystemDraftPlanningReportClosedLoopAudit
} from "./simulationSystemDraftPlanningReportClosedLoopGate";

describe("simulationSystemDraftPlanningReportClosedLoopGate", () => {
  it("blocks rejected report audits", () => {
    expect(gateSimulationSystemDraftPlanningReportClosedLoopAudit({
      issueCount: 1,
      issues: ["currentReport.closedLoop is required"],
      status: "rejected",
      summary: {
        allowMerge: false,
        messageCount: 1,
        primaryAction: "inspect_issues",
        severity: "critical",
        summaryChangeCount: 0,
        totalChangeCount: 0
      }
    })).toEqual({
      allowMerge: false,
      reasons: ["currentReport.closedLoop is required"],
      status: "block",
      suggestedAction: "inspect_issues"
    });
  });

  it("blocks accepted audits with critical severity", () => {
    expect(gateSimulationSystemDraftPlanningReportClosedLoopAudit(result({
      allowMerge: false,
      primaryAction: "review_receipt_changes",
      severity: "critical"
    }))).toMatchObject({
      allowMerge: false,
      status: "block",
      suggestedAction: "review_receipt_changes"
    });
  });

  it("requires review for accepted audits with non-critical drift", () => {
    expect(gateSimulationSystemDraftPlanningReportClosedLoopAudit(result({
      totalChangeCount: 2
    }))).toEqual({
      allowMerge: true,
      reasons: ["2 simulation closed-loop counter changes"],
      status: "review",
      suggestedAction: "review_receipt_changes"
    });
  });

  it("allows accepted audits with no drift", () => {
    expect(gateSimulationSystemDraftPlanningReportClosedLoopAudit(result({
      primaryAction: "accept_receipt",
      severity: "none",
      totalChangeCount: 0
    }))).toEqual({
      allowMerge: true,
      reasons: ["simulation closed-loop receipt unchanged"],
      status: "allow",
      suggestedAction: "accept_receipt"
    });
  });
});

function result(
  summary: Partial<SimulationSystemDraftPlanningReportClosedLoopAuditResult["summary"]>
): SimulationSystemDraftPlanningReportClosedLoopAuditResult {
  return {
    auditViewModel: {
      allowMerge: summary.allowMerge ?? true,
      counterChangeCount: summary.totalChangeCount ?? 0,
      issueCount: 0,
      messages: summary.totalChangeCount === 0
        ? ["simulation closed-loop receipt unchanged"]
        : ["2 simulation closed-loop counter changes"],
      policyStatus: summary.allowMerge === false ? "fail" : "warn",
      primaryAction: "review_receipt_changes",
      severity: "info",
      status: "accepted",
      stopReasonChanged: false,
      summaryChangeCount: 0,
      surfaceChangeCount: 0,
      totalChangeCount: summary.totalChangeCount ?? 2
    },
    issueCount: 0,
    issues: [],
    status: "accepted",
    summary: {
      allowMerge: true,
      messageCount: 1,
      primaryAction: "review_receipt_changes",
      severity: "info",
      summaryChangeCount: 0,
      totalChangeCount: 2,
      ...summary
    }
  };
}
