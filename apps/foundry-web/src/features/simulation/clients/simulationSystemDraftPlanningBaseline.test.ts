import { describe, expect, it } from "vitest";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import { buildSimulationSystemDraftPlanningReport } from "./simulationSystemDraftPlanningReport";
import {
  parseSimulationSystemDraftPlanningBaseline,
  validateSimulationSystemDraftPlanningBaseline
} from "./simulationSystemDraftPlanningBaseline";
import { runSimulationSystemDraftPlanningPipeline } from "./simulationSystemDraftPlanningPipeline";

describe("simulationSystemDraftPlanningBaseline", () => {
  it("accepts copied planning snapshot JSON and reuses it for pipeline regression", () => {
    const initial = runSimulationSystemDraftPlanningPipeline(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const baseline = parseSimulationSystemDraftPlanningBaseline(
      JSON.stringify(initial.snapshot, null, 2)
    );

    expect(baseline).toMatchObject({
      issueCount: 0,
      issues: [],
      source: "snapshot",
      status: "accepted"
    });
    expect(baseline.snapshot).toEqual(initial.snapshot);

    const replayed = runSimulationSystemDraftPlanningPipeline(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      previousSnapshot: baseline.snapshot,
      targetLevel: "basic_ready"
    });
    expect(replayed.status).toBe("ready");
    expect(replayed.policy).toMatchObject({
      allowMerge: true,
      reasons: ["simulation planning snapshot unchanged"],
      status: "pass"
    });
  });

  it("accepts copied planning report JSON by extracting the embedded snapshot", () => {
    const panelData = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(panelData);

    const baseline = parseSimulationSystemDraftPlanningBaseline(
      JSON.stringify(report, null, 2)
    );

    expect(baseline).toMatchObject({
      issueCount: 0,
      issues: [],
      source: "report",
      status: "accepted"
    });
    expect(baseline.snapshot).toEqual(report.snapshot);
  });

  it("rejects invalid baseline JSON before regression policy is evaluated", () => {
    expect(parseSimulationSystemDraftPlanningBaseline("{")).toEqual({
      issueCount: 1,
      issues: ["simulation planning baseline is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects structurally incomplete planning snapshots", () => {
    const result = validateSimulationSystemDraftPlanningBaseline({
      actionCount: 2,
      actions: [],
      fixtureCount: 1,
      kindGroups: [],
      profileCount: 1,
      profiles: [],
      targetLevel: "basic_ready",
      version: 1
    });

    expect(result).toEqual({
      issueCount: 2,
      issues: [
        "actions length must match actionCount",
        "profiles length must match profileCount"
      ],
      status: "rejected"
    });
  });
});
