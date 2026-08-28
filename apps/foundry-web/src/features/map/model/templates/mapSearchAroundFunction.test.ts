import type { LogicFunctionDefinition } from "#shared/logic";
import { describe, expect, it, vi } from "vitest";
import {
  mapObjectIdentityFromRid,
  mapObjectRid,
  mapSearchAroundFunctionCandidate,
  mapSearchAroundFunctionCandidatesForSelections,
  parseMapSearchAroundFunctionResults,
  runMapSearchAroundFunction
} from "./mapSearchAroundFunction";

describe("Map Search Around function contract", () => {
  it("discovers only a published function with one object input and the exact result structure", () => {
    expect(mapSearchAroundFunctionCandidate(searchFunction(), "project-one"))
      .toMatchObject({
        objectInput: { id: "vessels", type: "object_set", objectTypeId: "Vessel" },
        scalarInputs: [{ id: "radius", type: "number" }],
        output: { id: "result", type: "object" }
      });
    expect(mapSearchAroundFunctionCandidate({
      ...searchFunction(),
      inputs: [
        ...searchFunction().inputs,
        { id: "ports", label: "Ports", type: "object_set", objectTypeId: "Port", required: true }
      ]
    }, "project-one")).toBeNull();
    expect(mapSearchAroundFunctionCandidate({
      ...searchFunction(),
      status: "draft"
    }, "project-one")).toBeNull();
    expect(mapSearchAroundFunctionCandidate(searchFunction(), "project-two")).toBeNull();
  });

  it("exposes object-set functions for homogeneous multi-selection while keeping object functions single-select", () => {
    const objectSet = mapSearchAroundFunctionCandidate(searchFunction(), "project-one")!;
    const object = mapSearchAroundFunctionCandidate({
      ...searchFunction(),
      id: "single-vessel",
      inputs: [
        { id: "vessel", label: "Vessel", type: "object", objectTypeId: "Vessel", required: true }
      ]
    }, "project-one")!;
    const candidates = [objectSet, object];
    expect(mapSearchAroundFunctionCandidatesForSelections(candidates, [
      { objectTypeId: "Vessel" },
      { objectTypeId: "Vessel" }
    ])).toEqual([objectSet]);
    expect(mapSearchAroundFunctionCandidatesForSelections(candidates, [
      { objectTypeId: "Vessel" }
    ])).toEqual(candidates);
    expect(mapSearchAroundFunctionCandidatesForSelections(candidates, [
      { objectTypeId: "Vessel" },
      { objectTypeId: "Port" }
    ])).toEqual([]);
    expect(mapSearchAroundFunctionCandidatesForSelections(candidates, [
      { objectTypeId: "Vessel", renderSource: "tile" }
    ])).toEqual([]);
  });

  it("parses official objects, edges, and measures and includes every referenced object", () => {
    expect(parseMapSearchAroundFunctionResults({
      objectRids: ["port:one"],
      edges: [{
        sourceObjectRid: "vessel:one",
        targetObjectRid: "port:one",
        intermediaryObjectRids: ["route:one"]
      }],
      measures: [{ objectRids: ["vessel:one"], measureId: "speed" }]
    })).toEqual({
      objectRids: ["port:one", "vessel:one", "route:one"],
      edges: [{
        sourceObjectRid: "vessel:one",
        targetObjectRid: "port:one",
        intermediaryObjectRids: ["route:one"]
      }],
      measures: [{ objectRids: ["vessel:one"], measureId: "speed" }]
    });
    expect(() => parseMapSearchAroundFunctionResults({
      edges: [{ sourceObjectRid: "vessel:one" }]
    })).toThrow("invalid edge");
  });

  it("round-trips local object RIDs without guessing object types", () => {
    const rid = mapObjectRid("Vessel/Tracked", "name:ONE/2026");
    expect(mapObjectIdentityFromRid(rid)).toEqual({
      rid,
      objectTypeId: "Vessel/Tracked",
      objectId: "name:ONE/2026"
    });
  });

  it("runs the exact published version in read-only mode with governed object references", async () => {
    const candidate = mapSearchAroundFunctionCandidate(searchFunction(), "project-one")!;
    const vesselRid = mapObjectRid("Vessel", "vessel-one");
    const runFunction = vi.fn().mockResolvedValue({
      ok: true,
      run: {
        status: "completed",
        outputs: {
          result: {
            objectRids: [vesselRid],
            edges: [],
            measures: []
          }
        }
      }
    });
    await expect(runMapSearchAroundFunction(
      candidate,
      ["vessel-one"],
      { radius: 25 },
      runFunction
    )).resolves.toMatchObject({ objectRids: [vesselRid] });
    expect(runFunction).toHaveBeenCalledWith({
      functionId: "nearby-vessels",
      version: "1.0.0",
      input: {
        vessels: [{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          rid: vesselRid
        }],
        radius: 25
      },
      mode: "read_only",
      dryRun: false
    }, undefined);
  });

  it("fails closed for missing required scalar inputs", async () => {
    const definition = searchFunction();
    definition.inputs[1] = { ...definition.inputs[1]!, required: true };
    const candidate = mapSearchAroundFunctionCandidate(definition, "project-one")!;
    await expect(runMapSearchAroundFunction(
      candidate,
      ["vessel-one"],
      {},
      vi.fn()
    )).rejects.toThrow("Missing Map Search Around function input: radius");
  });
});

function searchFunction(): LogicFunctionDefinition {
  return {
    id: "nearby-vessels",
    title: "Nearby vessels",
    description: "Returns nearby vessels",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "vessels", label: "Vessels", type: "object_set", objectTypeId: "Vessel", required: true },
      { id: "radius", label: "Radius", type: "number", required: false }
    ],
    outputs: [{
      id: "result",
      label: "Map result",
      type: "object",
      required: true,
      structFields: [
        { id: "objectRids", name: "objectRids", type: "object_set" },
        { id: "edges", name: "edges", type: "object_set" },
        { id: "measures", name: "measures", type: "object_set" }
      ]
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "logic-one" },
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}
