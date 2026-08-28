import { describe, expect, it } from "vitest";

import { summarizeTownRunOutcome, townRunOutcomeStep } from "./townRunOutcome";
import type { TownRunOutcomeInput } from "./townRunOutcome";

describe("summarizeTownRunOutcome", () => {
  it("starts in bootstrap before the first executed branch", () => {
    expect(summarizeTownRunOutcome(input({ runs: 0, recommendations: 3 }))).toEqual({
      detail: "3 candidate actions ready at tick 7.",
      label: "Outcome bootstrap",
      nextAction: "Run the first preview-backed branch.",
      phase: "bootstrap",
      signal: { label: "Run outcome", tone: "neutral", value: "bootstrap" },
      tone: "info"
    });
  });

  it("prioritizes audit queue drain before continuing automation", () => {
    expect(summarizeTownRunOutcome(input({
      auditQueue: { detail: "1 evidence repair / 1 provenance review", openItems: 2 },
      runs: 3
    }))).toMatchObject({
      detail: "1 evidence repair / 1 provenance review",
      label: "Outcome audit",
      nextAction: "Drain audit evidence before automated execution resumes.",
      phase: "audit",
      signal: { label: "Run outcome", tone: "warn", value: "audit" },
      tone: "warn"
    });
  });

  it("holds when the scheduler is waiting for review", () => {
    expect(summarizeTownRunOutcome(input({
      runs: 1,
      schedulerIntent: {
        detail: "2 audit items must be drained before automated execution resumes.",
        kind: "review",
        label: "Review audit queue",
        tone: "blocked"
      }
    }))).toMatchObject({
      detail: "2 audit items must be drained before automated execution resumes.",
      label: "Outcome hold",
      nextAction: "Review audit queue",
      phase: "hold",
      tone: "warn"
    });
  });

  it("moves improved runs into branch comparison", () => {
    expect(summarizeTownRunOutcome(input({
      improvedRuns: 2,
      netStressDelta: -0.42,
      runs: 2,
      status: "improving",
      summary: "2 runs through tick 9, net stress -0.42, resources +4."
    }))).toMatchObject({
      detail: "2 runs through tick 9, net stress -0.42, resources +4.",
      label: "Outcome compare",
      nextAction: "Compare the strongest branches before scaling the run.",
      phase: "compare",
      signal: { label: "Run outcome", tone: "good", value: "compare" },
      tone: "good"
    });
  });

  it("continues when evidence is clear and comparison is not mature yet", () => {
    expect(summarizeTownRunOutcome(input({ runs: 1 }))).toMatchObject({
      label: "Outcome continue",
      nextAction: "Surge services",
      phase: "continue",
      signal: { label: "Run outcome", tone: "neutral", value: "continue" },
      tone: "info"
    });
  });

  it("treats trace completion as a maintenance outcome", () => {
    const outcome = summarizeTownRunOutcome(input({
      runs: 3,
      schedulerIntent: {
        detail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
        kind: "complete_trace",
        label: "Apply trace batch",
        tone: "ready"
      }
    }));

    expect(outcome).toMatchObject({
      detail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
      label: "Outcome trace",
      nextAction: "Apply trace batch",
      phase: "trace",
      signal: { label: "Run outcome", tone: "neutral", value: "trace" },
      tone: "info"
    });
    expect(townRunOutcomeStep(outcome, {
      isExecutable: true,
      kind: "complete_trace",
      label: "Apply trace batch"
    })).toEqual({
      detail: "2 / 3 open trace runs can be completed from current context; 1 remain blocked.",
      intent: "complete_trace",
      isExecutable: true,
      label: "Apply trace batch",
      tone: "review"
    });
  });

  it("treats manual resident relief as an intervention outcome", () => {
    const schedulerIntent = {
      detail: "Resident pressure is rising; test resident relief.",
      isExecutable: true,
      kind: "manual_action" as const,
      label: "Run resident relief",
      manualActionId: "resident_relief" as const,
      tone: "ready" as const
    };
    const outcome = summarizeTownRunOutcome(input({
      runs: 3,
      schedulerIntent
    }));

    expect(outcome).toMatchObject({
      detail: "Resident pressure is rising; test resident relief.",
      label: "Outcome intervention",
      nextAction: "Run resident relief",
      phase: "manual",
      signal: { label: "Run outcome", tone: "neutral", value: "manual" },
      tone: "info"
    });
    expect(townRunOutcomeStep(outcome, schedulerIntent)).toEqual({
      detail: "Resident pressure is rising; test resident relief.",
      intent: "manual_action",
      isExecutable: true,
      label: "Run resident relief",
      manualActionId: "resident_relief",
      tone: "ready"
    });
  });

  it("keeps bottleneck buffer as a manual intervention outcome", () => {
    const schedulerIntent = {
      detail: "1 constrained facility, shortage water. Run bottleneck buffer before the next automated branch.",
      isExecutable: true,
      kind: "manual_action" as const,
      label: "Run bottleneck buffer",
      manualActionId: "buffer_bottleneck" as const,
      tone: "ready" as const
    };
    const outcome = summarizeTownRunOutcome(input({
      runs: 2,
      schedulerIntent
    }));

    expect(outcome).toMatchObject({
      detail: "1 constrained facility, shortage water. Run bottleneck buffer before the next automated branch.",
      label: "Outcome intervention",
      nextAction: "Run bottleneck buffer",
      phase: "manual"
    });
    expect(townRunOutcomeStep(outcome, schedulerIntent)).toMatchObject({
      intent: "manual_action",
      isExecutable: true,
      label: "Run bottleneck buffer",
      manualActionId: "buffer_bottleneck",
      tone: "ready"
    });
  });

  it("keeps service boosts as manual intervention outcomes", () => {
    const schedulerIntent = {
      detail: "Service queue queued; 2/5 served, 3 waiting, capacity 2, utilization 250%. Boost service capacity before the next automated branch.",
      isExecutable: true,
      kind: "manual_action" as const,
      label: "Boost services",
      manualActionId: "boost_services" as const,
      tone: "ready" as const
    };
    const outcome = summarizeTownRunOutcome(input({
      runs: 2,
      schedulerIntent
    }));

    expect(outcome).toMatchObject({
      detail: "Service queue queued; 2/5 served, 3 waiting, capacity 2, utilization 250%. Boost service capacity before the next automated branch.",
      label: "Outcome intervention",
      nextAction: "Boost services",
      phase: "manual"
    });
    expect(townRunOutcomeStep(outcome, schedulerIntent)).toMatchObject({
      intent: "manual_action",
      isExecutable: true,
      label: "Boost services",
      manualActionId: "boost_services",
      tone: "ready"
    });
  });

  it("turns run outcomes into executable next steps", () => {
    expect(townRunOutcomeStep(
      summarizeTownRunOutcome(input({ runs: 0 })),
      executableScheduler()
    )).toEqual({
      detail: "1 candidate action ready at tick 7.",
      intent: "bootstrap",
      isExecutable: true,
      label: "Start run",
      tone: "ready"
    });

    expect(townRunOutcomeStep(
      summarizeTownRunOutcome(input({
        auditQueue: { detail: "1 evidence repair / 0 provenance review", openItems: 1 },
        runs: 2
      })),
      executableScheduler()
    )).toEqual({
      detail: "1 evidence repair / 0 provenance review",
      intent: "drain_audit",
      isExecutable: true,
      label: "Drain audit",
      tone: "review"
    });

    expect(townRunOutcomeStep(
      summarizeTownRunOutcome(input({
        improvedRuns: 2,
        netStressDelta: -0.42,
        runs: 2,
        status: "improving"
      })),
      executableScheduler()
    )).toMatchObject({
      intent: "compare",
      isExecutable: true,
      label: "Compare branches",
      tone: "ready"
    });
  });

  it("delegates continuing outcomes to the scheduler", () => {
    expect(townRunOutcomeStep(summarizeTownRunOutcome(input({ runs: 1 })), executableScheduler())).toMatchObject({
      intent: "scheduler",
      isExecutable: true,
      label: "Surge services",
      tone: "ready"
    });

    expect(townRunOutcomeStep(summarizeTownRunOutcome(input({
      runs: 1,
      schedulerIntent: {
        detail: "Automation is paused.",
        kind: "review",
        label: "Review gate",
        tone: "blocked"
      }
    })), {
      isExecutable: false,
      kind: "review",
      label: "Review gate"
    })).toMatchObject({
      intent: "hold",
      isExecutable: false,
      label: "Review gate",
      tone: "disabled"
    });
  });
});

