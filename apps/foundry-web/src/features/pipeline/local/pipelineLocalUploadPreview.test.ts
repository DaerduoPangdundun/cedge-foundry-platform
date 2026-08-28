import { describe, expect, it } from "vitest";
import {
  formatFileSize,
  isImagePipelineUploadFile,
  isJsonPipelineUploadFile,
  pipelineLocalUploadPreviewFromText
} from "./pipelineLocalUploadPreview";

describe("pipelineLocalUploadPreview", () => {
  it("parses delimited upload text into stable preview columns and rows", () => {
    const preview = pipelineLocalUploadPreviewFromText(
      "orders.csv",
      "ID,ID,Amount,Created\nA-1,A-1,12.5,2026-06-03\nB-2,B-2,7,2026-06-04\n",
      128,
      "text/csv"
    );

    expect(preview).toMatchObject({
      kind: "tabular",
      fileName: "orders.csv",
      datasetName: "orders",
      rowCount: 2
    });
    expect(preview.columns.map((column) => [column.key, column.type])).toEqual([
      ["ID", "string"],
      ["ID_2", "string"],
      ["Amount", "number"],
      ["Created", "datetime"]
    ]);
    expect(preview.rows).toEqual([
      ["A-1", "A-1", "12.5", "2026-06-03"],
      ["B-2", "B-2", "7", "2026-06-04"]
    ]);
  });

  it("preserves valid camelCase headers for ontology source-field mappings", () => {
    const preview = pipelineLocalUploadPreviewFromText(
      "farms.csv",
      "farmId,countryCode,updatedAt\nDEMO-FARM-1,SG,2026-07-21T08:00:00+08:00\n",
      96,
      "text/csv"
    );

    expect(preview.columns.map((column) => column.key)).toEqual(["farmId", "countryCode", "updatedAt"]);
  });

  it("keeps non-delimited uploads as unstructured previews", () => {
    const preview = pipelineLocalUploadPreviewFromText("notes.txt", "hello", 5, "text/plain");

    expect(preview).toMatchObject({
      kind: "unstructured",
      fileName: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      contentText: "hello"
    });
    expect(formatFileSize(1536)).toBe("1.5 KB");
  });

  it("recognizes image uploads as media-like unstructured sources", () => {
    const preview = pipelineLocalUploadPreviewFromText("scientific-table.png", "binary-ish", 4096, "image/png");

    expect(isImagePipelineUploadFile("scientific-table.png", "image/png")).toBe(true);
    expect(preview).toMatchObject({
      kind: "unstructured",
      fileName: "scientific-table.png",
      mimeType: "image/png",
      datasetName: "scientific_table",
      rowCount: 1
    });
    expect(preview.contentText).toBeUndefined();
  });

  it("extracts data.gov.sg records from a nested result envelope", () => {
    const preview = pipelineLocalUploadPreviewFromText(
      "vessel-arrivals.json",
      JSON.stringify({
        success: true,
        result: {
          total: 377,
          records: [
            { _id: 1, month: "2026-05", number_of_vessels: "10430", gross_tonnage: "301234.5" },
            { _id: 2, month: "2026-04", number_of_vessels: "001729", gross_tonnage: "299100" }
          ]
        }
      }),
      512,
      "application/json"
    );

    expect(isJsonPipelineUploadFile("vessel-arrivals.json", "application/json; charset=utf-8")).toBe(true);
    expect(preview).toMatchObject({
      kind: "tabular",
      datasetName: "vessel_arrivals",
      recordPath: "result.records",
      rowCount: 2
    });
    expect(preview.columns.map((column) => [column.key, column.type])).toEqual([
      ["id", "number"],
      ["month", "string"],
      ["number_of_vessels", "string"],
      ["gross_tonnage", "number"]
    ]);
    expect(preview.rows[0]).toEqual(["1", "2026-05", "10430", "301234.5"]);
  });

  it("selects a preferred records array instead of unrelated envelope arrays", () => {
    const preview = pipelineLocalUploadPreviewFromText(
      "response.json",
      JSON.stringify({
        warnings: [{ code: "stale" }, { code: "cached" }, { code: "public" }],
        data: { items: [{ id: "001", name: "Tuas" }] }
      }),
      256,
      "text/json"
    );

    expect(preview).toMatchObject({ kind: "tabular", recordPath: "data.items", rowCount: 1 });
    expect(preview.columns.map((column) => [column.key, column.type])).toEqual([
      ["id", "string"],
      ["name", "string"]
    ]);
  });
});
