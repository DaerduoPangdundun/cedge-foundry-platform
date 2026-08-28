import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import { pipelineLinkTypeContract, validatePipelineLinkTypeOutputs } from "./link_type_output.js";

const binding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

function objectOutput(input: {
  id: string;
  objectTypeId: string;
  primaryKey: string;
  columns: Array<{ key: string; label: string; type: string }>;
  rows: string[][];
}): PipelineLocalOutputRecord {
  return {
    id: input.id,
    sourceNodeId: `source-${input.id}`,
    targetName: input.objectTypeId,
    createdAt: "2026-08-01T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: `${input.id}.csv`,
      sizeBytes: 10,
      columns: input.columns,
      rows: input.rows,
      rowCount: input.rows.length,
      datasetName: input.objectTypeId
    },
    ontologyOutput: {
      objectTypeId: input.objectTypeId,
      objectTypeName: input.objectTypeId,
      primaryKeyColumnKey: input.primaryKey
    }
  };
}

const outputs = [
  objectOutput({
    id: "vessels",
    objectTypeId: "Vessel",
    primaryKey: "vessel_id",
    columns: [
      { key: "vessel_id", label: "Vessel ID", type: "String" },
      { key: "port_id", label: "Port ID", type: "String" }
    ],
    rows: [["V-1", "P-1"]]
  }),
  objectOutput({
    id: "ports",
    objectTypeId: "Port",
    primaryKey: "port_id",
    columns: [{ key: "port_id", label: "Port ID", type: "String" }],
    rows: [["P-1"]]
  })
];

function link(): PipelineOntologyLinkOutputDefinition {
  return {
    id: "vessel-port",
    label: "Vessel at port",
    fromOutputId: "vessels",
    toOutputId: "ports",
    fromSide: { displayName: "Port", apiName: "port" },
    toSide: { displayName: "Vessels", pluralDisplayName: "Vessels", apiName: "vessels" },
    joinMethod: "foreign_key",
    cardinality: "many_to_one",
    sourcePropertyColumnKey: "port_id",
    targetPropertyColumnKey: "port_id",
    unresolvedTargetPolicy: "reject"
  };
}

test("Link type output requires both endpoint Object types in the same pipeline", () => {
  const invalid = link();
  invalid.toOutputId = "external-port";
  assert.throws(
    () => validatePipelineLinkTypeOutputs(binding, [invalid], outputs, "feature/link"),
    /same pipeline/
  );
});

test("Link type output fails closed on unresolved foreign keys", () => {
  const unresolved = outputs.map((output) => output.id === "vessels"
    ? { ...output, preview: { ...output.preview, rows: [["V-1", "P-404"]] } }
    : output);
  assert.throws(
    () => validatePipelineLinkTypeOutputs(binding, [link()], unresolved, "feature/link"),
    /unresolved target key P-404/
  );
});

test("Link type contract preserves the governed foreign-key relationship", () => {
  const contract = pipelineLinkTypeContract(binding, link(), outputs);
  assert.equal(contract.fromObjectTypeId, "Vessel");
  assert.equal(contract.toObjectTypeId, "Port");
  assert.equal(contract.payload.joinMethod, "foreign_key");
  assert.equal(contract.payload.sourceProperty, "port_id");
  assert.equal(contract.payload.targetProperty, "port_id");
});
