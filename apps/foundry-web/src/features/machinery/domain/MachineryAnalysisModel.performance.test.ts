import { describe, expect, it } from "vitest";
import type { MachineryProcessLogEvent } from "#shared/machinery";
import { createMachinerySampleProcess } from "./MachinerySampleProcess";
import { machineryStateMetricMatrix } from "./MachineryAnalysisModel";

describe("MachineryAnalysisModel bounded aggregation", () => {
  it("aggregates all metric views across the 100,000-event interactive limit in one pass", () => {
    const definition = createMachinerySampleProcess();
    const stateValues = definition.states.slice(0, 5).map((state) => state.value);
    const events: MachineryProcessLogEvent[] = [];
    const caseCount = 20_000;
    const baseTimestamp = Date.parse("2026-08-01T00:00:00.000Z");
    for (let caseIndex = 0; caseIndex < caseCount; caseIndex += 1) {
      for (let stateIndex = 0; stateIndex < stateValues.length; stateIndex += 1) {
        events.push({
          eventId: `event-${caseIndex}-${stateIndex}`,
          processObjectId: definition.processObjects[0]!.id,
          processId: `case-${caseIndex}`,
          rootProcessId: `case-${caseIndex}`,
          ...(stateIndex ? { oldState: stateValues[stateIndex - 1] } : {}),
          newState: stateValues[stateIndex]!,
          timestamp: new Date(baseTimestamp + stateIndex * 3_600_000).toISOString(),
          latest: stateIndex === stateValues.length - 1,
          ...(stateIndex < stateValues.length - 1 ? { stateDurationMillis: 3_600_000 } : {}),
          path: stateValues.slice(0, stateIndex + 1),
        });
      }
    }

    const startedAt = performance.now();
    const matrix = machineryStateMetricMatrix(definition, events);
    const elapsedMs = performance.now() - startedAt;
    const historicalCountView = definition.analysis.metricViews.find(
      (view) => view.nodeMetric === "historical-count",
    )!;
    const currentCountView = definition.analysis.metricViews.find(
      (view) => view.nodeMetric === "current-count",
    )!;

    expect(events).toHaveLength(100_000);
    expect(matrix.get(historicalCountView.id)?.get(definition.states[0]!.id)).toBe(caseCount);
    expect(matrix.get(currentCountView.id)?.get(definition.states[4]!.id)).toBe(caseCount);
    expect(elapsedMs).toBeLessThan(5_000);
  });
});
