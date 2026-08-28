import { describe, expect, it } from "vitest";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy", () => {
  it("passes clean audit envelope history", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy(
      history()
    )).toEqual({
      allowMerge: true,
      reasons: ["simulation closed-loop proof review history policy audit envelope history clean"],
      status: "pass"
    });
  });

  it("warns on warning audit envelope history", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy(
      history({
        warnCount: 2,
        worstSeverity: "warning"
      })
    )).toEqual({
      allowMerge: true,
      reasons: [
        "2 warning simulation proof review history policies",
        "worst simulation proof review history severity is warning"
      ],
      status: "warn"
    });
  });

  it("fails when audit envelope history blocks merge or has rejected entries", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy(
      history({
        allowMerge: false,
        failCount: 1,
        rejectedCount: 1,
        warnCount: 2,
        worstSeverity: "critical"
      })
    )).toEqual({
      allowMerge: false,
      reasons: [
        "simulation proof review history policy audit envelope history blocks merge",
        "1 rejected simulation proof review history policies",
        "1 failed simulation proof review history policies",
        "2 warning simulation proof review history policies",
        "worst simulation proof review history severity is critical"
      ],
      status: "fail"
    });
  });
});

function history(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory {
  return {
    allowMerge: true,
    entryCount: 1,
    failCount: 0,
    messages: ["simulation closed-loop proof review history clean"],
    passCount: 1,
    primaryAction: "accept_history_policy",
    rejectedCount: 0,
    warnCount: 0,
    worstSeverity: "none",
    ...overrides
  };
}
