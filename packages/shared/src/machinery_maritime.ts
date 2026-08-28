import {
  type MachineryChangelogEvent,
  type MachineryProcessDefinition,
} from "./machinery.js";

export const SINGAPORE_MARITIME_PROJECT_ID =
  "project-singapore-maritime-operations-english-86949451";
export const SINGAPORE_PORT_CALL_MACHINERY_ID = "sg-port-call-lifecycle";

const PORT_CALL_CONTAINER = "port-call-process";
const READINESS_CONTAINER = "readiness-decision-process";

export function createSingaporePortCallMachineryDefinition(): MachineryProcessDefinition {
  return {
    processId: SINGAPORE_PORT_CALL_MACHINERY_ID,
    name: "Singapore port-call lifecycle",
    description:
      "Governed OCEANS-X port-call operations from planning through departure, including readiness decisions and process-log mining.",
    revision: 3,
    processObjects: [
      {
        id: "port-call-object",
        label: "Port call",
        objectTypeId: "PortCall",
        statePropertyId: "status",
        statePropertyEnumRid: "PortCall.status",
      },
      {
        id: "readiness-decision-object",
        label: "Readiness decision",
        objectTypeId: "DecisionCase",
        statePropertyId: "status",
        statePropertyEnumRid: "DecisionCase.status",
      },
    ],
    containers: [
      {
        id: PORT_CALL_CONTAINER,
        label: "Port call",
        processObjectId: "port-call-object",
      },
      {
        id: READINESS_CONTAINER,
        label: "Readiness decision",
        processObjectId: "readiness-decision-object",
        parentContainerId: PORT_CALL_CONTAINER,
        parentLink: {
          linkTypeId: "decision-portcall",
          direction: "incoming",
        },
        implicitTransition: {
          inputStateIds: ["at-anchor"],
          outputStateIds: ["berthed"],
        },
      },
    ],
    states: [
      state("planned", "Planned", "planned", 130, 220, { initial: true }),
      state("approaching", "Approaching", "approaching", 390, 220),
      state("at-anchor", "At anchor", "at_anchor", 650, 220),
      state("berthed", "Berthed", "berthed", 910, 220),
      state(
        "cargo-operations",
        "Cargo operations",
        "cargo_operations",
        1170,
        220,
      ),
      state("departed", "Departed", "departed", 1430, 220),
      state("completed", "Completed", "completed", 1690, 160, {
        terminal: true,
      }),
      state("cancelled", "Cancelled", "cancelled", 650, 390, {
        terminal: true,
      }),
      state("decision-open", "Open", "open", 650, 590, {
        containerId: READINESS_CONTAINER,
        initial: true,
      }),
      state("decision-assessing", "Assessing", "assessing", 940, 590, {
        containerId: READINESS_CONTAINER,
      }),
      state("decision-approved", "Approved", "approved", 1230, 540, {
        containerId: READINESS_CONTAINER,
        terminal: true,
      }),
      state("decision-escalated", "Escalated", "escalated", 1230, 650, {
        containerId: READINESS_CONTAINER,
        terminal: true,
      }),
    ],
    transitions: [
      action(
        "confirm-plan",
        "Confirm arrival plan",
        "planned",
        "approaching",
        260,
        220,
      ),
      action(
        "record-anchor",
        "Record anchorage",
        "approaching",
        "at-anchor",
        520,
        220,
      ),
      action("assign-berth", "Assign berth", "at-anchor", "berthed", 780, 220),
      action(
        "start-operations",
        "Start cargo operations",
        "berthed",
        "cargo-operations",
        1040,
        220,
      ),
      action(
        "clear-departure",
        "Clear departure",
        "cargo-operations",
        "departed",
        1300,
        220,
      ),
      action(
        "clear-departure-direct",
        "Clear departure without cargo handling",
        "berthed",
        "departed",
        1170,
        330,
      ),
      automation(
        "complete-call",
        "Complete port call",
        "departed",
        "completed",
        1560,
        190,
      ),
      action(
        "cancel-call",
        "Cancel port call",
        "planned",
        "cancelled",
        390,
        340,
      ),
      action(
        "open-assessment",
        "Request readiness assessment",
        "decision-open",
        "decision-assessing",
        795,
        590,
        READINESS_CONTAINER,
      ),
      action(
        "approve-resolution",
        "Approve resolution",
        "decision-assessing",
        "decision-approved",
        1085,
        550,
        READINESS_CONTAINER,
      ),
      action(
        "escalate-resolution",
        "Escalate resolution",
        "decision-assessing",
        "decision-escalated",
        1085,
        640,
        READINESS_CONTAINER,
      ),
    ],
    logBindings: [
      {
        id: "port-call-process-log",
        processObjectId: "port-call-object",
        logObjectTypeId: "PortCallProcessLog",
        fields: {
          logId: "logId",
          processId: "portCallId",
          oldState: "oldState",
          newState: "newState",
          timestamp: "occurredAt",
          latest: "isLatest",
          durationMillis: "durationMillis",
          path: "path",
          actionTypeRid: "actionTypeRid",
          owningRid: "owningRid",
        },
      },
    ],
    mining: {
      // The log is the canonical temporal source for the Singapore demo.
      // Process Objects expose only the current state and cannot explain
      // transitions or duration, so keep mining aligned with the governed
      // Process Log contract used by the deployment audit.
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
          format: {
            style: "number",
            decimals: 0,
            compact: true,
          },
        },
        {
          id: "current-count",
          label: "Current count",
          nodeMetric: "current-count",
          format: {
            style: "number",
            decimals: 0,
            compact: true,
          },
        },
        {
          id: "historical-duration",
          label: "Historical duration",
          nodeMetric: "historical-duration",
          edgeMetric: "median-duration",
          format: {
            style: "duration",
            decimals: 1,
          },
          conditionalColoring: [
            {
              id: "historical-duration-critical",
              operator: "gte",
              threshold: 86_400_000,
              color: "red",
            },
            {
              id: "historical-duration-warning",
              operator: "gte",
              threshold: 43_200_000,
              color: "orange",
            },
          ],
        },
        {
          id: "current-duration",
          label: "Current duration",
          nodeMetric: "current-duration",
          format: {
            style: "duration",
            decimals: 1,
          },
          conditionalColoring: [
            {
              id: "current-duration-critical",
              operator: "gte",
              threshold: 86_400_000,
              color: "red",
            },
            {
              id: "current-duration-warning",
              operator: "gte",
              threshold: 43_200_000,
              color: "orange",
            },
          ],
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
      focusedContainerId: PORT_CALL_CONTAINER,
    },
  };
}

