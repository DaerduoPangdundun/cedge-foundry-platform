import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  ontologySupportedPropertyTypes as focusedPropertyTypes
} from "./ontology_property_types.js";
import {
  ontologySupportedPropertyTypes as ontologyPropertyTypes
} from "./ontology.js";

describe("Ontology property type boundary", () => {
  it("keeps the lightweight property vocabulary independent from the full ontology protocol", async () => {
    const focusedContract = await readFile(new URL("./ontology_property_types.ts", import.meta.url), "utf8");
    const ontologyContract = await readFile(new URL("./ontology.ts", import.meta.url), "utf8");

    assert.deepEqual(ontologyPropertyTypes, focusedPropertyTypes);
    assert.match(focusedContract, /export const ontologySupportedPropertyTypes/u);
    assert.doesNotMatch(focusedContract, /from "\.\/ontology\.js"/u);
    assert.match(ontologyContract, /from "\.\/ontology_property_types\.js"/u);
  });
});
