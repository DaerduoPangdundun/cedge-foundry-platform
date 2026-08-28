export {
  createSingaporePortCallChangelog as createMachinerySampleChangelog,
  createSingaporePortCallMachineryDefinition as createMachinerySampleProcess
} from "#shared/machinery-maritime";

import type { MachineryProcessDefinition } from "#shared/machinery";

/** Official new-resource state: an empty canvas with the four canonical metric views. */
export function createBlankMachineryProcess(): MachineryProcessDefinition {
  return {
    processId: "untitled-machinery-process",
    name: "Untitled Machinery process",
    description: "",
    revision: 0,
    processObjects: [],
    containers: [],
    states: [],
    transitions: [],
    logBindings: [],
    mining: {
      source: "log",
      include: "both",
      thresholdMode: "cumulative",
      threshold: 100,
      excludedElementIds: [],
    },
    analysis: {
      metricViews: [
        {
          id: "historical-count",
          label: "Historical count",
          nodeMetric: "historical-count",
          edgeMetric: "transition-count",
          sankeyEdges: true,
          format: { style: "number", decimals: 0, compact: true },
        },
        {
          id: "current-count",
          label: "Current count",
          nodeMetric: "current-count",
          format: { style: "number", decimals: 0, compact: true },
        },
        {
          id: "historical-duration",
          label: "Historical duration",
          nodeMetric: "historical-duration",
          edgeMetric: "median-duration",
          format: { style: "duration", decimals: 1 },
        },
        {
          id: "current-duration",
          label: "Current duration",
          nodeMetric: "current-duration",
          format: { style: "duration", decimals: 1 },
        },
      ],
      activeMetricViewId: "historical-count",
      conformanceFiltering: true,
      showTransitionNodes: true,
      showSubprocesses: true,
      showDeviations: false,
      includeDeviationsInOutput: false,
      nodeSelection: "current",
      edgeSelection: "ever",
    },
    layout: {
      autoLayout: true,
      orientation: "left-to-right",
    },
  };
}