export function createSingaporePortCallChangelog(): MachineryChangelogEvent[] {
  return [
    ...path(
      "SG-DEMO-PC-001",
      "2026-07-20T01:00:00Z",
      [
        "planned",
        "approaching",
        "at_anchor",
        "berthed",
        "cargo_operations",
        "departed",
        "completed",
      ],
      [0, 2, 7, 12, 21, 31, 34],
    ),
    ...path(
      "SG-DEMO-PC-002",
      "2026-07-20T02:00:00Z",
      [
        "planned",
        "approaching",
        "at_anchor",
        "berthed",
        "cargo_operations",
        "departed",
        "completed",
      ],
      [0, 1, 3, 6, 11, 18, 20],
    ),
    ...path(
      "SG-DEMO-PC-003",
      "2026-07-20T03:00:00Z",
      [
        "planned",
        "approaching",
        "at_anchor",
        "readiness_hold",
        "at_anchor",
        "berthed",
        "cargo_operations",
      ],
      [0, 3, 9, 15, 22, 31, 38],
    ),
    ...path(
      "SG-DEMO-PC-004",
      "2026-07-20T04:00:00Z",
      [
        "planned",
        "approaching",
        "at_anchor",
        "berthed",
        "cargo_operations",
        "departed",
      ],
      [0, 2, 5, 9, 15, 24],
    ),
    ...path(
      "SG-DEMO-PC-005",
      "2026-07-19T04:30:00Z",
      [
        "planned",
        "approaching",
        "at_anchor",
        "berthed",
        "cargo_operations",
        "departed",
        "completed",
      ],
      [0, 1, 2, 4, 9, 16, 18],
    ),
    ...path(
      "SG-DEMO-PC-006",
      "2026-07-20T05:00:00Z",
      ["planned", "approaching", "cancelled"],
      [0, 4, 8],
    ),
  ];
}

function state(
  id: string,
  label: string,
  value: string,
  x: number,
  y: number,
  options: { containerId?: string; initial?: boolean; terminal?: boolean } = {},
) {
  return {
    id,
    label,
    value,
    containerId: options.containerId ?? PORT_CALL_CONTAINER,
    position: { x, y },
    ...(options.initial ? { initial: true } : {}),
    ...(options.terminal ? { terminal: true } : {}),
  };
}

function action(
  id: string,
  label: string,
  input: string,
  output: string,
  x: number,
  y: number,
  containerId = PORT_CALL_CONTAINER,
) {
  return {
    id,
    label,
    kind: "action" as const,
    containerId,
    inputStateIds: [input],
    outputStateIds: [output],
    position: { x, y },
    actionTypeRid: `sg.maritime.port_call.${id}`,
  };
}

function automation(
  id: string,
  label: string,
  input: string,
  output: string,
  x: number,
  y: number,
) {
  return {
    id,
    label,
    kind: "automation" as const,
    containerId: PORT_CALL_CONTAINER,
    inputStateIds: [input],
    outputStateIds: [output],
    position: { x, y },
    automation: {
      trigger: "object-change" as const,
      effects: [{
        id: `${id}-notification`,
        kind: "notification" as const,
        target: "Singapore Port Call Coordination Cell",
        subject: "Port call readiness changed",
      }],
    },
  };
}

function path(
  processId: string,
  start: string,
  states: string[],
  hourOffsets: number[],
): MachineryChangelogEvent[] {
  const startMillis = Date.parse(start);
  return states.map((stateValue, index) => ({
    eventId: `${processId}-${String(index + 1).padStart(2, "0")}`,
    processObjectId: "port-call-object",
    processId,
    rootProcessId: processId,
    state: stateValue,
    timestamp: new Date(
      startMillis + (hourOffsets[index] ?? index) * 3_600_000,
    ).toISOString(),
    ...(index ? { actionTypeRid: actionRidForState(stateValue) } : {}),
    owningRid: "Singapore Port Call Coordination Cell",
  }));
}

function actionRidForState(state: string): string | undefined {
  return (
    {
      approaching: "sg.maritime.port_call.confirm-plan",
      at_anchor: "sg.maritime.port_call.record-anchor",
      berthed: "sg.maritime.port_call.assign-berth",
      cargo_operations: "sg.maritime.port_call.start-operations",
      departed: "sg.maritime.port_call.clear-departure",
      cancelled: "sg.maritime.port_call.cancel-call",
    } as Record<string, string>
  )[state];
}
