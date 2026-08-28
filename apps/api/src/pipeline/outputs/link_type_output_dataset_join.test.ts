import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDeploymentArtifact,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import { pipelineLinkTypeContract, validatePipelineLinkTypeOutputs } from "./link_type_output.js";

const binding: PipelineProjectBinding = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };

function endpoint(id: string, objectTypeId: string, key: string, values: string[]): PipelineLocalOutputRecord {
  return {
    id,
    sourceNodeId: `source-${id}`,
    targetName: objectTypeId,
    createdAt: "2026-08-01T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 10,
      columns: [{ key, label: key, type: "String" }],
      rows: values.map((value) => [value]),
      rowCount: values.length,
      datasetName: objectTypeId
    },
    ontologyOutput: { objectTypeId, objectTypeName: objectTypeId, primaryKeyColumnKey: key }
  };
}

const outputs = [endpoint("vessels", "Vessel", "vessel_id", ["V-1"]), endpoint("ports", "Port", "port_id", ["P-1"])];

function backing(rows: string[][] = [["V-1", "P-1"]]): PipelineDeploymentArtifact {
  return {
    targetId: "vessel-port-memberships",
    nodeKind: "output",
    datasetResourceId: "dataset-memberships",
    datasetName: "vessel_port_memberships",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "vessel_ref", label: "Vessel", type: "String" },
      { key: "port_ref", label: "Port", type: "String" }
    ],
    rows,
    provenance: { provider: "pipeline", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
  };
}

function link(): PipelineOntologyLinkOutputDefinition {
  return {
    id: "vessel-port-membership",
    label: "Vessel port memberships",
    fromOutputId: "vessels",
    toOutputId: "ports",
    fromSide: { displayName: "Ports", apiName: "ports" },
    toSide: { displayName: "Vessels", apiName: "vessels" },
    joinMethod: "dataset",
    cardinality: "many_to_many",
    backingOutputId: "vessel-port-memberships",
    fromColumnKey: "vessel_ref",
    toColumnKey: "port_ref",
    fromPropertyColumnKey: "vessel_id",
    toPropertyColumnKey: "port_id"
  };
}

test("Dataset join emits a governed many-to-many datasource mapping", () => {
  const emitted = pipelineLinkTypeContract(binding, link(), outputs, [backing()]).payload;
  assert.equal(emitted.joinMethod, "dataset");
  assert.equal(emitted.cardinality, "many_to_many");
  assert.deepEqual(emitted.dataSources, ["dataset:project-1:dataset-memberships"]);
  assert.deepEqual(emitted.datasetJoin, {
    dataSourceId: "dataset:project-1:dataset-memberships",
    fromColumn: "vessel_ref",
    toColumn: "port_ref",
    fromProperty: "vessel_id",
    toProperty: "port_id"
  });
});

test("Dataset join fails closed on dangling endpoint keys", () => {
  assert.throws(
    () => validatePipelineLinkTypeOutputs(binding, [link()], outputs, "feature/link", undefined, [backing([["V-404", "P-1"]])]),
    /blank or unresolved endpoint keys/
  );
});
