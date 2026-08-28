import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ontologyProjectDatasetDataSourceDefinition,
  ontologyProjectDatasetDataSourceId,
  parseOntologyProjectDatasetDataSourceId
} from "./platform_ontology_dataset_sources.js";

describe("ontology project dataset data source model", () => {
  it("rejects unencoded project dataset source ids", () => {
    assert.equal(parseOntologyProjectDatasetDataSourceId("dataset:project-a:resource:with:colon"), null);
    assert.equal(ontologyProjectDatasetDataSourceDefinition("dataset:project-a:resource:with:colon"), null);
  });

  it("round-trips encoded project and resource ids", () => {
    const dataSourceId = ontologyProjectDatasetDataSourceId("project:a", "resource:with:colon");
    assert.equal(dataSourceId, "dataset:project%3Aa:resource%3Awith%3Acolon");
    assert.deepEqual(parseOntologyProjectDatasetDataSourceId(dataSourceId), {
      dataSourceId,
      projectId: "project:a",
      resourceId: "resource:with:colon"
    });
  });

  it("builds implicit ontology data source metadata from the parsed binding", () => {
    const definition = ontologyProjectDatasetDataSourceDefinition(ontologyProjectDatasetDataSourceId("project-a", "resource:with:colon"));
    assert.equal(definition?.label, "Project file dataset resource:with:colon");
    assert.deepEqual(definition?.evidence, [
      "Foundry project Files",
      "Project project-a",
      "Resource resource:with:colon"
    ]);
  });
});
