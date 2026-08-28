import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import {
  newPipelineLinkTypeOutput,
  pipelineLinkTypeOutputIssues,
  pipelineLinkTypeOutputsAreValid
} from "./pipelineLinkTypeOutputModel";

const output = (id: string, objectTypeId: string, columns: string[]): PipelineLocalOutputRecord => ({
  id,
  sourceNodeId: `source-${id}`,
  targetName: objectTypeId,
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular",
    fileName: `${id}.csv`,
    sizeBytes: 10,
    columns: columns.map((key) => ({ key, label: key, type: "String" })),
    rows: [],
    rowCount: 0,
    datasetName: objectTypeId
  },
  ontologyOutput: {
    objectTypeId,
    objectTypeName: objectTypeId,
    primaryKeyColumnKey: columns[0]
  }
});

const outputs = [output("vessels", "Vessel", ["vessel_id", "port_id"]), output("ports", "Port", ["port_id"])];

describe("Pipeline Link type output model", () => {
  it("creates an honest incomplete contract from two real Object type outputs", () => {
    expect(newPipelineLinkTypeOutput(outputs)).toMatchObject({
      id: "",
      fromOutputId: "vessels",
      toOutputId: "ports",
      sourcePropertyColumnKey: "",
      targetPropertyColumnKey: "port_id"
    });
  });

  it("requires endpoint names, API names, and a type-compatible foreign key", () => {
    const definition = newPipelineLinkTypeOutput(outputs)!;
    expect(pipelineLinkTypeOutputIssues(definition, outputs)).toEqual(expect.arrayContaining([
      "id", "label", "fromDisplayName", "toDisplayName", "fromApiName", "toApiName", "sourceProperty"
    ]));
    expect(pipelineLinkTypeOutputsAreValid([{ ...definition, id: "vessel-port" }], outputs)).toBe(false);
  });

  it("accepts a many-to-many join table only when both columns map to endpoint primary keys", () => {
    const joinOutput = output("memberships", "Memberships", ["vessel_ref", "port_ref"]);
    delete joinOutput.ontologyOutput;
    const definition = {
      id: "vessel-port-membership",
      label: "Vessel port memberships",
      fromOutputId: "vessels",
      toOutputId: "ports",
      fromSide: { displayName: "Ports", apiName: "ports" },
      toSide: { displayName: "Vessels", apiName: "vessels" },
      joinMethod: "dataset" as const,
      cardinality: "many_to_many" as const,
      backingOutputId: "memberships",
      fromColumnKey: "vessel_ref",
      toColumnKey: "port_ref",
      fromPropertyColumnKey: "vessel_id",
      toPropertyColumnKey: "port_id"
    };
    expect(pipelineLinkTypeOutputIssues(definition, [...outputs, joinOutput])).toEqual([]);
    expect(pipelineLinkTypeOutputIssues({ ...definition, toColumnKey: "vessel_ref" }, [...outputs, joinOutput])).toContain("toColumn");
  });
});
