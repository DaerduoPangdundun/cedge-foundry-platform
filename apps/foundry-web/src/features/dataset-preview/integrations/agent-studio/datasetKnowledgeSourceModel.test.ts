import { describe, expect, it } from "vitest";
import { parseDatasetPreviewText } from "../../domain/datasetPreviewModel";
import { datasetAgentStudioDocumentationBody } from "./datasetKnowledgeSourceModel";

describe("datasetKnowledgeSourceModel", () => {
  it("builds Agent Studio documentation from a dataset preview", () => {
    const table = parseDatasetPreviewText("asset_id,pressure_psi\nP-100,72\nP-200,74", "assets.csv");
    const body = datasetAgentStudioDocumentationBody({
      name: "assets.csv",
      resourceId: "asset-dataset",
      resourceType: "upload-files"
    }, table);

    expect(body).toContain("Columns: asset_id (string), pressure_psi (integer)");
    expect(body).toContain("Row 1: asset_id: P-100; pressure_psi: 72");
  });
});
