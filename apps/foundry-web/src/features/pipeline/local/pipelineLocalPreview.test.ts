import { describe, expect, it } from "vitest";
import { normalizePipelineLocalFilePreview } from "./pipelineLocalPreview";

describe("normalizePipelineLocalFilePreview", () => {
  it("normalizes common tabular previews and stringifies row cells", () => {
    const preview = normalizePipelineLocalFilePreview({
      kind: "tabular",
      fileName: "orders.csv",
      mimeType: "text/csv",
      sizeBytes: 128,
      columns: [{ key: "id" }, { label: "Amount", type: "Double", origin: "orders.csv" }],
      rows: [["A-1", 42], [null, undefined]],
      datasetName: "orders",
      contentText: "id,amount"
    });

    expect(preview).toEqual({
      kind: "tabular",
      fileName: "orders.csv",
      mimeType: "text/csv",
      sizeBytes: 128,
      columns: [
        { key: "id", label: "Column 1", type: "string" },
        { key: "column_2", label: "Amount", type: "Double", origin: "orders.csv" }
      ],
      rows: [["A-1", "42"], ["", ""]],
      rowCount: 2,
      datasetName: "orders",
      contentText: "id,amount"
    });
  });

  it("keeps upload empty previews unstructured while transform previews default tabular", () => {
    const emptyPreview = {
      fileName: "notes.txt",
      sizeBytes: 12,
      columns: [],
      rows: [],
      datasetName: "notes"
    };

    expect(normalizePipelineLocalFilePreview(emptyPreview, { inferEmptyUnstructured: true })?.kind).toBe("unstructured");
    expect(normalizePipelineLocalFilePreview(emptyPreview)?.kind).toBe("tabular");
  });

  it("preserves dataset reference and column source metadata", () => {
    const preview = normalizePipelineLocalFilePreview({
      kind: "tabular",
      fileName: "training.dataset",
      sizeBytes: 256,
      columns: [{
        key: "field_id",
        label: "field_id",
        type: "String",
        origin: "training",
        sourceId: "crop-yield-training",
        sourceField: "field_id",
        ontologyDataSourceId: "crop-yield-training"
      }],
      rows: [["FLD-01001"]],
      datasetName: "training",
      datasetReference: {
        datasetId: "crop-yield-training",
        sourceId: "crop-yield-training",
        projectId: "project-1",
        resourceId: "crop-yield-training",
        resourceType: "upload-files"
      }
    });

    expect(preview?.datasetReference).toMatchObject({
      sourceId: "crop-yield-training",
      projectId: "project-1",
      resourceId: "crop-yield-training"
    });
    expect(preview?.columns[0]).toMatchObject({
      sourceId: "crop-yield-training",
      sourceField: "field_id",
      ontologyDataSourceId: "crop-yield-training"
    });
  });

  it("rejects output previews without required metadata", () => {
    const preview = normalizePipelineLocalFilePreview({
      kind: "unstructured",
      mimeType: "text/plain",
      contentText: "ignored",
      columns: [{ label: "Value" }],
      rows: [[7]]
    });

    expect(preview).toBeNull();
  });
});
