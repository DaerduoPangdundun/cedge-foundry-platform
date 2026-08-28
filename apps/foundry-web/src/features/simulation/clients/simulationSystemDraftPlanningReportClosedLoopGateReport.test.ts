import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningReportClosedLoopGateReport,
  parseSimulationSystemDraftPlanningReportClosedLoopGateReport,
  validateSimulationSystemDraftPlanningReportClosedLoopGateReport
} from "./simulationSystemDraftPlanningReportClosedLoopGateReport";
import type {
  SimulationSystemDraftPlanningReportClosedLoopGateRun
} from "./simulationSystemDraftPlanningReportClosedLoopGateRunner";

describe("simulationSystemDraftPlanningReportClosedLoopGateReport", () => {
  it("builds a versioned serializable closed-loop gate report", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(report).toMatchObject({
      auditStatus: "accepted",
      generatedAt: "2026-06-26T00:00:00.000Z",
      issueCount: 0,
      issues: [],
      kind: "simulation_system_draft_closed_loop_gate_report",
      version: 1
    });
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("accepts copied gate report JSON", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    const result = parseSimulationSystemDraftPlanningReportClosedLoopGateReport(JSON.stringify(report));

    expect(result).toEqual({
      issueCount: 0,
      issues: [],
      report,
      status: "accepted"
    });
  });

  it("rejects invalid gate report JSON", () => {
    expect(parseSimulationSystemDraftPlanningReportClosedLoopGateReport("{")).toEqual({
      issueCount: 1,
      issues: ["closed-loop gate report is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects invalid gate status values", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(validateSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...report,
      gate: {
        ...report.gate,
        status: "maybe"
      }
    })).toEqual({
      issueCount: 1,
      issues: ["gate.status is invalid"],
      status: "rejected"
    });
  });

  it("rejects inconsistent issue counts", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(validateSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...report,
      issueCount: 1
    })).toEqual({
      issueCount: 1,
      issues: ["issueCount must match issues length"],
      status: "rejected"
    });
  });

  it("rejects rejected audit reports that do not block", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...gateRun(),
      auditResult: {
        issueCount: 1,
        issues: ["current report is missing closedLoop receipt"],
        status: "rejected",
        summary: {
          allowMerge: false,
          messageCount: 1,
          primaryAction: "fix_report_closed_loop_receipt",
          severity: "critical",
          summaryChangeCount: 0,
          totalChangeCount: 0
        }
      },
      gate: {
        allowMerge: false,
        reasons: ["current report is missing closedLoop receipt"],
        status: "block",
        suggestedAction: "fix_report_closed_loop_receipt"
      }
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(validateSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...report,
      gate: {
        ...report.gate,
        status: "review"
      }
    })).toEqual({
      issueCount: 1,
      issues: ["rejected gate reports must block"],
      status: "rejected"
    });
  });

  it("rejects audit and gate merge mismatches", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(validateSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...report,
      gate: {
        ...report.gate,
        allowMerge: false
      }
    })).toEqual({
      issueCount: 1,
      issues: ["gate.allowMerge must match auditSummary.allowMerge"],
      status: "rejected"
    });
  });

  it("rejects audit summaries whose summary drift exceeds total drift", () => {
    const report = buildSimulationSystemDraftPlanningReportClosedLoopGateReport(gateRun(), {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(validateSimulationSystemDraftPlanningReportClosedLoopGateReport({
      ...report,
      auditSummary: {
        ...report.auditSummary,
        summaryChangeCount: 3,
        totalChangeCount: 2
      }
    })).toEqual({
      issueCount: 1,
      issues: ["auditSummary.totalChangeCount must cover summary changes"],
      status: "rejected"
    });
  });
});

function gateRun(): SimulationSystemDraftPlanningReportClosedLoopGateRun {
  return {
    auditResult: {
      issueCount: 0,
      issues: [],
      status: "accepted",
      summary: {
        allowMerge: true,
        messageCount: 1,
        primaryAction: "review_receipt_changes",
        severity: "info",
        summaryChangeCount: 0,
        totalChangeCount: 2
      }
    },
    gate: {
      allowMerge: true,
      reasons: ["2 simulation closed-loop counter changes"],
      status: "review",
      suggestedAction: "review_receipt_changes"
    }
  };
}
