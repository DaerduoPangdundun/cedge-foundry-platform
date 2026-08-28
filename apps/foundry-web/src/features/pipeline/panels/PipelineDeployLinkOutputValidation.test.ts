import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord, PipelineOntologyLinkOutputDefinition } from "#shared/pipeline";
import { pipelineDeployInvalidLinkOutputs } from "./PipelineDeployPanel";

const objectOutput = (id: string, columns: string[]): PipelineLocalOutputRecord => ({
  id,
  sourceNodeId: `source-${id}`,
  targetName: id,
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular",
    fileName: `${id}.csv`,
    sizeBytes: 10,
    columns: columns.map((key) => ({ key, label: key, type: "String" })),
    rows: [],
    rowCount: 0,
    datasetName: id
  },
  ontologyOutput: { objectTypeId: id, objectTypeName: id, primaryKeyColumnKey: columns[0] }
});

const outputs = [objectOutput("Vessel", ["vessel_id", "port_id"]), objectOutput("Port", ["port_id"])];
const definition: PipelineOntologyLinkOutputDefinition = {
  id: "vessel-port",
  label: "Vessel at port",
  fromOutputId: "Vessel",
  toOutputId: "Port",
  fromSide: { displayName: "Port", apiName: "port" },
  toSide: { displayName: "Vessels", apiName: "vessels" },
  joinMethod: "foreign_key",
  cardinality: "many_to_one",
  sourcePropertyColumnKey: "port_id",
  targetPropertyColumnKey: "port_id"
};

describe("Pipeline deploy Link type validation", () => {
  it("blocks an incomplete selected Link type but ignores an unselected relationship", () => {
    const invalid = { ...definition, sourcePropertyColumnKey: "" };
    expect(pipelineDeployInvalidLinkOutputs([invalid], outputs, new Set(["Vessel", "Port"]))).toEqual([invalid]);
    expect(pipelineDeployInvalidLinkOutputs([invalid], outputs, new Set(["Vessel"]))).toEqual([]);
  });

  it("blocks duplicate Link type IDs", () => {
    expect(pipelineDeployInvalidLinkOutputs([definition, { ...definition }], outputs, new Set(["Vessel", "Port"]))).toHaveLength(2);
  });

  it("includes a Dataset join only when its join-table output is selected", () => {
    const memberships = objectOutput("Memberships", ["vessel_ref", "port_ref"]);
    delete memberships.ontologyOutput;
    const datasetLink: PipelineOntologyLinkOutputDefinition = {
      ...definition,
      joinMethod: "dataset",
      cardinality: "many_to_many",
      backingOutputId: "Memberships",
      fromColumnKey: "vessel_ref",
      toColumnKey: "port_ref",
      fromPropertyColumnKey: "vessel_id",
      toPropertyColumnKey: "port_id"
    };
    expect(pipelineDeployInvalidLinkOutputs([datasetLink], [...outputs, memberships], new Set(["Vessel", "Port"]))).toEqual([]);
    expect(pipelineDeployInvalidLinkOutputs([{ ...datasetLink, fromColumnKey: "" }], [...outputs, memberships], new Set(["Vessel", "Port", "Memberships"]))).toHaveLength(1);
  });
});
