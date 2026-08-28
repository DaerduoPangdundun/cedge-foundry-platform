import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  buildSimulationSystemDraftPlanningReport,
  parseSimulationSystemDraftPlanningReport,
  validateSimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";
import type {
  SimulationSystemDraftPlanningClosedLoopAuditViewModel
} from "./simulationSystemDraftPlanningClosedLoopAuditViewModel";
import type { SimulationSystemDraftPlanningClosedLoopReceipt } from "./simulationSystemDraftPlanningClosedLoopReceipt";
import { planSimulationSystemDraftProfiles } from "./simulationSystemDraftPlanningOrchestrator";
import { snapshotSimulationSystemDraftPlanning } from "./simulationSystemDraftPlanningSnapshot";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningReport", () => {
  it("builds a serializable planning report without requiring a baseline", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const report = buildSimulationSystemDraftPlanningReport(data);

    expect(report).toMatchObject({
      counts: {
        actionCount: 0,
        fixtureCount: 1,
        profileCount: 1
      },
      generatedAt: data.generatedAt,
      kind: "simulation_system_draft_planning_report",
      status: "ready",
      targetLevel: "basic_ready",
      version: 1
    });
    expect(report.regression).toBeUndefined();
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("carries regression policy and diff summaries when a baseline is supplied", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      baselineSource: "report",
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    const report = buildSimulationSystemDraftPlanningReport(data);

    expect(report.regression?.policy).toMatchObject({
      allowMerge: true,
      status: "warn"
    });
    expect(report.regression?.baselineSource).toBe("report");
    expect(report.regression?.summary).toMatchObject({
      allowMerge: true,
      policyStatus: "warn",
      severity: "info",
      targetChanged: false,
      totalChangeCount: 1
    });
    expect(report.regression?.diff).toMatchObject({
      hasChanges: true,
      profileChangeCount: 1
    });
  });

  it("accepts copied planning report JSON for audit ingestion", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data);

    const result = parseSimulationSystemDraftPlanningReport(JSON.stringify(report, null, 2));

    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(result.report).toEqual(report);
  });

  it("can carry a closed-loop receipt without coupling planning to live world state", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const closedLoop = closedLoopReceipt();

    const report = buildSimulationSystemDraftPlanningReport(data, { closedLoop });
    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(report.closedLoop).toEqual(closedLoop);
    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("can carry a closed-loop audit summary for report consumers", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const closedLoopAudit = closedLoopAuditViewModel();
    const closedLoop = closedLoopReceipt();

    const report = buildSimulationSystemDraftPlanningReport(data, { closedLoop, closedLoopAudit });
    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(report.closedLoop).toEqual(closedLoop);
    expect(report.closedLoopAudit).toEqual(closedLoopAudit);
    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("rejects closed-loop audit summaries without the referenced receipt", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data, {
      closedLoopAudit: closedLoopAuditViewModel()
    });

    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(result).toEqual({
      issueCount: 1,
      issues: ["closedLoopAudit requires closedLoop receipt"],
      status: "rejected"
    });
  });

  it("rejects invalid planning report JSON before audit ingestion", () => {
    expect(parseSimulationSystemDraftPlanningReport("{")).toEqual({
      issueCount: 1,
      issues: ["simulation planning report is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects reports with invalid embedded snapshots", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data);

    const result = validateSimulationSystemDraftPlanningReport({
      ...report,
      snapshot: {
        ...report.snapshot,
        actions: [],
        actionCount: 1
      }
    });

    expect(result).toEqual({
      issueCount: 1,
      issues: ["snapshot: actions length must match actionCount"],
      status: "rejected"
    });
  });

  it("rejects reports with inconsistent regression summaries", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data);

    const result = validateSimulationSystemDraftPlanningReport({
      ...report,
      regression: {
        ...report.regression,
        summary: {
          ...report.regression?.summary,
          totalChangeCount: 99
        }
      }
    });

    expect(result).toEqual({
      issueCount: 1,
      issues: ["regression.summary.totalChangeCount must match diff.totalChangeCount"],
      status: "rejected"
    });
  });

  it("rejects reports with inconsistent closed-loop receipts", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data, {
      closedLoop: {
        ...closedLoopReceipt(),
        status: "blocked",
        timeline: []
      }
    });

    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(result).toEqual({
      issueCount: 2,
      issues: [
        "closedLoop.status must match stopReason",
        "closedLoop.timeline length must match stepCount"
      ],
      status: "rejected"
    });
  });

  it("rejects reports with invalid closed-loop audit summaries", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data, {
      closedLoop: closedLoopReceipt(),
      closedLoopAudit: {
        ...closedLoopAuditViewModel(),
        counterChangeCount: 2,
        totalChangeCount: 1
      }
    });

    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(result).toEqual({
      issueCount: 1,
      issues: ["closedLoopAudit totalChangeCount must cover surface, counter, and summary changes"],
      status: "rejected"
    });
  });

  it("rejects closed-loop audit summaries when summary drift is not covered by the total", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data, {
      closedLoop: closedLoopReceipt(),
      closedLoopAudit: {
        ...closedLoopAuditViewModel(),
        counterChangeCount: 0,
        messages: ["1 simulation closed-loop summary changes"],
        summaryChangeCount: 1,
        totalChangeCount: 0
      }
    });

    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(result).toEqual({
      issueCount: 1,
      issues: ["closedLoopAudit totalChangeCount must cover surface, counter, and summary changes"],
      status: "rejected"
    });
  });

  it("rejects reports with invalid closed-loop audit enum values", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(data, {
      closedLoop: closedLoopReceipt(),
      closedLoopAudit: {
        ...closedLoopAuditViewModel(),
        policyStatus: "maybe" as never,
        primaryAction: "look_around" as never,
        severity: "medium" as never,
        status: "pending" as never
      }
    });

    const result = validateSimulationSystemDraftPlanningReport(report);

    expect(result).toEqual({
      issueCount: 4,
      issues: [
        "closedLoopAudit.primaryAction is invalid",
        "closedLoopAudit.severity is invalid",
        "closedLoopAudit.status is invalid",
        "closedLoopAudit.policyStatus is invalid"
      ],
      status: "rejected"
    });
  });
});

