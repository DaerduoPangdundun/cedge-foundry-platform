import { describe, expect, it } from "vitest";
import {
  acceptMachineryMiningOverlay,
  autoLayoutMachineryDefinition,
  enrichMachineryChangelog,
  machineryGraphTopologyKey,
  machineryHasConfiguredData,
  manualLayoutMachineryDefinition,
  machineryMiningOverlayFromRuntime,
  machineryMonitorSummary,
  machineryRuntimeMonitorSummary,
  mineMachineryProcess,
  translateMachineryContainer,
  validateMachineryDefinition
} from "./MachineryProcessModel";
import {
  createBlankMachineryProcess,
  createMachinerySampleChangelog,
  createMachinerySampleProcess,
} from "./MachinerySampleProcess";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import type { MachineryProcessLogEvent } from "#shared/machinery";

describe("MachineryProcessModel", () => {
  it("starts a new resource on the official blank canvas with canonical metric views", () => {
    const blank = createBlankMachineryProcess();
    expect(blank.processObjects).toEqual([]);
    expect(blank.containers).toEqual([]);
    expect(blank.states).toEqual([]);
    expect(blank.transitions).toEqual([]);
    expect(blank.layout.autoLayout).toBe(true);
    expect(blank.analysis.metricViews.map((view) => view.nodeMetric)).toEqual([
      "historical-count",
      "current-count",
      "historical-duration",
      "current-duration",
    ]);
  });

  it("moves a process container, its transitions, and nested subprocess as one group", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const root = definition.containers.find((container) => !container.parentContainerId)!;
    const nested = definition.containers.find(
      (container) => container.parentContainerId === root.id,
    )!;
    const rootState = definition.states.find((state) => state.containerId === root.id)!;
    const nestedState = definition.states.find((state) => state.containerId === nested.id)!;
    const rootTransition = definition.transitions.find(
      (transition) => transition.containerId === root.id,
    )!;

    const moved = translateMachineryContainer(definition, root.id, { x: 48, y: 36 });

    expect(moved.states.find((state) => state.id === rootState.id)?.position).toEqual({
      x: rootState.position.x + 48,
      y: rootState.position.y + 36,
    });
    expect(moved.states.find((state) => state.id === nestedState.id)?.position).toEqual({
      x: nestedState.position.x + 48,
      y: nestedState.position.y + 36,
    });
    expect(moved.transitions.find(
      (transition) => transition.id === rootTransition.id,
    )?.position).toEqual({
      x: rootTransition.position.x + 48,
      y: rootTransition.position.y + 36,
    });
  });

  it("keeps every child inside the process boundary near the canvas origin", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const root = definition.containers.find((container) => !container.parentContainerId)!;
    const moved = translateMachineryContainer(definition, root.id, { x: -10_000, y: -10_000 });
    const positions = [
      ...moved.states.map((state) => state.position),
      ...moved.transitions.map((transition) => transition.position),
    ];

    expect(Math.min(...positions.map((position) => position.x))).toBe(120);
    expect(Math.min(...positions.map((position) => position.y))).toBe(80);
  });

  it("preserves the rendered automatic positions when freeform dragging begins", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const automatic = autoLayoutMachineryDefinition(definition);
    const manual = manualLayoutMachineryDefinition(definition);

    expect(manual.layout.autoLayout).toBe(false);
    expect(manual.states.map((state) => state.position)).toEqual(
      automatic.states.map((state) => state.position),
    );
    expect(manual.transitions.map((transition) => transition.position)).toEqual(
      automatic.transitions.map((transition) => transition.position),
    );
  });

  it("opens data-dependent modes only when the selected official data source is configured", () => {
    const blank = createBlankMachineryProcess();
    const configured = createMachinerySampleProcess();
    expect(machineryHasConfiguredData(blank)).toBe(false);
    expect(machineryHasConfiguredData({
      ...configured,
      mining: { ...configured.mining, source: "process" },
      logBindings: [],
    })).toBe(true);
    expect(machineryHasConfiguredData({
      ...configured,
      mining: { ...configured.mining, source: "log" },
      processObjects: [],
    })).toBe(false);
    expect(machineryHasConfiguredData({
      ...configured,
      mining: { ...configured.mining, source: "both" },
    })).toBe(true);
    expect(machineryHasConfiguredData({
      ...configured,
      mining: { ...configured.mining, source: "both" },
      logBindings: [],
    })).toBe(false);
  });

  it("validates ontology, action, and state references", () => {
    const valid = createMachinerySampleProcess();
    expect(validateMachineryDefinition(valid)).toEqual([]);
    const invalid = {
      ...valid,
      transitions: [{ ...valid.transitions[0]!, actionTypeRid: undefined, outputStateIds: ["missing"] }]
    };
    expect(validateMachineryDefinition(invalid).map((issue) => issue.code)).toEqual([
      "missing_state",
    ]);
    const staleAutomation = {
      ...valid,
      transitions: valid.transitions.map((transition) => transition.kind === "automation"
        ? { ...transition, actionTypeRid: "stale.automation-rid" }
        : transition),
    };
    expect(validateMachineryDefinition(staleAutomation).map((issue) => issue.code)).toContain(
      "unexpected_action_type",
    );
  });

  it("requires every automation to have a configured governed effect", () => {
    const valid = createMachinerySampleProcess();
    const automation = valid.transitions.find((transition) => transition.kind === "automation")!;
    const missingEffect = {
      ...valid,
      transitions: valid.transitions.map((transition) => transition.id === automation.id
        ? { ...transition, automation: { trigger: "object-change" as const, effects: [] } }
        : transition),
    };
    expect(validateMachineryDefinition(missingEffect).map((issue) => issue.code)).toContain(
      "missing_automation_effect",
    );
    const incompleteEffect = {
      ...valid,
      transitions: valid.transitions.map((transition) => transition.id === automation.id
        ? {
            ...transition,
            automation: {
              trigger: "object-change" as const,
              effects: [{ id: "notify", kind: "notification" as const, target: "" }],
            },
          }
        : transition),
    };
    expect(validateMachineryDefinition(incompleteEffect).map((issue) => issue.code)).toContain(
      "incomplete_automation_effect",
    );
  });

  it("supports multiple independent root processes and monitors all of them", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const child = base.containers.find((container) => container.parentContainerId)!;
    const definition = {
      ...base,
      containers: base.containers.map((container) => container.id === child.id
        ? {
            id: container.id,
            label: container.label,
            processObjectId: container.processObjectId,
          }
        : container),
    };
    const events: MachineryProcessLogEvent[] = [
      {
        eventId: "port-complete",
        processObjectId: "port-call-object",
        processId: "shared-id",
        rootProcessId: "port-call-object\u0000shared-id",
        newState: "completed",
        timestamp: "2026-08-13T00:00:00Z",
        latest: true,
        path: ["completed"],
      },
      {
        eventId: "decision-complete",
        processObjectId: "readiness-decision-object",
        processId: "shared-id",
        rootProcessId: "readiness-decision-object\u0000shared-id",
        newState: "approved",
        timestamp: "2026-08-13T00:00:00Z",
        latest: true,
        path: ["approved"],
      },
    ];

    expect(validateMachineryDefinition(definition)).toEqual([]);
    expect(machineryMonitorSummary(definition, events)).toMatchObject({
      activeCases: 0,
      completedCases: 2,
    });
  });

  it("rebuilds the Mining overlay from bounded runtime buckets", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const runtime = {
      ok: true as const,
      kind: "machinery_runtime_analysis" as const,
      generatedAt: "2026-08-13T00:00:00.000Z",
      projectId: "project",
      machineryResourceId: "machinery",
      definitionRevision: definition.revision,
      rootInputs: [],
      conformance: {
        enabled: true,
        reason: "available" as const,
        logObjectLimit: 1_000_000 as const,
        logObjectCount: 3,
        bindingCounts: [],
      },
      medianCycleMillis: null,
      stateMetrics: [
        {
          processObjectId: "port-call-object",
          state: "at_anchor",
          historicalCount: 2,
          currentCount: 1,
          historicalDurationMillis: null,
          currentDurationMillis: null,
        },
        {
          processObjectId: "port-call-object",
          state: "unexpected",
          historicalCount: 1,
          currentCount: 0,
          historicalDurationMillis: null,
          currentDurationMillis: null,
        },
      ],
      transitionMetrics: [{
        processObjectId: "port-call-object",
        oldState: "at_anchor",
        newState: "berthed",
        count: 2,
        medianDurationMillis: 10,
      }],
      actionMetrics: [],
    };
    const overlay = machineryMiningOverlayFromRuntime(definition, runtime);
    expect(overlay.states).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "at-anchor",
        count: 2,
        status: "defined",
      }),
      expect.objectContaining({
        id: "mined:port-call-object:unexpected",
        count: 1,
        status: "discovered",
      }),
    ]));
    expect(overlay.transitions).toContainEqual(expect.objectContaining({
      id: "assign-berth",
      count: 2,
      status: "defined",
    }));
    expect(overlay.unobservedStateIds).toContain("planned");

    const crossProcessTransition = {
      id: "open-readiness-from-anchor",
      label: "Open readiness from anchor",
      kind: "action" as const,
      containerId: "port-call-process",
      inputStateIds: ["at-anchor"],
      outputStateIds: ["decision-approved"],
      position: { x: 800, y: 400 },
      actionTypeRid: "sg.maritime.port_call.open-readiness",
    };
    const crossProcessOverlay = machineryMiningOverlayFromRuntime(
      { ...definition, transitions: [...definition.transitions, crossProcessTransition] },
      {
        ...runtime,
        actionMetrics: [{
          processObjectId: "port-call-object",
          actionTypeRid: crossProcessTransition.actionTypeRid,
          count: 4,
          medianDurationMillis: 20,
        }],
      },
    );
    expect(crossProcessOverlay.transitions).toContainEqual(expect.objectContaining({
      id: crossProcessTransition.id,
      count: 4,
      status: "defined",
    }));
    expect(crossProcessOverlay.unobservedTransitionIds).not.toContain(crossProcessTransition.id);
  });

  it("projects governed runtime state and transition metrics into Monitor", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const runtime = {
      ok: true as const,
      kind: "machinery_runtime_analysis" as const,
      generatedAt: "2026-08-13T00:00:00.000Z",
      projectId: "project",
      machineryResourceId: "machinery",
      definitionRevision: definition.revision,
      rootInputs: [],
      conformance: {
        enabled: true,
        reason: "available" as const,
        logObjectLimit: 1_000_000 as const,
        logObjectCount: 3,
        bindingCounts: [],
      },
      medianCycleMillis: 12_345,
      stateMetrics: [
        {
          processObjectId: "port-call-object",
          state: "at_anchor",
          historicalCount: 2,
          currentCount: 1,
          historicalDurationMillis: null,
          currentDurationMillis: null,
        },
        {
          processObjectId: "port-call-object",
          state: "completed",
          historicalCount: 1,
          currentCount: 0,
          historicalDurationMillis: null,
          currentDurationMillis: null,
        },
      ],
      transitionMetrics: [{
        processObjectId: "port-call-object",
        oldState: "at_anchor",
        newState: "berthed",
        count: 2,
        medianDurationMillis: 10,
      }],
      actionMetrics: [],
    };
    const fallback = {
      activeCases: 99,
      completedCases: 88,
      medianCycleMillis: null,
      bottleneck: null,
    };

    expect(machineryRuntimeMonitorSummary(definition, runtime, fallback)).toMatchObject({
      activeCases: 1,
      completedCases: 0,
      medianCycleMillis: 12_345,
      bottleneck: {
        fromState: "at_anchor",
        toState: "berthed",
        count: 2,
      },
    });

    expect(machineryRuntimeMonitorSummary(
      definition,
      runtime,
      fallback,
      "readiness-decision-object",
    )).toMatchObject({
      activeCases: 0,
      completedCases: 0,
      medianCycleMillis: null,
      bottleneck: null,
    });
  });

  it("validates metric view identity, formatting, and conditional-color thresholds", () => {
    const valid = createMachinerySampleProcess();
    const first = valid.analysis.metricViews[0]!;
    const invalid = {
      ...valid,
      analysis: {
        ...valid.analysis,
        activeMetricViewId: "missing-view",
        metricViews: [
          {
            ...first,
            format: { style: "number" as const, decimals: 4 as 0 },
            conditionalColoring: [
              { id: "same", operator: "gte" as const, threshold: Number.NaN, color: "red" as const },
              { id: "same", operator: "lt" as const, threshold: 2, color: "green" as const },
            ],
          },
          { ...first },
        ],
      },
    };

    expect(validateMachineryDefinition(invalid).map((issue) => issue.code)).toEqual([
      "invalid_metric_format",
      "invalid_metric_color_threshold",
      "duplicate_metric_color_rule",
      "duplicate_metric_view",
      "missing_active_metric_view",
    ]);
  });

  it("enriches changelog events with old state, durations, paths, and latest markers", () => {
    const events = enrichMachineryChangelog(createMachinerySampleChangelog());
    const portCall = events.filter((event) => event.processId === "SG-DEMO-PC-001");
    expect(portCall.map((event) => event.newState)).toEqual(["planned", "approaching", "at_anchor", "berthed", "cargo_operations", "departed", "completed"]);
    expect(portCall[1]?.oldState).toBe("planned");
    expect(portCall[1]?.path).toEqual(["planned", "approaching"]);
    expect(portCall.at(-1)?.latest).toBe(true);
    // The sample models completion as an Automation, so an external changelog
    // event without an Action Type RID must remain an unqualified state change.
    expect(portCall.at(-1)?.actionTypeRid).toBeUndefined();
    expect(portCall[0]?.stateDurationMillis).toBe(2 * 60 * 60 * 1000);
    expect(portCall[1]?.transitionDurationMillis).toBe(2 * 60 * 60 * 1000);
  });

  it("separates observed definitions from mined deviations", () => {
    const definition = createMachinerySampleProcess();
    const overlay = mineMachineryProcess(definition, enrichMachineryChangelog(createMachinerySampleChangelog()));
    expect(overlay.states.find((state) => state.value === "at_anchor")?.status).toBe("defined");
    expect(overlay.states.find((state) => state.value === "readiness_hold")?.status).toBe("discovered");
    expect(overlay.transitions.find((transition) => transition.toState === "readiness_hold")?.status).toBe("discovered");
  });

  it("accepts transition-only mining by materializing missing endpoint states", () => {
    const definition = createMachinerySampleProcess();
    const result = acceptMachineryMiningOverlay(definition, {
      states: [],
      transitions: [{
        id: "mined:port-call-object:planned:readiness_hold",
        processObjectId: "port-call-object",
        fromState: "planned",
        toState: "readiness_hold",
        count: 4,
        percentage: 1,
        status: "discovered",
      }],
      unobservedStateIds: [],
      unobservedTransitionIds: [],
    });

    expect(result.addedStateIds).toHaveLength(1);
    expect(result.definition.states).toContainEqual(expect.objectContaining({
      id: result.addedStateIds[0],
      value: "readiness_hold",
    }));
    expect(result.definition.transitions).toContainEqual(expect.objectContaining({
      id: "mined:port-call-object:planned:readiness_hold",
      kind: "action",
      inputStateIds: ["planned"],
      outputStateIds: [result.addedStateIds[0]],
    }));
    expect(result.definition.transitions.find(
      (transition) => transition.id === "mined:port-call-object:planned:readiness_hold",
    )?.actionTypeRid).toBeUndefined();
    expect(validateMachineryDefinition(result.definition)).toEqual([]);
  });

  it("keeps mined acceptance IDs collision-safe and preserves Action identity", () => {
    const definition = createMachinerySampleProcess();
    const result = acceptMachineryMiningOverlay({
      ...definition,
      states: [...definition.states, {
        id: "mined-port-call-object-reserved",
        containerId: "port-call-process",
        label: "Reserved",
        value: "already-defined",
        position: { x: 100, y: 100 },
      }],
    }, {
      states: [{
        id: "mined:port-call-object:reserved",
        processObjectId: "port-call-object",
        value: "reserved",
        count: 1,
        percentage: 1,
        status: "discovered",
      }],
      transitions: [{
        id: "assign-berth",
        processObjectId: "port-call-object",
        fromState: "reserved",
        toState: "berthed",
        count: 1,
        percentage: 1,
        status: "discovered",
        actionTypeRid: "sg.maritime.port_call.assign-berth",
      }],
      unobservedStateIds: [],
      unobservedTransitionIds: [],
    });

    expect(result.addedStateIds[0]).toBe("mined-port-call-object-reserved-2");
    expect(result.definition.transitions).toContainEqual(expect.objectContaining({
      id: "assign-berth-2",
      kind: "action",
      actionTypeRid: "sg.maritime.port_call.assign-berth",
    }));
  });

  it("mines current states from process objects without inventing transitions", () => {
    const base = createMachinerySampleProcess();
    const definition = {
      ...base,
      mining: { ...base.mining, source: "process" as const, include: "states" as const },
    };
    const overlay = mineMachineryProcess(
      definition,
      enrichMachineryChangelog(createMachinerySampleChangelog()),
      [{ processObjectId: base.processObjects[0]!.id, processId: "port-call-live", rootProcessId: "port-call-live", state: "readiness_hold" }],
    );

    expect(overlay.states.map((state) => state.value)).toEqual(["readiness_hold"]);
    expect(overlay.transitions).toEqual([]);
  });

  it("combines process-object states with log-object paths", () => {
    const base = createMachinerySampleProcess();
    const definition = { ...base, mining: { ...base.mining, source: "both" as const } };
    const overlay = mineMachineryProcess(
      definition,
      enrichMachineryChangelog(createMachinerySampleChangelog()),
      [{ processObjectId: base.processObjects[0]!.id, processId: "port-call-live", rootProcessId: "port-call-live", state: "readiness_hold" }],
    );

    expect(overlay.states.some((state) => state.value === "readiness_hold")).toBe(true);
    expect(overlay.transitions.length).toBeGreaterThan(0);
  });

  it("mines a cross-process Action by its governed Action type", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const crossProcessTransition = {
      id: "resolve-readiness-cross-process",
      label: "Resolve readiness",
      kind: "action" as const,
      containerId: "port-call-process",
      inputStateIds: ["at-anchor"],
      outputStateIds: ["decision-approved"],
      position: { x: 800, y: 400 },
      actionTypeRid: "action.resolve-readiness",
    };
    const definition = { ...base, transitions: [...base.transitions, crossProcessTransition] };
    const events: MachineryProcessLogEvent[] = [{
      eventId: "decision-action",
      processObjectId: "readiness-decision-object",
      processId: "decision-1",
      rootProcessId: "port-call-1",
      oldState: "assessing",
      newState: "approved",
      timestamp: "2026-08-13T00:00:00Z",
      latest: true,
      path: ["open", "assessing", "approved"],
      actionTypeRid: "action.resolve-readiness",
    }];

    expect(mineMachineryProcess(definition, events).transitions).toEqual(
      expect.arrayContaining([expect.objectContaining({
        id: crossProcessTransition.id,
        status: "defined",
        count: 1,
      })]),
    );
  });

  it("applies cumulative coverage only to transitions", () => {
    const base = createMachinerySampleProcess();
    const definition = {
      ...base,
      mining: { ...base.mining, thresholdMode: "cumulative" as const, threshold: 50 },
    };
    const events = enrichMachineryChangelog([
      changelog("1", "p1", "a", "2026-08-13T00:00:00Z"),
      changelog("2", "p1", "b", "2026-08-13T01:00:00Z"),
      changelog("3", "p2", "a", "2026-08-13T00:00:00Z"),
      changelog("4", "p2", "b", "2026-08-13T01:00:00Z"),
      changelog("5", "p3", "c", "2026-08-13T00:00:00Z"),
      changelog("6", "p3", "d", "2026-08-13T01:00:00Z"),
    ]);
    const overlay = mineMachineryProcess(definition, events);

    expect(overlay.states.map((state) => state.value).sort()).toEqual(["a", "b", "c", "d"]);
    expect(overlay.transitions).toHaveLength(1);
    expect(overlay.transitions[0]).toMatchObject({ fromState: "a", toState: "b", count: 2 });
  });

  it("returns no mined transitions when cumulative coverage is zero", () => {
    const base = createMachinerySampleProcess();
    const definition = {
      ...base,
      mining: { ...base.mining, thresholdMode: "cumulative" as const, threshold: 0 },
    };
    const events = enrichMachineryChangelog([
      changelog("1", "p1", "a", "2026-08-13T00:00:00Z"),
      changelog("2", "p1", "b", "2026-08-13T01:00:00Z"),
    ]);

    expect(mineMachineryProcess(definition, events).transitions).toEqual([]);
  });

  it("derives operational counts, cycle time, and bottleneck", () => {
    const definition = createMachinerySampleProcess();
    const summary = machineryMonitorSummary(definition, enrichMachineryChangelog(createMachinerySampleChangelog()));
    expect(summary.activeCases).toBe(2);
    expect(summary.completedCases).toBe(4);
    expect(summary.medianCycleMillis).toBeGreaterThan(0);
    expect(summary.bottleneck).not.toBeNull();
  });

  it("lays out the graph from left to right without mutating the input", () => {
    const definition = createMachinerySampleProcess();
    const originalPlannedX = definition.states[0]!.position.x;
    const laidOut = autoLayoutMachineryDefinition(definition);
    const planned = laidOut.states.find((state) => state.id === "planned")!;
    const approaching = laidOut.states.find((state) => state.id === "approaching")!;
    const completed = laidOut.states.find((state) => state.id === "completed")!;
    const readinessOpen = laidOut.states.find((state) => state.id === "decision-open")!;
    expect(completed.position.x).toBeGreaterThan(planned.position.x);
    expect(approaching.position.x - planned.position.x).toBeGreaterThanOrEqual(460);
    expect(planned.position.y).toBeLessThan(500);
    expect(readinessOpen.position.y).toBeGreaterThan(500);
    expect(definition.states[0]!.position.x).toBe(originalPlannedX);
    expect(laidOut.revision).toBe(definition.revision + 1);
  });

  it("collapses loops into bounded layers and honors the leftmost loop anchor", () => {
    const base = createMachinerySampleProcess();
    const cycleStates = new Set(["planned", "approaching", "at-anchor"]);
    const definition = {
      ...base,
      states: base.states
        .filter((state) => cycleStates.has(state.id))
        .map((state) => state.id === "at-anchor"
          ? { ...state, position: { x: 80, y: 360 } }
          : state.id === "approaching"
            ? { ...state, position: { x: 460, y: 160 } }
            : { ...state, position: { x: 900, y: 260 } }),
      transitions: [
        ...base.transitions.filter((transition) => transition.inputStateIds.every((id) => cycleStates.has(id))
          && transition.outputStateIds.every((id) => cycleStates.has(id))),
        {
          id: "loop-to-planned",
          containerId: "port-call-process",
          label: "Return to planned",
          kind: "automation" as const,
          inputStateIds: ["at-anchor"],
          outputStateIds: ["planned"],
          position: { x: 500, y: 400 },
          automation: { trigger: "object-change" as const },
        },
      ],
    };

    const laidOut = autoLayoutMachineryDefinition(definition);
    const positions = new Map(laidOut.states.map((state) => [state.id, state.position.x]));
    expect(positions.get("at-anchor")).toBeLessThan(positions.get("approaching")!);
    expect(positions.get("approaching")).toBeLessThan(positions.get("planned")!);
    expect(Math.max(...laidOut.states.map((state) => state.position.x))).toBeLessThan(1_200);
  });

  it("centers multi-state transitions horizontally and moves them to a clear lane", () => {
    const base = createMachinerySampleProcess();
    const multiStateTransition = {
      id: "multi-state-transition",
      containerId: "port-call-process",
      label: "Resolve either state",
      kind: "action" as const,
      inputStateIds: ["planned", "approaching"],
      outputStateIds: ["at-anchor", "berthed"],
      position: { x: 0, y: 0 },
    };
    const laidOut = autoLayoutMachineryDefinition({
      ...base,
      transitions: [...base.transitions, multiStateTransition],
    });
    const transition = laidOut.transitions.find((item) => item.id === multiStateTransition.id)!;
    const points = ["planned", "approaching", "at-anchor", "berthed"].map((id) =>
      laidOut.states.find((state) => state.id === id)!.position,
    );
    expect(transition.position.x).toBe(points.reduce((sum, point) => sum + point.x, 0) / points.length);
    const semanticCenterY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    expect(Math.abs(transition.position.y - semanticCenterY)).toBeGreaterThanOrEqual(100);
  });

  it("moves long-span transitions into a clear lane instead of covering an intermediate state", () => {
    const laidOut = autoLayoutMachineryDefinition(createMachinerySampleProcess());
    const directDeparture = laidOut.transitions.find(
      (transition) => transition.id === "clear-departure-direct",
    )!;
    const cargoOperations = laidOut.states.find(
      (state) => state.id === "cargo-operations",
    )!;

    expect(directDeparture.position.x).toBe(cargoOperations.position.x);
    expect(Math.abs(directDeparture.position.y - cargoOperations.position.y)).toBeGreaterThanOrEqual(100);
  });

  it("tracks graph topology without treating manual positions as structure", () => {
    const definition = createMachinerySampleProcess();
    const moved = {
      ...definition,
      states: definition.states.map((state, index) => index === 0
        ? { ...state, position: { x: state.position.x + 80, y: state.position.y + 20 } }
        : state),
    };
    const connected = {
      ...definition,
      transitions: definition.transitions.map((transition, index) => index === 0
        ? { ...transition, outputStateIds: [definition.states.at(-1)!.id] }
        : transition),
    };
    expect(machineryGraphTopologyKey(moved)).toBe(machineryGraphTopologyKey(definition));
    expect(machineryGraphTopologyKey(connected)).not.toBe(machineryGraphTopologyKey(definition));
  });
});

function changelog(eventId: string, processId: string, state: string, timestamp: string) {
  return {
    eventId,
    processObjectId: "port-call-object",
    processId,
    rootProcessId: processId,
    state,
    timestamp,
  };
}
