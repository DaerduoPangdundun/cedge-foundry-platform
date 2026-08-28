import { describe, expect, it } from "vitest";

import { townSchedulerIntent, townSchedulerIntentSignal, type TownSchedulerIntentInput } from "./townSchedulerIntent";

describe("townSchedulerIntent", () => {
  it("uses the run primary action before automated execution", () => {
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "layers",
        detail: "2 audit items must be drained before automated execution resumes.",
        intent: "wait",
        isEnabled: true,
        label: "Wait for Simulation"
      }
    }))).toEqual({
      checkId: "layers",
      detail: "2 audit items must be drained before automated execution resumes.",
      isExecutable: true,
      kind: "wait",
      label: "Wait for Simulation",
      source: "primary_action",
      tone: "waiting"
    });
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "layers",
        detail: "Ontology-backed snapshot input is unavailable.",
        intent: "review",
        isEnabled: true,
        label: "Review Ontology"
      }
    }))).toEqual({
      checkId: "layers",
      detail: "Ontology-backed snapshot input is unavailable.",
      isExecutable: true,
      kind: "review",
      label: "Review Ontology",
      source: "primary_action",
      tone: "ready"
    });
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "trace",
        detail: "2 open trace runs can be completed from current context.",
        intent: "complete_trace",
        isEnabled: true,
        label: "Apply trace batch"
      }
    }))).toEqual({
      checkId: "trace",
      detail: "2 open trace runs can be completed from current context.",
      isExecutable: true,
      kind: "complete_trace",
      label: "Apply trace batch",
      source: "primary_action",
      tone: "ready"
    });
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "guard",
        detail: "Resident pressure is rising; test resident relief.",
        intent: "manual_action",
        isEnabled: true,
        label: "Run resident relief",
        manualActionId: "resident_relief"
      }
    }))).toEqual({
      checkId: "guard",
      detail: "Resident pressure is rising; test resident relief.",
      isExecutable: true,
      kind: "manual_action",
      label: "Run resident relief",
      manualActionId: "resident_relief",
      source: "primary_action",
      tone: "ready"
    });
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "facilities",
        detail: "1 constrained facility, shortage water. Run bottleneck buffer before the next automated branch.",
        intent: "manual_action",
        isEnabled: true,
        label: "Run bottleneck buffer",
        manualActionId: "buffer_bottleneck"
      }
    }))).toEqual({
      checkId: "facilities",
      detail: "1 constrained facility, shortage water. Run bottleneck buffer before the next automated branch.",
      isExecutable: true,
      kind: "manual_action",
      label: "Run bottleneck buffer",
      manualActionId: "buffer_bottleneck",
      source: "primary_action",
      tone: "ready"
    });
    expect(townSchedulerIntent(input({
      primaryAction: {
        checkId: "services",
        detail: "Service queue queued; 2/5 served, 3 waiting, capacity 2, utilization 250%. Boost service capacity before the next automated branch.",
        intent: "manual_action",
        isEnabled: true,
        label: "Boost services",
        manualActionId: "boost_services"
      }
    }))).toEqual({
      checkId: "services",
      detail: "Service queue queued; 2/5 served, 3 waiting, capacity 2, utilization 250%. Boost service capacity before the next automated branch.",
      isExecutable: true,
      kind: "manual_action",
      label: "Boost services",
      manualActionId: "boost_services",
      source: "primary_action",
      tone: "ready"
    });
  });

  it("executes an autopilot command when automation is open", () => {
    expect(townSchedulerIntent(input({
      automationGate: {
        detail: "2 recommendations ready for branch comparison.",
        isOpen: true,
        label: "Automation ready",
        tone: "ready"
      },
      autopilotCommand: {
        actionId: "rec-services",
        detail: "Boost services is ready for automated execution.",
        isExecutable: true,
        label: "Boost services"
      },
      autopilotReadiness: {
        detail: "Boost services is ready for automated execution.",
        isExecutable: true,
        label: "Execution ready",
        tone: "ready"
      }
    }))).toEqual({
      actionId: "rec-services",
      detail: "Boost services is ready for automated execution.",
      isExecutable: true,
      kind: "execute",
      label: "Boost services",
      source: "autopilot",
      tone: "ready"
    });
  });

  it("waits on autopilot readiness when automation is open but no command is executable", () => {
    expect(townSchedulerIntent(input({
      automationGate: {
        detail: "2 recommendations ready for branch comparison.",
        isOpen: true,
        label: "Automation ready",
        tone: "ready"
      },
      autopilotReadiness: {
        detail: "Waiting for calibrated score 58 to reach 72.",
        isExecutable: false,
        label: "Execution waiting",
        tone: "waiting"
      }
    }))).toEqual({
      detail: "Waiting for calibrated score 58 to reach 72.",
      isExecutable: false,
      kind: "wait",
      label: "Execution waiting",
      source: "autopilot",
      tone: "waiting"
    });
  });

  it("falls back to run status or standby state", () => {
    expect(townSchedulerIntent(input({
      status: {
        actionIntent: "bootstrap",
        detail: "No run id is attached yet; start a town run to leave the local draft.",
        isActionable: true,
        title: "Draft only",
        tone: "draft"
      }
    }))).toEqual({
      detail: "No run id is attached yet; start a town run to leave the local draft.",
      isExecutable: true,
      kind: "bootstrap",
      label: "Draft only",
      source: "run_status",
      tone: "standby"
    });
    expect(townSchedulerIntent(input())).toEqual({
      detail: "No recommendation branch is ready for automation.",
      isExecutable: false,
      kind: "standby",
      label: "Automation blocked",
      source: "standby",
      tone: "blocked"
    });
  });

  it("turns scheduler intent into a decision signal", () => {
    expect(townSchedulerIntentSignal({
      kind: "execute",
      label: "Boost services",
      source: "autopilot",
      tone: "ready"
    })).toEqual({
      label: "Scheduler",
      tone: "good",
      value: "execute:autopilot:Boost services"
    });
    expect(townSchedulerIntentSignal({
      kind: "review",
      label: "Review Ontology",
      source: "primary_action",
      tone: "blocked"
    })).toEqual({
      label: "Scheduler",
      tone: "warn",
      value: "review:primary_action:Review Ontology"
    });
    expect(townSchedulerIntentSignal({
      kind: "wait",
      label: "Wait for Simulation",
      source: "primary_action",
      tone: "waiting"
    })).toEqual({
      label: "Scheduler",
      tone: "neutral",
      value: "wait:primary_action:Wait for Simulation"
    });
  });
});

function input(overrides: Partial<TownSchedulerIntentInput> = {}): TownSchedulerIntentInput {
  return {
    automationGate: {
      detail: "No recommendation branch is ready for automation.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    },
    autopilotCommand: {
      detail: "No executable command",
      isExecutable: false,
      label: "No executable command"
    },
    autopilotReadiness: {
      detail: "No recommendation branch is ready for automation.",
      isExecutable: false,
      label: "Execution waiting",
      tone: "waiting"
    },
    status: {
      actionIntent: "wait",
      detail: "Waiting for the simulation ledger to become available.",
      isActionable: false,
      title: "Connecting",
      tone: "draft"
    },
    ...overrides
  };
}
