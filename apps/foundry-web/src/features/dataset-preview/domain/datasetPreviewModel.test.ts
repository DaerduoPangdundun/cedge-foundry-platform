import { describe, expect, it } from "vitest";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import {
  compareDatasetPreviewTables,
  datasetColumnProfiles,
  datasetPreviewHealthSummary,
  datasetPreviewTableFromSelection,
  datasetResourceFromSelection,
  datasetPreviewTableToCsv,
  emptyDatasetPreview,
  isDatasetPreviewComparisonCandidate,
  parseDatasetPreviewText,
  preferredDatasetFile
} from "./datasetPreviewModel";

describe("DatasetPreviewModel", () => {
  it("parses CSV text into typed preview columns and rows", () => {
    const table = parseDatasetPreviewText([
      "order_id,order_date,units_sold,unit_price_usd",
      "ORD-0001,2023-01-05,45,8.99",
      "ORD-0002,2023-01-08,3,549.00"
    ].join("\n"), "sales.csv");

    expect(table.totalRows).toBe(2);
    expect(table.columns).toEqual([
      { id: "order_id", label: "order_id", type: "string" },
      { id: "order_date", label: "order_date", type: "date" },
      { id: "units_sold", label: "units_sold", type: "integer" },
      { id: "unit_price_usd", label: "unit_price_usd", type: "double" }
    ]);
    expect(table.rows[0]).toEqual({
      order_id: "ORD-0001",
      order_date: "2023-01-05",
      units_sold: "45",
      unit_price_usd: "8.99"
    });
  });

  it("keeps timestamp columns distinct from date-only columns", () => {
    const table = parseDatasetPreviewText([
      "business_date,updated_at",
      "2026-07-11,2026-07-11T18:46:08.723Z",
      "2026-07-12,2026-07-12T02:46:08+08:00"
    ].join("\n"), "windchill.csv");

    expect(table.columns).toEqual([
      { id: "business_date", label: "business_date", type: "date" },
      { id: "updated_at", label: "updated_at", type: "timestamp" }
    ]);
  });

  it("handles quoted CSV fields", () => {
    const table = parseDatasetPreviewText("name,notes\nBallpoint Pens,\"12-pack, blue\"\nDesk,\"solid \"\"oak\"\"\"", "sales.csv");

    expect(table.rows).toEqual([
      { name: "Ballpoint Pens", notes: "12-pack, blue" },
      { name: "Desk", notes: "solid \"oak\"" }
    ]);
  });

  it("selects delimited files for preview before other uploads", () => {
    const files: PlatformProjectResourceFileRecord[] = [
      file({ fileId: "pdf", fileName: "brief.pdf", mimeType: "application/pdf" }),
      file({ fileId: "csv", fileName: "sales.csv", mimeType: "text/csv" })
    ];

    expect(preferredDatasetFile(files)?.fileId).toBe("csv");
  });

  it("selects Parquet files for preview before unsupported uploads", () => {
    const files: PlatformProjectResourceFileRecord[] = [
      file({ fileId: "pdf", fileName: "brief.pdf", mimeType: "application/pdf" }),
      file({ fileId: "parquet", fileName: "parts.parquet", mimeType: "application/vnd.apache.parquet" })
    ];

    expect(preferredDatasetFile(files)?.fileId).toBe("parquet");
  });

  it("extracts upload resources from selection", () => {
    const resource = resourceRecord({ resourceType: "upload-files" });

    expect(datasetResourceFromSelection({ type: "projectfile", id: resource.resourceId, payload: resource })).toEqual(resource);
    expect(datasetResourceFromSelection({ type: "projectfile", id: "code", payload: resourceRecord({ resourceType: "runtime-logic" }) })).toBeNull();
  });

  it("extracts inline pipeline output previews from selection", () => {
    const resource = resourceRecord({
      resourceType: "pipeline-output",
      metadata: { source: "pipeline-output" }
    });
    const previewTable = parseDatasetPreviewText("field_id,yield_bu_per_acre\nFLD-01001,165.33917236328125", "output.csv");
    const selection = {
      type: "projectfile",
      id: resource.resourceId,
      payload: { ...resource, previewTable }
    };

    expect(datasetResourceFromSelection(selection)).toEqual(expect.objectContaining({ resourceId: resource.resourceId }));
    expect(datasetPreviewTableFromSelection(selection)).toEqual(previewTable);
  });

  it("accepts pipeline output datasets from the Files directory when source metadata is omitted", () => {
    const resource = resourceRecord({
      resourceType: "dataset",
      section: "datasetPreview",
      tags: ["dataset", "pipeline-output"],
      metadata: {}
    });

    expect(datasetResourceFromSelection({
      type: "projectfile",
      id: resource.resourceId,
      payload: resource
    })).toEqual(resource);
  });

  it("represents unavailable preview data as an explicit empty table", () => {
    expect(emptyDatasetPreview()).toEqual({ columns: [], rows: [], totalRows: 0 });
  });

  it("profiles dataset columns from preview rows", () => {
    const table = parseDatasetPreviewText([
      "part_id,status,lead_time_days",
      "P-001,released,4",
      "P-002,draft,",
      "P-003,released,7"
    ].join("\n"), "parts.csv");

    expect(datasetColumnProfiles(table)).toEqual([
      {
        id: "part_id",
        label: "part_id",
        type: "string",
        filledRows: 3,
        distinctValues: 3,
        emptyRows: 0,
        sampleValues: ["P-001", "P-002", "P-003"]
      },
      {
        id: "status",
        label: "status",
        type: "string",
        filledRows: 3,
        distinctValues: 2,
        emptyRows: 0,
        sampleValues: ["released", "draft"]
      },
      {
        id: "lead_time_days",
        label: "lead_time_days",
        type: "integer",
        filledRows: 2,
        distinctValues: 2,
        emptyRows: 1,
        sampleValues: ["4", "7"]
      }
    ]);
  });

  it("derives health counters from preview, empty cells, and files", () => {
    const table = parseDatasetPreviewText([
      "part_id,status",
      "P-001,released",
      "P-002,"
    ].join("\n"), "parts.csv");

    expect(datasetPreviewHealthSummary(table, { requiresFiles: true, sourceArtifacts: 1 })).toEqual({
      attention: 1,
      emptyCells: 1,
      passing: 2,
      previewReady: true,
      sourceReady: true
    });
    expect(datasetPreviewHealthSummary({ columns: [], rows: [], totalRows: 0 }, { requiresFiles: true, sourceArtifacts: 0 })).toEqual({
      attention: 2,
      emptyCells: 0,
      passing: 1,
      previewReady: false,
      sourceReady: false
    });
    expect(datasetPreviewHealthSummary(table, { requiresFiles: false, sourceArtifacts: 0 }).sourceReady).toBe(true);
  });

  it("compares schema and row totals without inventing row identity", () => {
    const current = parseDatasetPreviewText([
      "part_id,status,lead_time_days",
      "P-001,released,4",
      "P-002,draft,7"
    ].join("\n"), "current.csv");
    const target = parseDatasetPreviewText([
      "part_id,status,cost_usd",
      "P-001,released,10.5",
      "P-002,released,12.0",
      "P-003,draft,8.0"
    ].join("\n"), "target.csv");

    expect(compareDatasetPreviewTables(current, target)).toMatchObject({
      addedColumns: [{ id: "cost_usd" }],
      changedPreviewRows: 0,
      changedTypeColumns: [],
      comparedPreviewRows: 0,
      removedColumns: [{ id: "lead_time_days" }],
      rowComparison: "unavailable",
      rowDelta: 1,
      sharedColumns: [{ id: "part_id" }, { id: "status" }]
    });
  });

  it("aligns mirrored preview rows by their stable source key", () => {
    const current = { ...parseDatasetPreviewText("_source_primary_key,status\npart:1,released\npart:2,draft", "current.csv"), identityColumnId: "_source_primary_key" };
    const reordered = { ...parseDatasetPreviewText("_source_primary_key,status\npart:2,draft\npart:1,released", "target.csv"), identityColumnId: "_source_primary_key" };

    expect(compareDatasetPreviewTables(current, reordered)).toMatchObject({
      changedPreviewRows: 0,
      comparedPreviewRows: 2,
      rowDifferences: []
    });
  });

  it("returns inspectable field changes for matched stable rows", () => {
    const current = { ...parseDatasetPreviewText("_source_primary_key,status,name\npart:1,draft,Pump", "current.csv"), identityColumnId: "_source_primary_key" };
    const target = { ...parseDatasetPreviewText("_source_primary_key,status,name\npart:1,released,Pump", "target.csv"), identityColumnId: "_source_primary_key" };

    expect(compareDatasetPreviewTables(current, target).rowDifferences).toEqual([{
      cells: [{
        column: { id: "status", label: "status", type: "string" },
        currentValue: "draft",
        targetValue: "released"
      }],
      identity: "part:1",
      status: "changed"
    }]);
  });

  it("refuses row comparison when stable keys are blank or duplicated", () => {
    const current = { ...parseDatasetPreviewText("_source_primary_key,status\n,draft\n,released", "current.csv"), identityColumnId: "_source_primary_key" };
    const target = { ...parseDatasetPreviewText("_source_primary_key,status\n,released\n,draft", "target.csv"), identityColumnId: "_source_primary_key" };

    expect(compareDatasetPreviewTables(current, target)).toMatchObject({
      changedPreviewRows: 0,
      comparedPreviewRows: 0,
      rowComparison: "unavailable",
      rowDifferences: []
    });
  });

  it("only offers structurally compatible comparison datasets", () => {
    const current = parseDatasetPreviewText("_source_primary_key,Name,State,Number\npart:1,Pump,RELEASED,P-1", "current.csv");
    const compatible = parseDatasetPreviewText("_source_primary_key,Name,State,Number,Version\npart:1,Pump,RELEASED,P-1,A", "compatible.csv");
    const unrelated = parseDatasetPreviewText("id,name,email,region\n1,Ada,a@example.com,North", "unrelated.csv");

    expect(isDatasetPreviewComparisonCandidate(current, compatible)).toBe(true);
    expect(isDatasetPreviewComparisonCandidate(current, unrelated)).toBe(false);
  });

  it("balances added and removed rows in a limited difference sample", () => {
    const current = { ...parseDatasetPreviewText("id,name\ncurrent:1,Current one\ncurrent:2,Current two", "current.csv"), identityColumnId: "id" };
    const target = { ...parseDatasetPreviewText("id,name\ntarget:1,Target one\ntarget:2,Target two", "target.csv"), identityColumnId: "id" };

    expect(compareDatasetPreviewTables(current, target).rowDifferences.map((difference) => difference.status))
      .toEqual(["removed", "added", "removed", "added"]);
  });

  it("exports preview rows as CSV", () => {
    const table = parseDatasetPreviewText("name,notes\nPump,\"line 1, north\"\nValve,\"needs \"\"check\"\"\"", "parts.csv");

    expect(datasetPreviewTableToCsv(table)).toBe([
      "name,notes",
      "Pump,\"line 1, north\"",
      "Valve,\"needs \"\"check\"\"\""
    ].join("\r\n"));
  });

});

function file(patch: Partial<PlatformProjectResourceFileRecord> = {}): PlatformProjectResourceFileRecord {
  return {
    projectId: "project-1",
    resourceId: "resource-1",
    fileId: "file-1",
    fileName: "sales.csv",
    mimeType: "text/csv",
    sizeBytes: 100,
    sha256: "abc123",
    createdAt: "2026-05-27T00:00:00.000Z",
    createdBy: "foundry-web",
    ...patch
  };
}

function resourceRecord(patch: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "sales.csv",
    kind: "file",
    resourceType: "upload-files",
    status: "draft",
    icon: "panel-table",
    createdAt: "2026-05-27T00:00:00.000Z",
    createdBy: "foundry-web",
    updatedAt: "2026-05-27T00:00:00.000Z",
    updatedBy: "foundry-web",
    tags: [],
    ...patch
  };
}
