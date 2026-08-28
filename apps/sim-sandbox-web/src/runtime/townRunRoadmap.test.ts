import { describe, expect, it } from "vitest";

import { buildTownRunRoadmap, summarizeTownRunRoadmapStages, townRunRoadmapSignal } from "./townRunRoadmap";
import type { TownRunRoadmapInput } from "./townRunRoadmap";

describe("buildTownRunRoadmap", () => {
  it("starts with an active bootstrap stage before any run", () => {
    const roadmap = buildTownRunRoadmap(input({ runs: 0 }));

    expect(roadmap).toMatchObject({
      detail: "Start the first branch before timeline replay can mature.",
      label: "Roadmap bootstrap",
      stageSummary: "0 done / 1 active / 0 watch / 3 pending",
      tone: "info"
    });
    expect(roadmap.stages.map((stage) => [stage.id, stage.state])).toEqual([
      ["bootstrap", "active"],
      ["evidence", "pending"],
      ["audit", "pending"],
      ["next", "pending"]
    ]);
  });

  it("marks audit gaps as the active roadmap stage", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomePhase: "audit",
      outcomeTone: "warn",
      runs: 3,
      untracedAutopilotRuns: 1,
      unreviewedRepairedCommandTraces: 1
    }));

    expect(roadmap.label).toBe("Roadmap audit");
    expect(roadmap.detail).toBe("Drain evidence gaps before scaling the automated run.");
    expect(roadmap.stageSummary).toBe("1 done / 1 active / 2 watch / 0 pending");
    expect(roadmap.tone).toBe("warn");
    expect(roadmap.stages.find((stage) => stage.id === "evidence")).toMatchObject({
      metric: "1 / 3 command traces",
      state: "watch"
    });
    expect(roadmap.stages.find((stage) => stage.id === "audit")).toMatchObject({
      detail: "1 evidence repair / 1 provenance review",
      metric: "2 open",
      state: "active"
    });
  });

  it("opens comparison once branch evidence is mature", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomePhase: "compare",
      outcomeStepIntent: "compare",
      outcomeStepLabel: "Compare branches",
      outcomeTone: "good",
      runs: 2,
      status: "improving"
    }));

    expect(roadmap).toMatchObject({
      detail: "Branch evidence is mature enough to compare before scaling.",
      label: "Roadmap compare",
      stageSummary: "3 done / 1 active / 0 watch / 0 pending",
      tone: "good"
    });
    expect(roadmap.stages.find((stage) => stage.id === "next")).toMatchObject({
      metric: "Compare branches",
      state: "active"
    });
  });

  it("keeps continuing runs active when evidence is clear", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomeStepIntent: "scheduler",
      outcomeStepLabel: "Surge services",
      runs: 1,
      status: "mixed"
    }));

    expect(roadmap.label).toBe("Roadmap continue");
    expect(roadmap.detail).toBe("Timeline is mixed; next scheduler: Surge services.");
    expect(roadmap.stageSummary).toBe("3 done / 1 active / 0 watch / 0 pending");
    expect(roadmap.stages.map((stage) => [stage.id, stage.state])).toEqual([
      ["bootstrap", "done"],
      ["evidence", "done"],
      ["audit", "done"],
      ["next", "active"]
    ]);
  });

  it("marks trace completion as a roadmap maintenance stage", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomePhase: "trace",
      outcomeStepIntent: "complete_trace",
      outcomeStepLabel: "Apply trace batch",
      runs: 3,
      status: "mixed"
    }));

    expect(roadmap.label).toBe("Roadmap trace");
    expect(roadmap.detail).toBe("Complete derivable trace signals before scaling the automated run.");
    expect(roadmap.stageSummary).toBe("3 done / 0 active / 1 watch / 0 pending");
    expect(roadmap.stages.find((stage) => stage.id === "next")).toMatchObject({
      metric: "Apply trace batch",
      state: "watch"
    });
  });

  it("marks manual interventions as an intervention roadmap stage", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomePhase: "manual",
      outcomeStepIntent: "manual_action",
      outcomeStepLabel: "Run bottleneck buffer",
      runs: 2,
      status: "mixed"
    }));

    expect(roadmap.label).toBe("Roadmap intervention");
    expect(roadmap.detail).toBe("Run manual intervention before scaling automation: Run bottleneck buffer.");
    expect(roadmap.stages.find((stage) => stage.id === "next")).toMatchObject({
      metric: "Run bottleneck buffer",
      state: "active"
    });
  });

  it("summarizes stages and exports a decision signal", () => {
    const roadmap = buildTownRunRoadmap(input({
      outcomePhase: "audit",
      outcomeTone: "warn",
      runs: 2,
      untracedAutopilotRuns: 1
    }));

    expect(summarizeTownRunRoadmapStages(roadmap.stages)).toBe("1 done / 1 active / 2 watch / 0 pending");
    expect(townRunRoadmapSignal(roadmap)).toEqual({
      label: "Roadmap",
      tone: "warn",
      value: "1 done / 1 active / 2 watch / 0 pending"
    });
  });
});

function input(overrides: {
  readonly outcomePhase?: TownRunRoadmapInput["outcome"]["phase"];
  readonly outcomeStepIntent?: TownRunRoadmapInput["outcomeStep"]["intent"];
  readonly outcomeStepLabel?: string;
  readonly outcomeTone?: TownRunRoadmapInput["outcome"]["tone"];
  readonly runs?: number;
  readonly status?: TownRunRoadmapInput["timeline"]["status"];
  readonly untracedAutopilotRuns?: number;
  readonly unreviewedRepairedCommandTraces?: number;
} = {}): TownRunRoadmapInput {
  const runs = overrides.runs ?? 1;
  const openGaps = (overrides.untracedAutopilotRuns ?? 0) + (overrides.unreviewedRepairedCommandTraces ?? 0);
  return {
    history: [],
    outcome: {
      detail: overrides.outcomePhase === "audit"
        ? "1 evidence repair / 1 provenance review"
        : `${runs} run${runs === 1 ? "" : "s"} through tick 8.`,
      phase: overrides.outcomePhase ?? "continue",
      tone: overrides.outcomeTone ?? "info"
    },
    outcomeStep: {
      intent: overrides.outcomeStepIntent ?? "scheduler",
      isExecutable: true,
      label: overrides.outcomeStepLabel ?? "Surge services"
    },
    timeline: {
      commandCoverageLabel: openGaps > 0 ? `${runs - openGaps} / ${runs} command traces` : `${runs} / ${runs} command traces`,
      improvedRuns: runs,
      runs,
      status: overrides.status ?? "mixed",
      summary: `${runs} run${runs === 1 ? "" : "s"} through tick 8.`,
      untracedAutopilotRuns: overrides.untracedAutopilotRuns ?? 0,
      unreviewedRepairedCommandTraces: overrides.unreviewedRepairedCommandTraces ?? 0
    }
  };
}
