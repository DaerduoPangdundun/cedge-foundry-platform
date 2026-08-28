import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  pipelineDatasetOutputSchemaStatus,
  pipelineDatasetOutputParquetUnsupportedColumns,
  pipelineDatasetOutputWithAddedColumn,
  pipelineDatasetOutputSettingsForColumns,
  pipelineDatasetOutputSettingsWithObjectPrimaryKey,
  pipelineDatasetOutputWithColumnRequired,
  pipelineDatasetOutputWithExpectation,
  pipelineDatasetOutputWithMovedSchemaColumn,
  pipelineDatasetOutputWithSchemaColumn,
  pipelineDatasetOutputWithSchemaMode
} from "./pipelineDatasetOutputSettingsModel";

const columns: PipelinePreviewColumn[] = [
  { key: "part_number", label: "Part number", type: "String" },
  { key: "quantity", label: "Quantity", type: "Integer" }
];

describe("pipeline dataset output settings model", () => {
  it("creates an inherited, default-snapshot contract from visible columns", () => {
    const settings = pipelineDatasetOutputSettingsForColumns(undefined, columns);
    expect(settings.schema?.mode).toBe("inherit");
    expect(settings.schema?.columns.map((column) => column.sourceColumnKey)).toEqual([
      "part_number",
      "quantity"
    ]);
    expect(settings.writeMode?.mode).toBe("default");
    expect(settings.writeFormat).toBe("csv");
  });

  it("preserves a pending one-time Dataset ownership claim", () => {
    const overwriteDataset = {
      resourceId: "dataset-existing",
      claimId: "claim-1",
      status: "requested" as const,
      requestedAt: "2026-08-01T00:00:00.000Z",
      expectedUpdatedAt: "revision-7"
    };
    const settings = pipelineDatasetOutputSettingsForColumns({ overwriteDataset }, columns);
    expect(settings.overwriteDataset).toEqual(overwriteDataset);
  });

  it("preserves an explicit Parquet write format", () => {
    expect(pipelineDatasetOutputSettingsForColumns({ writeFormat: "parquet" }, columns).writeFormat)
      .toBe("parquet");
  });

  it("inherits an object primary key only when a keyed write mode has no explicit keys", () => {
    expect(pipelineDatasetOutputSettingsWithObjectPrimaryKey(
      { writeMode: { mode: "snapshotReplace" } },
      "part_number"
    ).writeMode?.primaryKeyColumnKeys).toEqual(["part_number"]);
    expect(pipelineDatasetOutputSettingsWithObjectPrimaryKey(
      { writeMode: { mode: "snapshotReplace", primaryKeyColumnKeys: ["quantity"] } },
      "part_number"
    ).writeMode?.primaryKeyColumnKeys).toEqual(["quantity"]);
  });

  it("reports output columns that cannot be serialized as Parquet", () => {
    expect(pipelineDatasetOutputParquetUnsupportedColumns([
      ...columns,
      { key: "attributes", label: "Attributes", type: "struct" }
    ])).toEqual(["Attributes"]);
  });

  it("retains the explicit column contract when switching schema modes", () => {
    const inherited = pipelineDatasetOutputSettingsForColumns(undefined, columns);
    const configured = pipelineDatasetOutputWithSchemaMode(inherited, "configured", columns);
    const optional = pipelineDatasetOutputWithColumnRequired(configured, "quantity", false);

    expect(optional.schema?.mode).toBe("configured");
    expect(optional.schema?.columns.find((column) => column.key === "quantity")?.required).toBe(false);
  });

  it("replaces legacy unmapped placeholders when explicit schema is enabled", () => {
    const configured = pipelineDatasetOutputWithSchemaMode({
      schema: {
        mode: "inherit",
        columns: [{ key: "part_number", type: "String", sourceColumnKey: "", required: true }]
      }
    }, "configured", columns);
    expect(configured.schema?.columns.map((column) => column.sourceColumnKey)).toEqual([
      "part_number",
      "quantity"
    ]);
  });

  it("adds and removes deterministic expectations without duplicating them", () => {
    const settings = pipelineDatasetOutputSettingsForColumns(undefined, columns);
    const expectation = {
      id: "primary-key",
      kind: "primaryKey" as const,
      columnKeys: ["part_number", "quantity"]
    };
    const added = pipelineDatasetOutputWithExpectation(settings, expectation, true);
    const replaced = pipelineDatasetOutputWithExpectation(added, expectation, true);
    const removed = pipelineDatasetOutputWithExpectation(replaced, expectation, false);

    expect(replaced.expectations).toHaveLength(1);
    expect(replaced.expectations?.[0]).toEqual(expectation);
    expect(removed.expectations).toEqual([]);
  });

  it("reports mapped, dropped, and invalid configured schema columns", () => {
    const configured = pipelineDatasetOutputWithSchemaMode(
      pipelineDatasetOutputSettingsForColumns(undefined, columns),
      "configured",
      columns
    );
    const renamed = pipelineDatasetOutputWithSchemaColumn(configured, 0, {
      key: "part_id",
      label: "part_id"
    });
    const withoutQuantity = {
      ...renamed,
      schema: { ...renamed.schema!, columns: renamed.schema!.columns.slice(0, 1) }
    };
    const invalid = pipelineDatasetOutputWithAddedColumn(withoutQuantity);

    expect(pipelineDatasetOutputSchemaStatus(renamed, columns)).toEqual({
      mapped: 2, total: 2, dropped: 0, errorCount: 0
    });
    expect(pipelineDatasetOutputSchemaStatus(invalid, columns)).toEqual({
      mapped: 1, total: 2, dropped: 1, errorCount: 1
    });
  });

  it("reorders configured output columns without changing their mappings", () => {
    const configured = pipelineDatasetOutputWithSchemaMode(
      pipelineDatasetOutputSettingsForColumns(undefined, columns),
      "configured",
      columns
    );
    const moved = pipelineDatasetOutputWithMovedSchemaColumn(configured, 1, -1);
    expect(moved.schema?.columns.map((column) => column.sourceColumnKey)).toEqual([
      "quantity",
      "part_number"
    ]);
  });
});
