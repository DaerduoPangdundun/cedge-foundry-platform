import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractCodeBuildResourceImports } from "./code_build_resource_imports.js";

describe("Code Repository resource imports", () => {
  it("normalizes the official resources.json version 1 contract", () => {
    const result = extractCodeBuildResourceImports([{
      repoId: "repo-one",
      path: "resources.json",
      language: "json",
      content: JSON.stringify({
        version: 1,
        objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }],
        linkTypes: [],
        sources: [],
        functions: [{ rid: "ri.function.main.query.score", version: "1.2.0" }],
        valueTypes: [],
        functionInterfaces: []
      }),
      size: 0,
      modifiedAt: "2026-07-28T00:00:00.000Z"
    }, {
      repoId: "repo-one",
      path: "functions.json",
      language: "json",
      content: JSON.stringify({ enableQueries: true }),
      size: 0,
      modifiedAt: "2026-07-28T00:00:00.000Z"
    }]);
    assert.deepEqual(result.diagnostics, []);
    assert.equal(result.imports?.formatVersion, 1);
    assert.deepEqual(result.imports?.functions, [{
      rid: "ri.function.main.query.score",
      version: "1.2.0"
    }]);
    assert.equal(result.configuration?.enableQueries, true);
  });

  it("fails closed for an unversioned version-bound import", () => {
    const result = extractCodeBuildResourceImports([{
      repoId: "repo-one",
      path: "resources.json",
      language: "json",
      content: JSON.stringify({ version: 1, functions: [{ rid: "ri.function.main.query.score" }] }),
      size: 0,
      modifiedAt: "2026-07-28T00:00:00.000Z"
    }]);
    assert.match(result.diagnostics[0]?.message ?? "", /must contain a version/);
    assert.equal(result.imports, undefined);
  });
});
