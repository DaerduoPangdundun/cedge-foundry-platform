import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID
} from "../../data_connection/connectors/runtime_ontology_data_sources.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";
import { createPlatformCoreOntologyRegistry } from "./platform_core_runtime_registry.js";

describe("platform core runtime ontology registry", () => {
  it("declares heavy local runtime data sources referenced by Data Connection connectors", () => {
    const registry = createPlatformCoreOntologyRegistry(DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS);
    const dataSourceIds = new Set(registry.dataSources.map((source) => source.id));

    assert.equal(dataSourceIds.has(CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(dataSourceIds.has(MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
  });

  it("declares bidirectional metadata for every model-resource link", () => {
    const registry = createPlatformCoreOntologyRegistry(DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS);
    const links = registry.links.filter((link) =>
      link.dataSources.includes("platform-model-registry")
    );

    assert.equal(links.length, 8);
    for (const link of links) {
      assert.equal(link.fromSide?.objectTypeId, link.from, link.id);
      assert.equal(link.toSide?.objectTypeId, link.to, link.id);
      assert.ok(link.fromSide?.apiName, link.id);
      assert.ok(link.toSide?.apiName, link.id);
      if (link.cardinality === "many_to_one" || link.cardinality === "many_to_many") {
        assert.ok(link.fromSide?.pluralDisplayName, link.id);
      }
      if (link.cardinality === "one_to_many" || link.cardinality === "many_to_many") {
        assert.ok(link.toSide?.pluralDisplayName, link.id);
      }
    }
  });
});
