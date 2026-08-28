import type {
  PlatformObjectLinkTraversalResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunResponse
} from "#shared/logic";
import { describe, expect, it, vi } from "vitest";
import { defaultMapSettings } from "../settings/mapSettings";
import type { SavedMapTemplateState } from "./mapTemplate";
import {
  instantiateMapTemplate,
  mapTemplateParameterValuesFromUrl,
  missingMapTemplateParameterIds,
  normalizeMapTemplateParameterValues
} from "./mapTemplateInstantiation";
import {
  mapObjectIdentityFromRid,
  mapObjectRid
} from "./mapSearchAroundFunction";

const template: SavedMapTemplateState = {
  schemaVersion: 1,
  mapState: {
    schemaVersion: 3,
    viewport: { latitude: 1, longitude: 103, zoom: 8 },
    layers: [{
      id: "vessels",
      objectTypeId: "vessel",
      visible: true,
      locked: false,
      color: "#137CBD",
      includedObjectIds: []
    }, {
      id: "ports",
      objectTypeId: "port",
      visible: true,
      locked: false,
      color: "#0F9960",
      includedObjectIds: []
    }],
    drawings: [],
    annotations: [],
    settings: defaultMapSettings
  },
  layers: [
    { layerId: "vessels", objectTypeId: "vessel", mode: "styling" },
    { layerId: "ports", objectTypeId: "port", mode: "styling" }
  ],
  parameters: [{
    id: "vessel-input",
    name: "Vessels",
    type: "object",
    objectTypeId: "vessel",
    layerId: "vessels",
    required: true
  }],
  searchArounds: [{
    id: "vessel-ports",
    parameterId: "vessel-input",
    linkTypeId: "vessel-port",
    direction: "outgoing",
    targetObjectTypeId: "port"
  }],
  interface: { flyToObjects: true, timelineOpen: false }
};

describe("map template instantiation", () => {
  it("maps official URL parameters to the first object parameter", () => {
    expect(mapTemplateParameterValuesFromUrl(
      "?objectRids=vessel-1,%20vessel-2,vessel-1",
      template.parameters
    )).toEqual({
      "vessel-input": {
        kind: "object-rids",
        objectRids: ["vessel-1", "vessel-2"]
      }
    });
    expect(mapTemplateParameterValuesFromUrl(
      "?objectSetRid=set-1&objectRids=ignored",
      template.parameters
    )).toEqual({
      "vessel-input": { kind: "object-set-rid", objectSetRid: "set-1" }
    });
  });

  it("loads a paginated ObjectSet and materializes linked Search Around objects", async () => {
    const loadSavedObjectSetPage = vi.fn()
      .mockResolvedValueOnce(savedSet(["vessel-1"], true, "next"))
      .mockResolvedValueOnce(savedSet(["vessel-2"], false));
    const loadLinkedObjects = vi.fn(async ({ objectId }) => traversal(
      objectId,
      objectId === "vessel-1" ? ["port-1"] : ["port-2"]
    ));
    const state = await instantiateMapTemplate(
      template,
      {
        "vessel-input": { kind: "object-set-rid", objectSetRid: "set-1" }
      },
      { loadSavedObjectSetPage, loadLinkedObjects }
    );

    expect(loadSavedObjectSetPage).toHaveBeenNthCalledWith(2, "set-1", "next", undefined);
    expect(state.layers[0]?.includedObjectIds).toEqual(["vessel-1", "vessel-2"]);
    expect(state.layers[1]?.includedObjectIds).toEqual(["port-1", "port-2"]);
  });

  it("fails closed for missing required parameters and truncated traversals", async () => {
    expect(missingMapTemplateParameterIds(template.parameters, {})).toEqual(["vessel-input"]);
    await expect(instantiateMapTemplate(template, {
      "vessel-input": { kind: "object-rids", objectRids: ["vessel-1"] }
    }, {
      loadSavedObjectSetPage: vi.fn(),
      loadLinkedObjects: vi.fn(async () => ({ ...traversal("vessel-1", ["port-1"]), total: 2 }))
    })).rejects.toThrow("exceeded the traversal page limit");
  });

  it("coerces Workshop text bindings and rejects values that do not match the parameter type", () => {
    const parameters = [
      { id: "speed", name: "Speed", type: "double", required: true },
      { id: "count", name: "Count", type: "integer", required: false, defaultValue: 3 },
      { id: "enabled", name: "Enabled", type: "boolean", required: true }
    ] as const;

    expect(normalizeMapTemplateParameterValues(parameters, {
      speed: "12.5",
      enabled: "false"
    })).toEqual({
      speed: 12.5,
      count: 3,
      enabled: false
    });
    expect(() => normalizeMapTemplateParameterValues(parameters, {
      speed: "fast",
      enabled: true
    })).toThrow("Invalid map template parameter: speed");
    expect(() => normalizeMapTemplateParameterValues(parameters, {
      speed: 12,
      count: 2.5,
      enabled: true
    })).toThrow("Invalid map template parameter: count");
  });

  it("runs the latest published Search Around function with mapped scalar parameters", async () => {
    const functionTemplate: SavedMapTemplateState = {
      ...template,
      parameters: [
        ...template.parameters,
        { id: "radius", name: "Radius", type: "double", required: true }
      ],
      searchArounds: [{
        id: "nearby-ports",
        kind: "function",
        parameterId: "vessel-input",
        functionId: "nearby-ports",
        objectInputId: "vessels",
        outputId: "result",
        argumentMappings: {
          radius: { kind: "parameter", parameterId: "radius" },
          includeClosed: { kind: "constant", value: false }
        }
      }]
    };
    const portRid = mapObjectRid("port", "port-9");
    const vesselRid = mapObjectRid("vessel", "vessel-1");
    const runFunction = vi.fn(async (request) => logicRun(request.input, {
      objectRids: [portRid],
      edges: [{ sourceObjectRid: vesselRid, targetObjectRid: portRid }],
      measures: [{ objectRids: [vesselRid], measureId: "speed" }]
    }));
    const state = await instantiateMapTemplate(functionTemplate, {
      "vessel-input": {
        kind: "object-rids",
        objectRids: ["vessel-1", "vessel-2"]
      },
      radius: "25"
    }, {
      loadSavedObjectSetPage: vi.fn(),
      loadLinkedObjects: vi.fn(),
      loadFunction: vi.fn(async () => searchAroundFunction()),
      runFunction,
      resolveObjectRids: vi.fn(async (rids) => rids.flatMap((rid: string) => {
        const identity = mapObjectIdentityFromRid(rid);
        return identity ? [identity] : [];
      }))
    });

    expect(runFunction).toHaveBeenCalledWith({
      functionId: "nearby-ports",
      version: "2.1.0",
      input: {
        vessels: [
          {
            objectTypeId: "vessel",
            objectId: "vessel-1",
            rid: mapObjectRid("vessel", "vessel-1")
          },
          {
            objectTypeId: "vessel",
            objectId: "vessel-2",
            rid: mapObjectRid("vessel", "vessel-2")
          }
        ],
        radius: 25,
        includeClosed: false
      },
      mode: "read_only",
      dryRun: false
    }, undefined);
    expect(state.layers[1]?.includedObjectIds).toEqual(["port-9"]);
    expect(state.searchAround).toEqual({
      edges: [{
        id: "nearby-ports-edge-0",
        source: { objectTypeId: "vessel", objectId: "vessel-1" },
        target: { objectTypeId: "port", objectId: "port-9" },
        intermediaries: []
      }],
      measures: [{
        measureId: "speed",
        objects: [{ objectTypeId: "vessel", objectId: "vessel-1" }]
      }]
    });
  });

  it("fails closed when a Search Around function returns an unresolved object RID", async () => {
    const functionTemplate: SavedMapTemplateState = {
      ...template,
      searchArounds: [{
        id: "nearby-ports",
        kind: "function",
        parameterId: "vessel-input",
        functionId: "nearby-ports",
        objectInputId: "vessels",
        outputId: "result",
        argumentMappings: {
          radius: { kind: "constant", value: 10 },
          includeClosed: { kind: "constant", value: false }
        }
      }]
    };
    await expect(instantiateMapTemplate(functionTemplate, {
      "vessel-input": { kind: "object-rids", objectRids: ["vessel-1"] }
    }, {
      loadSavedObjectSetPage: vi.fn(),
      loadLinkedObjects: vi.fn(),
      loadFunction: vi.fn(async () => searchAroundFunction()),
      runFunction: vi.fn(async (request) => logicRun(request.input, {
        objectRids: ["opaque-missing-rid"]
      })),
      resolveObjectRids: vi.fn(async () => [])
    })).rejects.toThrow("unresolved object RIDs: 1");
  });
});