function closedLoopAuditViewModel(): SimulationSystemDraftPlanningClosedLoopAuditViewModel {
  return {
    allowMerge: true,
    counterChangeCount: 1,
    issueCount: 0,
    messages: ["1 simulation closed-loop counter changes"],
    policyStatus: "warn",
    primaryAction: "review_receipt_changes",
    severity: "info",
    status: "accepted",
    stopReasonChanged: false,
    summaryChangeCount: 0,
    surfaceChangeCount: 0,
    totalChangeCount: 1
  };
}

function closedLoopReceipt(): SimulationSystemDraftPlanningClosedLoopReceipt {
  return {
    blockedStepCount: 0,
    finalDecisionAction: "inspect_result",
    finalReportStage: "result",
    finalReportStatus: "completed",
    kind: "simulation_system_draft_closed_loop_receipt",
    readinessStepCount: 1,
    requiredSurfaces: ["runtime", "store"],
    resultSummary: {
      eventCount: 1,
      metricCount: 0,
      mutatingStepCount: 3,
      objectStateCount: 0,
      planStepCount: 4,
      proposalEvidenceRefCount: 0,
      readinessBlockerCount: 0,
      readinessWarningCount: 0,
      requestIssueCount: 0,
      rollupPointCount: 0,
      scenarioId: "scenario-one",
      spatialMemberCount: 0,
      tickIndex: 1,
      workerCallbackCommitCount: 0,
      workerJobCount: 0,
      workerReplayAttemptCount: 0,
      workerResultCount: 0,
      workerWriteStepCount: 0
    },
    runStepCount: 1,
    status: "completed",
    stepCount: 2,
    stopReason: "completed",
    timeline: [
      {
        commandKind: "load_readiness",
        decisionAction: "load_readiness",
        executionKind: "readiness",
        index: 0,
        reportStage: "preview",
        reportStatus: "ready"
      },
      {
        commandKind: "run",
        decisionAction: "run",
        executionKind: "run",
        index: 1,
        reportStage: "readiness",
        reportStatus: "ready"
      }
    ],
    version: 1
  };
}
