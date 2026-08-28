import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact, PipelineProjectBinding } from "#shared/pipeline";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import {
  pipelineObjectTypeContract,
  validatePipelineObjectTypeOutputs
} from "./object_type_output.js";

const binding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

function artifact(rows: string[][] = [["P-1", "Pump"]]): PipelineDeploymentArtifact {
  return {
    targetId: "parts-output",
    nodeKind: "localOutput",
    datasetName: "Parts",
    datasetResourceId: "dataset-parts",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "part_id", label: "Part ID", type: "String" },
      { key: "name", label: "Name", type: "String" }
    ],
    rows,
    ontologyOutput: {
      objectTypeId: "Part",
      objectTypeName: "Part",
      objectTypePluralName: "Parts",
      primaryKeyColumnKey: "part_id"
    },
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

test("Object type output validation fails closed on duplicate materialized primary keys", () => {
  assert.throws(() => validatePipelineObjectTypeOutputs(binding, [artifact([
    ["P-1", "A"],
    ["P-1", "B"]
  ])], "main", {} as PlatformFoundryConfigService), /duplicate primary key P-1/);
});

test("Object type output validation requires Foundry Config before main Dataset writes", () => {
  assert.throws(() => validatePipelineObjectTypeOutputs(binding, [artifact()], "main"), /require Foundry Config/);
});

test("Object type output validation rejects field types that do not match the backing Dataset", () => {
  const invalid = artifact();
  invalid.ontologyOutput!.fields = [{
    columnKey: "part_id",
    displayName: "Part ID",
    type: "Integer",
    primaryKey: true
  }];
  assert.throws(
    () => validatePipelineObjectTypeOutputs(binding, [invalid], "main", {} as PlatformFoundryConfigService),
    /type Integer does not match output type String/
  );
});

test("Object type output accepts valid and blank optional OntologyGeoPoint values", () => {
  for (const value of ["1.375,103.839", ""]) {
    const geoArtifact = artifact();
    geoArtifact.columns.push({ key: "area_geopoint", label: "areaGeoPoint", type: "OntologyGeoPoint" });
    geoArtifact.rows = [["P-1", "Pump", value]];
    assert.doesNotThrow(() => validatePipelineObjectTypeOutputs(binding, [geoArtifact], "feature/geopoint"));
  }
});

test("Object type output rejects invalid nonblank OntologyGeoPoint values", () => {
  for (const value of ["103.839,1.375", "1.375,220", "north,east"]) {
    const geoArtifact = artifact();
    geoArtifact.columns.push({ key: "area_geopoint", label: "areaGeoPoint", type: "OntologyGeoPoint" });
    geoArtifact.rows = [["P-1", "Pump", value]];
    assert.throws(
      () => validatePipelineObjectTypeOutputs(binding, [geoArtifact], "feature/geopoint"),
      /invalid OntologyGeoPoint/
    );
  }
});

test("Object type contract binds the persisted Dataset and pipeline resource", () => {
  const editable = artifact();
  editable.ontologyOutput = {
    ...editable.ontologyOutput!,
    manualEditsAllowed: true,
    writeMode: "mutable",
    fields: [
      { columnKey: "part_id", propertyId: "partId", displayName: "Part ID", type: "String", required: true },
      { columnKey: "name", displayName: "Name", type: "String", required: true }
    ]
  };
  const contract = pipelineObjectTypeContract(binding, editable);
  assert.equal(contract.datasourceId, "dataset:project-1:dataset-parts");
  assert.deepEqual(contract.payload.dataSources, ["dataset:project-1:dataset-parts"]);
  assert.deepEqual(contract.payload.keyProperties, ["partId"]);
  assert.deepEqual(contract.payload.sourceBlueprint, {
    kind: "pipeline_output",
    outputName: "Parts",
    manualEditsAllowed: true,
    writeMode: "mutable"
  });
  assert.deepEqual(contract.payload.properties, [
    { id: "partId", label: "Part ID", type: "string", required: true, sourceField: "part_id" },
    { id: "name", label: "Name", type: "string", required: true, sourceField: "name" }
  ]);
  assert.deepEqual(contract.payload.pipelineOutputBinding, {
    pipelineResourceId: "pipeline-1",
    outputId: "parts-output",
    datasetResourceId: "dataset-parts"
  });
});

test("auto-generated Object type properties preserve valid original camelCase column labels", () => {
  const camelCaseArtifact: PipelineDeploymentArtifact = {
    ...artifact(),
    columns: [
      { key: "farmid", label: "farmId", type: "String" },
      { key: "countrycode", label: "countryCode", type: "String" },
      { key: "updatedat", label: "updatedAt", type: "Timestamp" }
    ],
    rows: [["DEMO-FARM-1", "SG", "2026-07-21T08:00:00Z"]],
    ontologyOutput: {
      objectTypeId: "AquacultureFarm",
      objectTypeName: "Farm",
      primaryKeyColumnKey: "farmid"
    }
  };
  const contract = pipelineObjectTypeContract(binding, camelCaseArtifact);
  assert.deepEqual(contract.payload.keyProperties, ["farmId"]);
  assert.deepEqual(contract.payload.properties, [
    { id: "farmId", label: "farmId", type: "string", required: true, sourceField: "farmId" },
    { id: "countryCode", label: "countryCode", type: "string", required: false, sourceField: "countryCode" },
    { id: "updatedAt", label: "updatedAt", type: "timestamp", required: false, sourceField: "updatedAt" }
  ]);
});

test("Object type contract publishes a point binding for canonical longitude and latitude columns", () => {
  const geoArtifact = artifact();
  geoArtifact.columns.push(
    { key: "longitude", label: "longitude", type: "Double" },
    { key: "latitude", label: "latitude", type: "Double" }
  );
  geoArtifact.rows = [["P-1", "Pump", "103.839", "1.375"]];
  const contract = pipelineObjectTypeContract(binding, geoArtifact);
  assert.deepEqual(contract.payload.spatial, {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    }]
  });
});

test("Object type contract publishes a point binding for degree-suffixed vessel coordinates", () => {
  const vesselArtifact = artifact();
  vesselArtifact.columns.push(
    { key: "longitudeDegrees", label: "longitudeDegrees", type: "Double" },
    { key: "latitudeDegrees", label: "latitudeDegrees", type: "Double" }
  );
  vesselArtifact.rows = [["P-1", "Vessel", "103.82", "1.26"]];
  const contract = pipelineObjectTypeContract(binding, vesselArtifact);
  assert.deepEqual(contract.payload.spatial, {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitudeDegrees",
      latitudePropertyId: "latitudeDegrees"
    }]
  });
});