function savedSet(
  objectIds: string[],
  hasMore: boolean,
  nextCursor?: string
): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-25T00:00:00.000Z",
    objectSet: {
      objectSetId: "set-1",
      sourceObjectSetId: "set-1",
      name: "Vessels",
      query: { objectTypeId: "vessel" },
      objectTypeId: "vessel",
      total: objectIds.length,
      objectIds,
      objectIdsHasMore: hasMore,
      ...(nextCursor ? { nextObjectIdsCursor: nextCursor } : {}),
      membershipVersion: "v1",
      savedAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z"
    },
    records: []
  };
}

function traversal(
  sourceId: string,
  targetIds: string[]
): PlatformObjectLinkTraversalResponse {
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: "2026-07-25T00:00:00.000Z",
    source: {
      objectTypeId: "vessel",
      objectId: sourceId,
      properties: {}
    },
    linkTypeId: "vessel-port",
    direction: "outgoing",
    total: targetIds.length,
    objectIds: targetIds,
    missingObjectIds: [],
    records: targetIds.map((objectId) => ({
      objectTypeId: "port",
      objectId,
      properties: {}
    }))
  };
}

function searchAroundFunction(): LogicFunctionDefinition {
  return {
    id: "nearby-ports",
    title: "Nearby ports",
    description: "Nearby ports",
    version: "2.1.0",
    status: "stable",
    inputs: [
      { id: "vessels", label: "Vessels", type: "object_set", objectTypeId: "vessel", required: true },
      { id: "radius", label: "Radius", type: "number", required: true },
      { id: "includeClosed", label: "Include closed", type: "boolean", required: true }
    ],
    outputs: [{
      id: "result",
      label: "Result",
      type: "object",
      required: true,
      structFields: [{ id: "objectRids", name: "objectRids", type: "object_set" }]
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["vessel", "port"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}

function logicRun(
  input: Record<string, unknown>,
  result: Record<string, unknown>
): LogicFunctionRunResponse {
  return {
    ok: true,
    run: {
      runId: "run-one",
      functionId: "nearby-ports",
      functionVersion: "2.1.0",
      status: "completed",
      mode: "read_only",
      startedAt: "2026-07-25T00:00:00.000Z",
      completedAt: "2026-07-25T00:00:01.000Z",
      input,
      outputs: { result },
      blocks: [],
      trace: [],
      problems: [],
      proposalRequired: false,
      audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
    }
  };
}
