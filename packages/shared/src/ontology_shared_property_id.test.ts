import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalOntologySharedPropertyId,
  ontologySharedPropertyIdsEqual
} from "./ontology.js";

describe("ontology shared property identifiers", () => {
  it("normalizes short and canonical identifiers without changing local casing", () => {
    assert.equal(canonicalOntologySharedPropertyId("status"), "shared-property:status");
    assert.equal(
      canonicalOntologySharedPropertyId(" shared-property:lifecycleStatus "),
      "shared-property:lifecycleStatus"
    );
    assert.equal(canonicalOntologySharedPropertyId("shared-property:"), "");
    assert.equal(canonicalOntologySharedPropertyId(undefined), "");
  });

  it("matches short object-property references to canonical resource identifiers", () => {
    assert.equal(ontologySharedPropertyIdsEqual("status", "shared-property:status"), true);
    assert.equal(ontologySharedPropertyIdsEqual("status", "shared-property:other"), false);
    assert.equal(ontologySharedPropertyIdsEqual("", ""), false);
  });
});
