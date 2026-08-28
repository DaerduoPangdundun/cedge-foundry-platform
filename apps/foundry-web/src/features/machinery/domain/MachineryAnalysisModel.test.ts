import { describe, expect, it } from "vitest";
import type { MachineryProcessLogEvent } from "#shared/machinery";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import { enrichMachineryChangelog } from "./MachineryProcessModel";
import {
  formatMachineryMetricValue,
  machineryAnalysisOutputProcessIds,
  machineryAnalysisPopulation,
  machineryConformance,
  machineryDisplayDefinition,
  machineryDurationDistribution,
  machinerySelectionProcessIds,
  machineryMetricConditionalColor,
  machineryStateMetric,
  machineryStateMetricMatrix,
  machineryTransitionFrequency,
  machineryTransitionMetric,
} from "./MachineryAnalysisModel";

describe("MachineryAnalysisModel", () => {
  it("renders bounded duration ranges and an open-ended final bucket", () => {
    const events: MachineryProcessLogEvent[] = [
      {
        eventId: "event-1",
        processObjectId: "port-call-object",
        processId: "port-call-1",
        rootProcessId: "port-call-1",
        newState: "at_anchor",
        timestamp: "2026-08-13T00:00:00.000Z",
        latest: false,
        path: ["at_anchor"],
      },
      {
        eventId: "event-2",
        processObjectId: "port-call-object",
        processId: "port-call-1",
        rootProcessId: "port-call-1",
        oldState: "at_anchor",
        newState: "departed",
        timestamp: "2026-08-13T04:00:00.000Z",
        latest: true,
        path: ["at_anchor", "departed"],
      },
    ];

    const buckets = machineryDurationDistribution(events, 2);

    expect(buckets.map((bucket) => bucket.label)).toEqual(["0h–2h", "2h+"]);
    expect(buckets[1]?.label).not.toContain("–+");
  });

  it("uses the selected state's dwell duration instead of the whole process cycle", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const events = enrichMachineryChangelog([
      {
        eventId: "duration-p1-1",
        processObjectId: "port-call-object",
        processId: "p1",
        rootProcessId: "p1",
        state: "at_anchor",
        timestamp: "2026-08-13T00:00:00Z",
      },
      {
        eventId: "duration-p1-2",
        processObjectId: "port-call-object",
        processId: "p1",
        rootProcessId: "p1",
        state: "berthed",
        timestamp: "2026-08-13T01:00:00Z",
      },
      {
        eventId: "duration-p1-3",
        processObjectId: "port-call-object",
        processId: "p1",
        rootProcessId: "p1",
        state: "departed",
        timestamp: "2026-08-13T04:00:00Z",
      },
      {
        eventId: "duration-p2-1",
        processObjectId: "port-call-object",
        processId: "p2",
        rootProcessId: "p2",
        state: "at_anchor",
        timestamp: "2026-08-13T00:00:00Z",
      },
      {
        eventId: "duration-p2-2",
        processObjectId: "port-call-object",
        processId: "p2",
        rootProcessId: "p2",
        state: "berthed",
        timestamp: "2026-08-13T05:00:00Z",
      },
    ]);
    const berthed = definition.states.find((state) => state.value === "berthed")!;

    const distribution = machineryDurationDistribution(events, 2, {
      definition,
      selection: { kind: "state", id: berthed.id },
    });

    expect(distribution.flatMap((bucket) => bucket.processIds)).toEqual(["p1"]);
    expect(distribution[1]?.processIds).toEqual(["p1"]);
  });

  it("uses current-state and configured last-transition semantics for graph selection", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const selectionEvents = enrichMachineryChangelog([
      {
        eventId: "a-1",
        processObjectId: "port-call-object",
        processId: "a",
        rootProcessId: "a",
        state: "at_anchor",
        timestamp: "2026-08-01T00:00:00Z",
      },
      {
        eventId: "a-2",
        processObjectId: "port-call-object",
        processId: "a",
        rootProcessId: "a",
        state: "berthed",
        timestamp: "2026-08-01T01:00:00Z",
      },
      {
        eventId: "b-1",
        processObjectId: "port-call-object",
        processId: "b",
        rootProcessId: "b",
        state: "at_anchor",
        timestamp: "2026-08-01T02:00:00Z",
      },
    ]);
    const atAnchor = definition.states.find(
      (candidate) => candidate.value === "at_anchor",
    )!;
    expect(
      machinerySelectionProcessIds(definition, selectionEvents, {
        kind: "state",
        id: atAnchor.id,
      }),
    ).toEqual(["b"]);

    const transition = definition.transitions.find((candidate) => {
      const input = definition.states.find(
        (state) => state.id === candidate.inputStateIds[0],
      );
      const output = definition.states.find(
        (state) => state.id === candidate.outputStateIds[0],
      );
      return input?.value === "at_anchor" && output?.value === "berthed";
    })!;
    expect(
      machinerySelectionProcessIds(definition, selectionEvents, {
        kind: "transition",
        id: transition.id,
      }),
    ).toEqual(["a"]);
  });

  it("uses governed Action identity for cross-process transition selection and metrics", () => {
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
    const definition = {
      ...base,
      transitions: [...base.transitions, crossProcessTransition],
      analysis: {
        ...base.analysis,
        edgeSelection: "ever" as const,
        metricViews: base.analysis.metricViews.map((view) => (
          view.id === base.analysis.activeMetricViewId
            ? { ...view, edgeMetric: "transition-count" as const }
            : view
        )),
      },
    };
    const events: MachineryProcessLogEvent[] = [{
      eventId: "decision-action",
      processObjectId: "readiness-decision-object",
      processId: "decision-1",
      rootProcessId: "port-call-1",
      oldState: "assessing",
      newState: "approved",
      timestamp: "2026-08-13T00:00:00Z",
      latest: true,
      transitionDurationMillis: 3_600_000,
      path: ["open", "assessing", "approved"],
      actionTypeRid: "action.resolve-readiness",
    }];

    expect(machinerySelectionProcessIds(definition, events, {
      kind: "transition",
      id: crossProcessTransition.id,
    })).toEqual(["port-call-1"]);
    expect(machineryTransitionFrequency(definition, events, crossProcessTransition.id)).toBe(1);
    expect(machineryTransitionMetric(definition, events, crossProcessTransition.id)).toBe(1);
  });

  it("treats a cross-process governed Action as conforming on every touched process", () => {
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
    const definition = {
      ...base,
      transitions: [...base.transitions, crossProcessTransition],
    };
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

    expect(machineryConformance(definition, events).deviating).toBe(0);
    expect(machineryConformance(definition, events).conforming).toBe(1);
  });

  it("does not treat a stale Action RID on an Automation as governed identity", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const automation = base.transitions.find(
      (candidate) => candidate.kind === "automation",
    )!;
    const definition = {
      ...base,
      transitions: base.transitions.map((transition) => transition.id === automation.id
        ? { ...transition, actionTypeRid: "stale.automation-rid" }
        : transition),
    };
    const event: MachineryProcessLogEvent = {
      eventId: "stale-automation-event",
      processObjectId: "port-call-object",
      processId: "port-call-1",
      rootProcessId: "port-call-1",
      oldState: "approaching",
      newState: "completed",
      timestamp: "2026-08-13T00:00:00Z",
      latest: true,
      path: ["approaching", "completed"],
      actionTypeRid: "stale.automation-rid",
    };

    expect(machineryConformance(definition, [event]).deviatingProcessIds).toEqual([
      "port-call-1",
    ]);
    expect(machineryTransitionFrequency(definition, [event], automation.id)).toBe(0);
  });

  it("lets path selection override graph and duration while duration intersects graph", () => {
    expect(machineryAnalysisOutputProcessIds({
      allProcessIds: ["a", "b", "c", "d"],
      graphProcessIds: ["a"],
      durationProcessIdGroups: [["a", "b"]],
      pathProcessIdGroups: [["b"], ["d"]],
    })).toEqual(["b", "d"]);
    expect(machineryAnalysisOutputProcessIds({
      allProcessIds: ["a", "b", "c"],
      graphProcessIds: ["a", "b"],
      durationProcessIdGroups: [["b", "c"]],
    })).toEqual(["b"]);
  });

  it("keeps deviation visibility independent from metric and ObjectSet membership", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const definition = {
      ...base,
      analysis: {
        ...base.analysis,
        conformanceFiltering: true,
        showDeviations: true,
        includeDeviationsInOutput: false,
      },
    };
    const populationEvents = enrichMachineryChangelog([
      {
        eventId: "conforming-1",
        processObjectId: "port-call-object",
        processId: "conforming",
        rootProcessId: "conforming",
        state: "at_anchor",
        timestamp: "2026-08-01T00:00:00Z",
      },
      {
        eventId: "deviating-1",
        processObjectId: "port-call-object",
        processId: "deviating",
        rootProcessId: "deviating",
        state: "unexpected_hold",
        timestamp: "2026-08-01T01:00:00Z",
      },
    ]);

    const population = machineryAnalysisPopulation(definition, populationEvents);

    expect(population.visibleEvents.map((event) => event.processId)).toEqual([
      "conforming",
      "deviating",
    ]);
    expect(population.metricEvents.map((event) => event.processId)).toEqual([
      "conforming",
    ]);
    expect(population.outputBaselineProcessIds).toEqual(["conforming"]);
  });

  it("projects root-only and focused subprocess graphs from one definition", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const root = base.containers.find((container) => !container.parentContainerId)!;
    const child = {
      id: "container-clearance",
      label: "Clearance",
      processObjectId: base.processObjects[0]!.id,
      parentContainerId: root.id,
      parentLink: { linkTypeId: "portcall-clearance", direction: "outgoing" as const },
    };
    const childState = {
      id: "state-clearance",
      containerId: child.id,
      label: "Clearance review",
      value: "clearance_review",
      position: { x: 200, y: 200 },
    };
    const definition = {
      ...base,
      containers: [...base.containers, child],
      states: [...base.states, childState],
      analysis: { ...base.analysis, showSubprocesses: false },
      layout: { ...base.layout, focusedContainerId: undefined },
    };

    expect(
      machineryDisplayDefinition(definition).states.some(
        (state) => state.id === childState.id,
      ),
    ).toBe(false);
    const collapsed = machineryDisplayDefinition({
      ...base,
      analysis: { ...base.analysis, showSubprocesses: false },
      layout: { ...base.layout, focusedContainerId: undefined },
    });
    expect(collapsed.transitions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "implicit-subprocess:readiness-decision-process",
        inputStateIds: ["at-anchor"],
        outputStateIds: ["berthed"],
      }),
    ]));
    expect(
      machineryDisplayDefinition({
        ...definition,
        layout: { ...definition.layout, focusedContainerId: child.id },
      }).states.map((state) => state.id),
    ).toEqual([childState.id]);
  });

  it("computes configured edge metrics and Sankey frequencies from governed transitions", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const transition = base.transitions.find((candidate) => {
      const input = base.states.find((state) => state.id === candidate.inputStateIds[0]);
      const output = base.states.find((state) => state.id === candidate.outputStateIds[0]);
      return input?.value === "at_anchor" && output?.value === "berthed";
    })!;
    const transitionEvents = enrichMachineryChangelog([
      {
        eventId: "metric-1",
        processObjectId: "port-call-object",
        processId: "metric-case",
        rootProcessId: "metric-case",
        state: "at_anchor",
        timestamp: "2026-08-01T00:00:00Z",
      },
      {
        eventId: "metric-2",
        processObjectId: "port-call-object",
        processId: "metric-case",
        rootProcessId: "metric-case",
        state: "berthed",
        timestamp: "2026-08-01T02:00:00Z",
      },
    ]);
    const activeMetricViewId = base.analysis.activeMetricViewId;
    const withCount = {
      ...base,
      analysis: {
        ...base.analysis,
        metricViews: base.analysis.metricViews.map((view) =>
          view.id === activeMetricViewId
            ? { ...view, edgeMetric: "transition-count" as const, sankeyEdges: true }
            : view,
        ),
      },
    };

    expect(machineryTransitionFrequency(withCount, transitionEvents, transition.id)).toBe(1);
    expect(machineryTransitionMetric(withCount, transitionEvents, transition.id)).toBe(1);

    const withMedian = {
      ...withCount,
      analysis: {
        ...withCount.analysis,
        metricViews: withCount.analysis.metricViews.map((view) =>
          view.id === activeMetricViewId
            ? { ...view, edgeMetric: "median-duration" as const }
            : view,
        ),
      },
    };
    expect(machineryTransitionMetric(withMedian, transitionEvents, transition.id)).toBe(7_200_000);
  });

  it("uses process-object observations for current metrics, conformance, and node output", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const currentCountView = base.analysis.metricViews.find(
      (view) => view.nodeMetric === "current-count",
    )!;
    const definition = {
      ...base,
      mining: { ...base.mining, source: "process" as const, include: "states" as const },
      analysis: {
        ...base.analysis,
        activeMetricViewId: currentCountView.id,
      },
    };
    const observations = [
      {
        processObjectId: definition.processObjects[0]!.id,
        processId: "port-call-current",
        rootProcessId: "port-call-current",
        state: "berthed",
      },
      {
        processObjectId: definition.processObjects[0]!.id,
        processId: "port-call-deviation",
        rootProcessId: "port-call-deviation",
        state: "unexpected_hold",
      },
    ];
    const berthed = definition.states.find((state) => state.value === "berthed")!;

    expect(machineryStateMetric(definition, [], "berthed", observations)).toBe(1);
    expect(
      machineryStateMetricMatrix(definition, [], observations)
        .get(currentCountView.id)
        ?.get(berthed.id),
    ).toBe(1);
    expect(
      machinerySelectionProcessIds(
        definition,
        [],
        { kind: "state", id: berthed.id },
        observations,
      ),
    ).toEqual(["port-call-current"]);
    const population = machineryAnalysisPopulation(definition, [], observations);
    expect(population.conformance.deviatingProcessIds).toEqual(["port-call-deviation"]);
    expect(population.outputBaselineProcessIds).toEqual(["port-call-current"]);
  });

  it("scopes identical state values by process object and returns root-process output", () => {
    const base = createSingaporePortCallMachineryDefinition();
    const currentCountView = base.analysis.metricViews.find(
      (view) => view.nodeMetric === "current-count",
    )!;
    const decisionState = base.states.find((state) => state.id === "decision-open")!;
    const rootState = base.states.find((state) => state.id === "berthed")!;
    const definition = {
      ...base,
      states: base.states.map((state) =>
        state.id === decisionState.id ? { ...state, value: rootState.value } : state,
      ),
      mining: { ...base.mining, source: "process" as const, include: "states" as const },
      analysis: { ...base.analysis, activeMetricViewId: currentCountView.id },
    };
    const observations = [
      {
        processObjectId: "port-call-object",
        processId: "port-call-1",
        rootProcessId: "port-call-1",
        state: "berthed",
      },
      {
        processObjectId: "readiness-decision-object",
        processId: "decision-1",
        rootProcessId: "port-call-1",
        state: "berthed",
      },
    ];

    const matrix = machineryStateMetricMatrix(definition, [], observations);
    expect(matrix.get(currentCountView.id)?.get(rootState.id)).toBe(1);
    expect(matrix.get(currentCountView.id)?.get(decisionState.id)).toBe(1);
    expect(machinerySelectionProcessIds(
      definition,
      [],
      { kind: "state", id: decisionState.id },
      observations,
    )).toEqual(["port-call-1"]);
  });

  it("applies ordered conditional colors and configured numerical formatting", () => {
    const view = {
      id: "sla-view",
      label: "SLA duration",
      nodeMetric: "historical-duration" as const,
      format: {
        style: "duration" as const,
        decimals: 1 as const,
      },
      conditionalColoring: [
        { id: "critical", operator: "gte" as const, threshold: 86_400_000, color: "red" as const },
        { id: "warning", operator: "gte" as const, threshold: 43_200_000, color: "orange" as const },
      ],
    };

    expect(machineryMetricConditionalColor(view, 90_000_000)).toBe("#cd4246");
    expect(machineryMetricConditionalColor(view, 50_000_000)).toBe("#c87619");
    expect(machineryMetricConditionalColor(view, 10_000_000)).toBeUndefined();
    expect(formatMachineryMetricValue(view, 90_000_000)).toBe("1.0d");
    expect(formatMachineryMetricValue({
      ...view,
      nodeMetric: "historical-count",
      format: { style: "number", decimals: 1, compact: true },
    }, 12_500)).toBe("12.5K");
  });
});
