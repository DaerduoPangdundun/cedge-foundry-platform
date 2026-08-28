import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { localOutputRecordFromNode } from "./pipelineLocalOutputModel";

const sourceNode = {
  id: "transform-1",
  kind: "source",
  label: "Parts",
  subtitle: "",
  status: "ready",
  target: "Parts",
  payload: { target: "Parts", syncs: [] },
  provenance: {
    sourceContract: "test",
    confidence: "derived"
  },
  x: 10,
  y: 10,
  localPreview: {
    kind: "tabular",
    fileName: "parts.csv",
    sizeBytes: 10,
    columns: [{ key: "part_id", label: "Part ID", type: "String" }],
    rows: [["P-1"]],
    rowCount: 1,
    datasetName: "Parts"
  }
} satisfies PipelineNode;

describe("Pipeline local output model", () => {
  it("creates an incomplete Object type draft without inventing API ID or primary key", () => {
    const output = localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Parts output",
      outputType: "objectType",
      createdAt: "2026-08-01T00:00:00.000Z"
    });
    expect(output?.ontologyOutput).toEqual({ objectTypeName: "Parts output" });
  });

  it("converts an Object type output back to a Dataset without retaining its Ontology contract", () => {
    const objectOutput = localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Parts output",
      outputType: "objectType"
    })!;
    const datasetOutput = localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Parts output",
      existingRecord: objectOutput,
      outputType: "dataset"
    });
    expect(datasetOutput?.ontologyOutput).toBeUndefined();
  });

  it("creates a transactional Media Set output only from an unstructured source", () => {
    const mediaNode = {
      ...sourceNode,
      id: "local-upload:media-resource:0",
      label: "Inspection photo",
      localPreview: {
        kind: "unstructured" as const,
        fileName: "inspection.png",
        mimeType: "image/png",
        sizeBytes: 42,
        columns: [],
        rows: [],
        rowCount: 1,
        datasetName: "Inspection photo"
      }
    } satisfies PipelineNode;
    const output = localOutputRecordFromNode({
      node: mediaNode,
      defaultTargetName: "Clean inspection media",
      outputType: "mediaSet"
    });
    expect(output?.mediaSetOutput).toMatchObject({
      title: "Clean inspection media",
      mediaType: "image",
      format: "image/png",
      transactionMode: "transactional"
    });
    expect(localOutputRecordFromNode({ node: sourceNode, defaultTargetName: "bad", outputType: "mediaSet" })).toBeNull();
  });

  it("creates a Parquet Virtual Table draft bound to the selected writable Source", () => {
    const output = localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Parts external",
      outputType: "virtualTable",
      virtualTableSourceId: "s3-source"
    });
    expect(output?.virtualTableOutput).toMatchObject({
      title: "Parts external",
      sourceId: "s3-source",
      locator: { kind: "object_storage", format: "parquet" }
    });
    expect(output?.ontologyOutput).toBeUndefined();
    expect(output?.mediaSetOutput).toBeUndefined();
  });
});