function executableScheduler() {
  return {
    isExecutable: true,
    kind: "execute" as const,
    label: "Surge services"
  };
}

function input(overrides: Partial<TownRunOutcomeInput> & {
  readonly improvedRuns?: number;
  readonly netStressDelta?: number;
  readonly recommendations?: number;
  readonly runs?: number;
  readonly status?: TownRunOutcomeInput["timeline"]["status"];
  readonly summary?: string;
} = {}): TownRunOutcomeInput {
  return {
    auditQueue: overrides.auditQueue ?? { detail: "Evidence repair and provenance review queues are clear.", openItems: 0 },
    schedulerIntent: overrides.schedulerIntent ?? {
      detail: "Surge services is ready for automated execution.",
      kind: "execute",
      label: "Surge services",
      tone: "ready"
    },
    snapshot: overrides.snapshot ?? {
      recommendations: Array.from({ length: overrides.recommendations ?? 1 }, (_, index) => ({
        actionTypeId: "dispatch",
        confidence: 0.8,
        id: `rec-${index}`,
        parameters: {},
        rationale: "Local draft recommendation.",
        targetObjectIds: ["district-a"],
        title: "Surge services"
      })),
      tick: 7
    },
    timeline: overrides.timeline ?? {
      improvedRuns: overrides.improvedRuns ?? 0,
      netStressDelta: overrides.netStressDelta ?? 0.12,
      runs: overrides.runs ?? 1,
      status: overrides.status ?? "mixed",
      summary: overrides.summary ?? "1 run through tick 8, net stress +0.12, resources +1."
    }
  };
}
