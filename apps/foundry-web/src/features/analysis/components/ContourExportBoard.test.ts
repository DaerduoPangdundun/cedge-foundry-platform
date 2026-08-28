import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourExportCsv,
  contourExportFileName,
  contourExportPayload
} from "./ContourExportBoard";

describe("ContourExportBoard model helpers", () => {
  it("exports escaped CSV with headers", () => {
    expect(contourExportCsv(sourceTable, true)).toBe([
      "name,house_code,location",
      "\"Blood, Manor\",H-001,\"North \"\"Wing\"\"\"",
      "Stone Keep,H-002,"
    ].join("\r\n"));
  });

  it("can omit headers for CSV downloads", () => {
    expect(contourExportCsv(sourceTable, false).split("\r\n")[0]).toBe("\"Blood, Manor\",H-001,\"North \"\"Wing\"\"\"");
  });

  it("builds an Excel-compatible HTML payload", () => {
    const payload = contourExportPayload(sourceTable, {
      format: "xls",
      fileName: "house export",
      includeHeaders: true,
      exported: false
    });

    expect(payload.fileName).toBe("house-export.xls");
    expect(payload.mimeType).toContain("application/vnd.ms-excel");
    expect(payload.content).toContain("<th>house_code</th>");
    expect(payload.content).toContain("North &quot;Wing&quot;");
  });

  it("sanitizes file names and applies the selected extension", () => {
    expect(contourExportFileName("  Haunted Houses.csv  ", "xls")).toBe("Haunted-Houses.xls");
    expect(contourExportFileName("???", "csv")).toBe("contour-export.csv");
  });
});

const sourceTable: DatasetPreviewTable = {
  columns: [
    { id: "name", label: "name", type: "string" },
    { id: "house_code", label: "house_code", type: "string" },
    { id: "location", label: "location", type: "string" }
  ],
  rows: [
    {
      name: "Blood, Manor",
      house_code: "H-001",
      location: "North \"Wing\""
    },
    {
      name: "Stone Keep",
      house_code: "H-002",
      location: ""
    }
  ],
  totalRows: 2
};
