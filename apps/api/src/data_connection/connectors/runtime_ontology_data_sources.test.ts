import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { creoDataConnectionConnectorCatalog } from "./creo/creo_connector_catalog.js";
import { creoConnectorConfig } from "./creo/creo_connector_config.js";
import { matlabDataConnectionConnectorCatalog } from "./matlab/matlab_connector_catalog.js";
import { matlabConnectorConfig } from "./matlab/matlab_connector_config.js";
import { cadTakeoffConnectorCatalog } from "./cad_takeoff/catalog.js";
import { cadTakeoffConnectorConfig } from "./cad_takeoff/config.js";
import {
  CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  heavyConnectorRuntimeOntologyDataSources
} from "./runtime_ontology_data_sources.js";

describe("heavy connector runtime ontology data sources", () => {
  it("keeps connector catalog references aligned with shared ontology definitions", () => {
    const sourceIds = new Set(heavyConnectorRuntimeOntologyDataSources().map((source) => source.id));
    const creo = creoDataConnectionConnectorCatalog("2026-07-03T00:00:00.000Z", creoConnectorConfig({}));
    const matlab = matlabDataConnectionConnectorCatalog("2026-07-03T00:00:00.000Z", matlabConnectorConfig({}));
    const cad = cadTakeoffConnectorCatalog("2026-08-12T00:00:00.000Z", cadTakeoffConnectorConfig({}));

    assert.equal(sourceIds.has(CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(sourceIds.has(CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.equal(sourceIds.has(MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID), true);
    assert.deepEqual(creo.sources[0]?.ontologyDataSources, [CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID]);
    assert.deepEqual(matlab.sources[0]?.ontologyDataSources, [MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID]);
    assert.deepEqual(cad.sources[0]?.ontologyDataSources, [CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID]);
  });
});
