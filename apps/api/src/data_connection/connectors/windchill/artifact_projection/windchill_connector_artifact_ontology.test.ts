import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { windchillArtifactOntologySlice } from "./windchill_connector_artifact_ontology.js";

describe("Windchill artifact ontology slice", () => {
  it("declares object types and links for materialized Windchill artifacts", () => {
    const ontology = windchillArtifactOntologySlice();
    const objectTypeIds = new Set(ontology.objectTypes.map((objectType) => objectType.id));

    assert.equal(ontology.dataSources[0]?.id, "ontology/windchill");
    assert.equal(objectTypeIds.has("WindchillPart"), true);
    assert.equal(objectTypeIds.has("WindchillDocument"), true);
    assert.equal(objectTypeIds.has("WindchillDocumentContent"), true);
    assert.equal(objectTypeIds.has("WindchillCadDocument"), true);
    assert.equal(objectTypeIds.has("WindchillChangeItem"), true);

    for (const link of ontology.links) {
      assert.equal(objectTypeIds.has(link.from), true, `${link.id} has unknown from type ${link.from}`);
      assert.equal(objectTypeIds.has(link.to), true, `${link.id} has unknown to type ${link.to}`);
      assert.equal(link.implemented, true);
    }

    assert.deepEqual(
      ontology.queryPatterns[0]?.startTypes,
      ["WindchillPart"]
    );
  });
});
