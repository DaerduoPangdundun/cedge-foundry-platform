import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MACHINERY_DEFINITION_FILE_NAME,
  MACHINERY_RESOURCE_TYPE,
  machineryRootProcessIdentity,
} from "#shared/machinery";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";

const apiPostMock = vi.hoisted(() => vi.fn());
const apiGetMock = vi.hoisted(() => vi.fn());
const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/api", () => ({
  apiFetch: apiFetchMock,
  apiGet: apiGetMock,
  apiPost: apiPostMock,
}));

import {
  analyzeMachineryRuntime,
  createMachineryResource,
  exploreMachineryRuntime,
  mineMachineryRuntime,
  listMachinerySavedObjectSets,
  loadMachineryProjectResource,
  loadMachineryWorkspace,
  machineryChangelogFromObjectRecords,
  machineryProcessObservationsFromObjectRecords,
  preflightMachineryRuntime,
  queryMachineryRuntimeProcessOutput,
} from "./machineryResourceClient";

describe("machineryResourceClient", () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiPostMock.mockReset();
    apiGetMock.mockReset();
  });

  it("resolves a deep-linked Machinery resource through the governed project API", async () => {
    apiGetMock.mockResolvedValueOnce({
      resource: {
        projectId: "project singapore",
        resourceId: "machinery/singapore",
        resourceType: MACHINERY_RESOURCE_TYPE,
      },
    });

    const resource = await loadMachineryProjectResource(
      "project singapore",
      "machinery/singapore",
    );

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/projects/project%20singapore/resources/machinery%2Fsingapore",
      { signal: undefined },
    );
    expect(resource.resourceId).toBe("machinery/singapore");
  });

  it("rejects a deep link that does not resolve to a Machinery resource", async () => {
    apiGetMock.mockResolvedValueOnce({
      resource: {
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop",
      },
    });

    await expect(loadMachineryProjectResource("project-one", "workshop-one"))
      .rejects.toThrow("is not a Machinery process");
  });

  it("lists project-scoped Saved ObjectSets for standalone root inputs", async () => {
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      kind: "saved_object_sets",
      objectSets: [{ objectSetId: "set-port-calls", name: "Singapore port calls", total: 12 }],
    });

    const objectSets = await listMachinerySavedObjectSets("project singapore");

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/object-sets/saved?projectId=project%20singapore&limit=100",
      { signal: undefined },
    );
    expect(objectSets).toHaveLength(1);
    expect(objectSets[0]?.objectSetId).toBe("set-port-calls");
  });

  it("calls the governed server runtime with exact root ObjectSet bindings", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "machinery_runtime_preflight",
      conformance: { enabled: true },
    });

    await preflightMachineryRuntime(
      "project singapore",
      "machinery/singapore",
      {
        "port-call-object": "set-port-calls",
        "vessel-visit-object": "set-vessel-visits",
      },
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/machinery/runtime/preflight?projectId=project%20singapore&resourceId=machinery%2Fsingapore&resourceType=runtime-machinery",
      {
        rootInputs: [
          { processObjectId: "port-call-object", objectSetId: "set-port-calls" },
          { processObjectId: "vessel-visit-object", objectSetId: "set-vessel-visits" },
        ],
      },
      { signal: undefined },
    );
  });

  it("requests compact server-side Machinery analysis through the canonical runtime route", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "machinery_runtime_analysis",
      stateMetrics: [],
      transitionMetrics: [],
      actionMetrics: [],
      medianCycleMillis: null,
    });

    await analyzeMachineryRuntime(
      "project singapore",
      "machinery/singapore",
      { "port-call-object": "set-port-calls" },
      { conformanceFiltering: false },
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/machinery/runtime/analyze?projectId=project%20singapore&resourceId=machinery%2Fsingapore&resourceType=runtime-machinery",
      {
        rootInputs: [{ processObjectId: "port-call-object", objectSetId: "set-port-calls" }],
        conformanceFiltering: false,
      },
      { signal: undefined },
    );
  });

  it("requests focused path and duration exploration from the server", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "machinery_runtime_explore",
      capabilities: {
        paths: { available: true },
        duration: { available: true },
      },
      paths: [],
      duration: [],
    });

    await exploreMachineryRuntime(
      "project singapore",
      "machinery/singapore",
      { "port-call-object": "set-port-calls" },
      "port-call-object",
      {
        graphSelection: { kind: "state", id: "at-anchor" },
        conformanceFiltering: true,
        durationBucketCount: 6,
      },
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/machinery/runtime/explore?projectId=project%20singapore&resourceId=machinery%2Fsingapore&resourceType=runtime-machinery",
      {
        rootInputs: [{ processObjectId: "port-call-object", objectSetId: "set-port-calls" }],
        focusedProcessObjectId: "port-call-object",
        graphSelection: { kind: "state", id: "at-anchor" },
        conformanceFiltering: true,
        durationBucketCount: 6,
      },
      { signal: undefined },
    );
  });

  it("requests server-side mining without inventing a root ObjectSet input", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "machinery_runtime_mining",
      states: [],
      transitions: [],
      unobservedStateIds: [],
      unobservedTransitionIds: [],
    });

    await mineMachineryRuntime(
      "project singapore",
      "machinery/singapore",
      {
        mining: {
          source: "log",
          include: "both",
          thresholdMode: "cumulative",
          threshold: 100,
          excludedElementIds: ["noisy-state"],
        },
      },
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/machinery/runtime/mine?projectId=project%20singapore&resourceId=machinery%2Fsingapore&resourceType=runtime-machinery",
      {
        mining: {
          source: "log",
          include: "both",
          thresholdMode: "cumulative",
          threshold: 100,
          excludedElementIds: ["noisy-state"],
        },
      },
      { signal: undefined },
    );
  });

  it("requests the exact server-backed output page owned by one process", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "machinery_runtime_process_output",
      records: [],
    });

    await queryMachineryRuntimeProcessOutput(
      "project singapore",
      "machinery/singapore",
      { "port-call-object": "set-port-calls" },
      "readiness-decision-object",
      {
        nodeSelection: "ever",
        edgeSelection: "last",
        graphSelection: { kind: "state", id: "at-anchor" },
        focusedProcessObjectId: "port-call-object",
        selectedPaths: [["planned", "at_anchor"]],
        selectedDurationRanges: [{ minInclusive: 1_000, maxExclusive: 2_000 }],
        limit: 250,
        cursor: "next/output",
      },
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/machinery/runtime/output?projectId=project%20singapore&resourceId=machinery%2Fsingapore&resourceType=runtime-machinery",
      {
        rootInputs: [{ processObjectId: "port-call-object", objectSetId: "set-port-calls" }],
        processObjectId: "readiness-decision-object",
        nodeSelection: "ever",
        edgeSelection: "last",
        graphSelection: { kind: "state", id: "at-anchor" },
        focusedProcessObjectId: "port-call-object",
        selectedPaths: [["planned", "at_anchor"]],
        selectedDurationRanges: [{ minInclusive: 1_000, maxExclusive: 2_000 }],
        limit: 250,
        cursor: "next/output",
      },
      { signal: undefined },
    );
  });

  it("creates the resource and initial definition atomically", async () => {
    apiPostMock.mockResolvedValueOnce({
      resource: { resourceId: "machinery-one" },
    });
    const definition = createMachinerySampleProcess();
    await createMachineryResource("project-one", definition.name, definition);

    expect(apiPostMock).toHaveBeenCalledOnce();
    const [path, body] = apiPostMock.mock.calls[0]!;
    expect(path).toBe("/api/projects/project-one/resources");
    expect(body).toMatchObject({
      resourceType: MACHINERY_RESOURCE_TYPE,
      section: "machinery",
      kind: "workspace",
      fileCount: 1,
      fileNames: [MACHINERY_DEFINITION_FILE_NAME],
    });
    const encoded = body.files[0].contentBase64 as string;
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.charCodeAt(0),
    );
    const envelope = JSON.parse(new TextDecoder().decode(bytes));
    expect(envelope.definition.processId).toBe(definition.processId);
    expect(envelope.kind).toBe("machinery_process_definition");
  });

  it("persists only the definition when official log-object mining is configured", async () => {
    apiPostMock.mockResolvedValueOnce({
      resource: { resourceId: "machinery-maritime" },
    });
    const definition = processLogDefinition();
    await createMachineryResource(
      "project-maritime",
      definition.name,
      definition,
    );

    const [, body] = apiPostMock.mock.calls[0]!;
    expect(body.fileCount).toBe(1);
    expect(body.fileNames).toEqual([MACHINERY_DEFINITION_FILE_NAME]);
    expect(body.files).toHaveLength(1);
  });

  it("maps governed process-log objects through the published Machinery binding", () => {
    const definition = processLogDefinition();
    const events = machineryChangelogFromObjectRecords(definition, [
      {
        objectTypeId: "PortCallProcessLog",
        objectId: "log-2",
        properties: {
          logId: "log-2",
            portCallId: "port-call-1",
            oldState: "at_anchor",
            newState: "berthed",
            occurredAt: "2026-08-06T08:55:00+08:00",
            isLatest: true,
            durationMillis: 7_800_000,
            path: '["planned","at_anchor","berthed"]',
          actionTypeRid: "sg.maritime.port_call.assign-berth",
          owningRid: "pipeline-one",
        },
      },
      {
        objectTypeId: "PortCallProcessLog",
        objectId: "log-1",
        properties: {
          logId: "log-1",
            portCallId: "port-call-1",
            newState: "at_anchor",
          occurredAt: "2026-08-06T06:45:00+08:00",
          actionTypeRid: "sg.maritime.port_call.record-anchor",
          owningRid: "pipeline-one",
        },
      },
    ]);

    expect(events).toEqual([
      {
        eventId: "log-1",
        processObjectId: definition.processObjects[0]!.id,
        processId: "port-call-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        state: "at_anchor",
        timestamp: "2026-08-06T06:45:00+08:00",
        actionTypeRid: "sg.maritime.port_call.record-anchor",
        owningRid: "pipeline-one",
      },
      {
        eventId: "log-2",
        processObjectId: definition.processObjects[0]!.id,
        processId: "port-call-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        oldState: "at_anchor",
        state: "berthed",
        timestamp: "2026-08-06T08:55:00+08:00",
        latest: true,
        transitionDurationMillis: 7_800_000,
        path: ["planned", "at_anchor", "berthed"],
        actionTypeRid: "sg.maritime.port_call.assign-berth",
        owningRid: "pipeline-one",
      },
    ]);
  });

  it("maps current process-object states through the configured state property", () => {
    const definition = processLogDefinition();
    const observations = machineryProcessObservationsFromObjectRecords(definition, [
      {
        objectTypeId: definition.processObjects[0]!.objectTypeId,
        objectId: "port-call-1",
        properties: { status: "departed" },
      },
    ]);

    expect(observations).toEqual([
      {
        processObjectId: definition.processObjects[0]!.id,
        processId: "port-call-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        state: "departed",
      },
    ]);
  });

  it("loads process-object mining without requiring a log binding", async () => {
    const base = createMachinerySampleProcess();
    const definition = {
      ...base,
      logBindings: [],
      mining: {
        ...base.mining,
        source: "process" as const,
        include: "states" as const,
      },
    };
    apiGetMock
      .mockResolvedValueOnce({
        items: [
          {
            fileId: "definition-file",
            fileName: MACHINERY_DEFINITION_FILE_NAME,
            createdAt: "2026-08-13T00:00:00Z",
          },
        ],
      });
    apiPostMock
      .mockResolvedValueOnce({
        objectTypeId: definition.processObjects[0]!.objectTypeId,
        items: [
          {
            objectTypeId: definition.processObjects[0]!.objectTypeId,
            objectId: "port-call-1",
            properties: { status: "departed", dataClass: "licensed" },
          },
        ],
        page: { limit: 2000, nextCursor: null },
      })
      .mockResolvedValueOnce({
        objectTypeId: definition.processObjects[1]!.objectTypeId,
        items: [],
        page: { limit: 2000, nextCursor: null },
      });
    apiFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        kind: "machinery_process_definition",
        savedAt: "2026-08-13T00:00:00Z",
        definition,
      }),
    });

    const workspace = await loadMachineryWorkspace(
      "project-maritime",
      "machinery-maritime",
    );

    expect(workspace).toMatchObject({
      events: [],
      dataClass: "licensed",
      processObservations: [
        {
          processId: "port-call-1",
          rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
          state: "departed",
        },
      ],
    });
  });

  it("loads and isolates one ObjectSet input for every root process", async () => {
    const base = createMachinerySampleProcess();
    const secondContainer = base.containers[1]!;
    const definition = {
      ...base,
      logBindings: [],
      mining: { ...base.mining, source: "process" as const, include: "states" as const },
      containers: [
        base.containers[0]!,
        {
          id: secondContainer.id,
          label: secondContainer.label,
          processObjectId: secondContainer.processObjectId,
        },
      ],
    };
    apiGetMock.mockResolvedValueOnce({
      items: [{
        fileId: "definition-file",
        fileName: MACHINERY_DEFINITION_FILE_NAME,
        createdAt: "2026-08-13T00:00:00Z",
      }],
    });
    apiFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        kind: "machinery_process_definition",
        savedAt: "2026-08-13T00:00:00Z",
        definition,
      }),
    });
    apiPostMock
      .mockResolvedValueOnce({
        objectTypeId: definition.processObjects[0]!.objectTypeId,
        items: [{
          objectTypeId: definition.processObjects[0]!.objectTypeId,
          objectId: "shared-id",
          properties: { status: "departed" },
        }],
        page: { limit: 2000, nextCursor: null },
      })
      .mockResolvedValueOnce({
        objectTypeId: definition.processObjects[1]!.objectTypeId,
        items: [{
          objectTypeId: definition.processObjects[1]!.objectTypeId,
          objectId: "shared-id",
          properties: { status: "cleared" },
        }],
        page: { limit: 2000, nextCursor: null },
      });

    const workspace = await loadMachineryWorkspace(
      "project-maritime",
      "machinery-multi-root",
      {
        rootProcessObjectIdsByProcessObject: {
          [definition.processObjects[0]!.id]: ["shared-id"],
          [definition.processObjects[1]!.id]: ["shared-id"],
        },
      },
    );

    expect(workspace?.processObservations.map((observation) => observation.rootProcessId))
      .toEqual([
        machineryRootProcessIdentity(definition.processObjects[0]!.id, "shared-id"),
        machineryRootProcessIdentity(definition.processObjects[1]!.id, "shared-id"),
      ]);
    expect(new Set(workspace?.scopedProcessRecords.map((entry) => entry.rootProcessId)).size).toBe(2);
  });

  it("derives subprocess objects and logs from the Workshop root ObjectSet", async () => {
    const definition = processLogDefinition();
    apiGetMock.mockResolvedValueOnce({
      items: [{
        fileId: "definition-file",
        fileName: MACHINERY_DEFINITION_FILE_NAME,
        createdAt: "2026-08-13T00:00:00Z",
      }],
    });
    apiFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        kind: "machinery_process_definition",
        savedAt: "2026-08-13T00:00:00Z",
        definition,
      }),
    });
    apiPostMock
      .mockResolvedValueOnce({
        objectTypeId: "PortCall",
        items: [{
          objectTypeId: "PortCall",
          objectId: "port-call-1",
          properties: { status: "berthed", dataClass: "licensed" },
        }],
        page: { limit: 2000, nextCursor: null },
      })
      .mockResolvedValueOnce({
        objectTypeId: "DecisionCase",
        items: [{
          objectTypeId: "DecisionCase",
          objectId: "decision-1",
          properties: { status: "open", dataClass: "licensed" },
          links: { "decision-portcall": ["port-call-1"] },
        }],
        page: { limit: 2000, nextCursor: null },
      })
      .mockResolvedValueOnce({
        objectTypeId: "PortCallProcessLog",
        items: [{
          objectTypeId: "PortCallProcessLog",
          objectId: "log-1",
          properties: {
            logId: "log-1",
            portCallId: "port-call-1",
            oldState: "at_anchor",
            newState: "berthed",
            occurredAt: "2026-08-13T00:00:00Z",
            dataClass: "licensed",
          },
        }],
        page: { limit: 2000, nextCursor: null },
      });

    const workspace = await loadMachineryWorkspace(
      "project-maritime",
      "machinery-maritime",
      { rootProcessObjectIdsByProcessObject: { "port-call-object": ["port-call-1"] } },
    );

    expect(workspace?.processObservations).toEqual([
      {
        processObjectId: "port-call-object",
        processId: "port-call-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        state: "berthed",
      },
      {
        processObjectId: "readiness-decision-object",
        processId: "decision-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        state: "open",
      },
    ]);
    expect(workspace?.events).toEqual([
      expect.objectContaining({
        processObjectId: "port-call-object",
        processId: "port-call-1",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
      }),
    ]);
    expect(workspace?.scopedProcessRecords).toEqual([
      expect.objectContaining({
        processObjectId: "port-call-object",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        record: expect.objectContaining({ objectTypeId: "PortCall", objectId: "port-call-1" }),
      }),
      expect.objectContaining({
        processObjectId: "readiness-decision-object",
        rootProcessId: machineryRootProcessIdentity("port-call-object", "port-call-1"),
        record: expect.objectContaining({ objectTypeId: "DecisionCase", objectId: "decision-1" }),
      }),
    ]);
    expect(apiPostMock.mock.calls[0]?.[1]).toMatchObject({
      filterExpression: { kind: "object_ids", objectIds: ["port-call-1"] },
    });
    expect(apiPostMock.mock.calls[1]?.[1]).toMatchObject({
      filterExpression: {
        kind: "linked_object",
        linkTypeId: "decision-portcall",
        direction: "outgoing",
        linkedObjectTypeId: "PortCall",
        objectIds: ["port-call-1"],
      },
    });
  });
});

function processLogDefinition() {
  const definition = createMachinerySampleProcess();
  return {
    ...definition,
    mining: { ...definition.mining, source: "both" as const },
    logBindings: [
      {
        id: "port-call-process-log",
        processObjectId: definition.processObjects[0]!.id,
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
  };
}
