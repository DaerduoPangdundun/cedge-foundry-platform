import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildResourceImports } from "#shared/code";
import type { LogicRegistryResponse } from "#shared/logic";
import { resolveCodeBuildQueryImports } from "./code_build_query_imports.js";

describe("Code build query imports", () => {
  it("resolves an exact published read-only query into immutable client metadata", () => {
    const result = resolveCodeBuildQueryImports(resources(), registry());
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.imports?.queries, [{
      rid: "ri.function.query.score",
      version: "1.2.0",
      functionId: "score-query",
      apiName: "score",
      ontologySpaceId: "ontology-main",
      inputs: [{ id: "value", type: "number", required: true }],
      outputs: [{ id: "score", type: "number", required: true }],
      returnsResult: false
    }]);
  });

  it("fails closed for missing versions and write-capable Functions", () => {
    const missing = resolveCodeBuildQueryImports(resources(), {
      ...registry(),
      functions: []
    });
    assert.match(missing.diagnostics[0]?.message ?? "", /was not found/);

    const writeCapable = registry();
    writeCapable.functions[0]!.actionBindings = [{
      actionTypeId: "update-score",
      mode: "execute",
      reviewPolicy: "none"
    }];
    const blocked = resolveCodeBuildQueryImports(resources(), writeCapable);
    assert.match(blocked.diagnostics[0]?.message ?? "", /write-capable/);
  });
});

function resources(): CodeBuildResourceImports {
  return {
    formatVersion: 1,
    objectTypes: [],
    linkTypes: [],
    sources: [],
    functions: [{ rid: "ri.function.query.score", version: "1.2.0" }],
    valueTypes: [],
    functionInterfaces: []
  };
}

function registry(): LogicRegistryResponse {
  return {
    ok: true,
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "1",
    functions: [{
      id: "score-query",
      rid: "ri.function.query.score",
      apiName: "score",
      version: "1.2.0",
      status: "stable",
      title: { default: "Score" },
      description: { default: "Score a value" },
      inputs: [{ id: "value", label: { default: "Value" }, type: "number", required: true }],
      outputs: [{ id: "score", label: { default: "Score" }, type: "number", required: true }],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "summary"
      },
      evalSuiteIds: [],
      tags: [],
      updatedAt: "2026-07-28T00:00:00.000Z"
    }],
    evalSuites: [],
    gaps: [],
    nextActions: []
  };
}
