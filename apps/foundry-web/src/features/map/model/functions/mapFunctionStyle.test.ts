import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  mapFunctionComputedFieldsWithCandidate,
  mapFunctionComputedFieldsWithoutField,
  mapFunctionOutputRenderDomain,
  mapFunctionStyleCandidate,
  mapFunctionStyleCandidateForSource,
  mapFunctionValueSource,
  parseMapFunctionValueSource
} from "./mapFunctionStyle";

describe("mapFunctionStyleCandidate", () => {
  it("derives only a render domain from exact system Function outputs", () => {
    expect(mapFunctionOutputRenderDomain({
      "vessel-one": 4,
      "vessel-two": "18"
    })).toEqual([4, 18]);
    expect(mapFunctionOutputRenderDomain({ "vessel-one": "not-numeric" })).toBeNull();
    expect(mapFunctionOutputRenderDomain({ "vessel-one": 7 })).toEqual([7, 8]);
  });

  it("accepts an exact single-ObjectSet batch calculation contract", () => {
    expect(mapFunctionStyleCandidate(definition(), "project-one")).not.toBeNull();
  });

  it("accepts the official object-array input variant", () => {
    const candidate = definition();
    candidate.inputs[0] = {
      ...candidate.inputs[0]!,
      type: "array",
      elementType: "object"
    };

    expect(mapFunctionStyleCandidate(candidate, "project-one")?.objectInput.type).toBe("array");
  });

  it("accepts read-only Ontology queries before the terminal batch calculation", () => {
    const candidate = definition();
    candidate.ontologyBinding.objectTypeIds.push("WeatherObservation");
    candidate.blocks.unshift({
      id: "latest-weather",
      kind: "query_objects",
      label: "Latest weather",
      outputKey: "latestWeather",
      objectQuery: {
        objectTypeId: "WeatherObservation",
        orderBy: [{
          propertyPath: "properties.observedAt",
          direction: "descending"
        }],
        limit: 1,
        scanLimit: 100,
        resultMode: "first"
      }
    });
    candidate.blocks[1]!.inputBindings = { weather: "latestWeather" };

    expect(mapFunctionStyleCandidate(candidate, "project-one")).not.toBeNull();
  });

  it("rejects side effects and processing after the Map output block", () => {
    const withAction = definition();
    withAction.blocks.unshift({
      id: "write",
      kind: "apply_action",
      label: "Write",
      actionTypeId: "update-vessel"
    });
    expect(mapFunctionStyleCandidate(withAction, "project-one")).toBeNull();

    const afterOutput = definition();
    afterOutput.blocks.push({
      id: "extra",
      kind: "query_objects",
      label: "Extra",
      outputKey: "extra",
      objectQuery: {
        objectTypeId: "Vessel",
        limit: 1,
        resultMode: "first"
      }
    });
    expect(mapFunctionStyleCandidate(afterOutput, "project-one")).toBeNull();
  });

  it("does not retain the old additional-argument compatibility path", () => {
    const candidate = definition();
    candidate.inputs.push({
      id: "penalty",
      label: "Penalty",
      type: "number",
      required: true
    });
    expect(mapFunctionStyleCandidate(candidate, "project-one")).toBeNull();
  });

  it("rejects guessed block sources, outputs, drafts, and cross-project functions", () => {
    const wrongSource = definition();
    wrongSource.blocks[0]!.batchCalculation!.sourceRef = "objects";
    expect(mapFunctionStyleCandidate(wrongSource, "project-one")).toBeNull();

    const wrongOutput = definition();
    wrongOutput.blocks[0]!.outputKey = "result";
    expect(mapFunctionStyleCandidate(wrongOutput, "project-one")).toBeNull();

    const draft = definition();
    draft.status = "draft";
    expect(mapFunctionStyleCandidate(draft, "project-one")).toBeNull();

    expect(mapFunctionStyleCandidate(definition(), "another-project")).toBeNull();
  });

  it("resolves a persisted source only when every versioned contract field matches", () => {
    const candidate = mapFunctionStyleCandidate(definition(), "project-one")!;
    const source = mapFunctionValueSource(candidate);
    expect(mapFunctionStyleCandidateForSource(
      [candidate],
      source,
      "Vessel"
    )).toBe(candidate);
    expect(mapFunctionStyleCandidateForSource(
      [candidate],
      { ...source, version: "2.0.0" },
      "Vessel"
    )).toBeNull();
    expect(mapFunctionStyleCandidateForSource(
      [candidate],
      source,
      "Port"
    )).toBeNull();
  });

  it("parses only complete versioned Function value sources", () => {
    const source = mapFunctionValueSource(mapFunctionStyleCandidate(definition())!);
    expect(parseMapFunctionValueSource({
      ...source,
      functionId: ` ${source.functionId} `,
      ignoredRuntimeValue: 42
    })).toEqual(source);
    expect(parseMapFunctionValueSource({ ...source, version: "" })).toBeNull();
    expect(parseMapFunctionValueSource({ type: "property", propertyId: "speed" })).toBeNull();
  });

  it("adds a versioned Function field once without replacing existing fields", () => {
    const candidate = mapFunctionStyleCandidate(definition(), "project-one")!;
    const existing = [{
      id: "existing",
      valueSource: {
        type: "function" as const,
        functionId: "existing-function",
        version: "1.0.0",
        objectInputId: "objects",
        outputId: "values",
        identityPath: "objectId"
      }
    }];
    const added = mapFunctionComputedFieldsWithCandidate(existing, candidate);

    expect(added).toHaveLength(2);
    expect(added[0]).toBe(existing[0]);
    expect(added[1]?.valueSource).toEqual(mapFunctionValueSource(candidate));
    expect(mapFunctionComputedFieldsWithCandidate(added, candidate)).toEqual(added);
  });

  it("removes only the selected Function field from the persisted layer style", () => {
    const candidate = mapFunctionStyleCandidate(definition(), "project-one")!;
    const configured = mapFunctionComputedFieldsWithCandidate([{
      id: "existing",
      valueSource: {
        type: "function",
        functionId: "existing-function",
        version: "1.0.0",
        objectInputId: "objects",
        outputId: "values",
        identityPath: "objectId"
      }
    }], candidate);

    expect(mapFunctionComputedFieldsWithoutField(
      configured,
      configured[1]!.id
    )).toEqual([configured[0]]);
    expect(mapFunctionComputedFieldsWithoutField(undefined, "missing")).toEqual([]);
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "recommended-speed",
    title: "Recommended speed",
    description: "Deterministic vessel speed calculation",
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      required: true,
      objectTypeId: "Vessel"
    }],
    outputs: [{
      id: "speedByVessel",
      label: "Speed by vessel",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "calculate",
      kind: "create_variable",
      label: "Calculate",
      outputKey: "speedByVessel",
      batchCalculation: {
        sourceRef: "vessels",
        identityPath: "objectId",
        calculationSource: "clamp(item.properties.speed, 2, 30)"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "resource-one" },
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}
