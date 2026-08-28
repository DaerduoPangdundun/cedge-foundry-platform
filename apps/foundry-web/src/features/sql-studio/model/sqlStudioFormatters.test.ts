import { describe, expect, it } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import {
  datasetPreviewTableFromSelection,
  datasetResourceFromSelection
} from "../../dataset-preview/domain/datasetPreviewModel";
import {
  datasetSchemaJson,
  sqlStudioTablePreviewTable,
  tableToProjectResource,
  typeGlyph
} from "./sqlStudioFormatters";

describe("sqlStudioFormatters", () => {
  it("builds a Dataset Preview selection payload for SQL tables", () => {
    const table: SqlStudioTable = {
      id: "windchill_wrs_core_entityset_prodmgmt_parts",
      name: "Windchill Parts",
      path: "/微创报关单对比 demo/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
      folder: "raw_data",
      rid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
      columns: [
        { id: "Name", label: "Name", type: "string" },
        { id: "Revision", label: "Revision", type: "long" },
        { id: "IsReleased", label: "IsReleased", type: "boolean" },
        { id: "EffectiveDate", label: "EffectiveDate", type: "date" },
        { id: "ModifiedAt", label: "ModifiedAt", type: "timestamp" }
      ],
      rows: [
        {
          Name: "WCAI Robotics Platform",
          Revision: 3,
          IsReleased: true,
          EffectiveDate: "2026-06-15",
          ModifiedAt: "2026-06-15T04:23:28+08:00"
        }
      ],
      createdAt: "2026-07-05T17:17:40.000Z",
      updatedAt: "2026-07-06T08:58:00.000Z",
      rowCount: 25,
      sizeLabel: "18KB",
      mirrorId: "source-mirror:project-demo-3149a44b:source-windchill-wrs-core:sync-windchill-parts-bom",
      lastRunId: "run-windchill-parts",
      lastRunAt: "2026-07-05T17:17:50.642-07:00",
      checkpointId: "checkpoint-windchill-parts",
      checkpointCursor: "2026-07-05T16:53:51.695Z",
      checkpointStatus: "ready",
      checkpointUpdatedAt: "2026-07-05T17:18:00.000Z",
      sourceId: "source-windchill-wrs-core",
      syncId: "sync-windchill-parts-bom",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      writeOrder: {
        mode: "distributedByPartition",
        fields: [{ columnId: "ModifiedAt", direction: "desc" }]
      },
      identifierFields: ["Name"],
      updatedVia: "Data Connection mirror"
    };
    const resource = tableToProjectResource(table, "project-demo-3149a44b");
    const previewTable = sqlStudioTablePreviewTable(table);
    const selection = {
      type: "sqlStudioDataset",
      id: table.id,
      payload: { ...resource, previewTable }
    };

    expect(datasetResourceFromSelection(selection)).toEqual(expect.objectContaining({
      createdAt: "2026-07-05T17:17:40.000Z",
      name: "Windchill Parts",
      section: "datasetPreview",
      resourceType: "dataset",
      metadata: expect.objectContaining({
        datasetRid: table.rid,
        dataConnectionMirrorRows: 25,
        dataConnectionMirrorId: "source-mirror:project-demo-3149a44b:source-windchill-wrs-core:sync-windchill-parts-bom",
        dataConnectionLastRunId: "run-windchill-parts",
        dataConnectionLastRunAt: "2026-07-05T17:17:50.642-07:00",
        dataConnectionCheckpointId: "checkpoint-windchill-parts",
        dataConnectionCheckpointCursor: "2026-07-05T16:53:51.695Z",
        dataConnectionCheckpointStatus: "ready",
        dataConnectionCheckpointUpdatedAt: "2026-07-05T17:18:00.000Z",
        dataConnectionSourceId: "source-windchill-wrs-core",
        dataConnectionSyncId: "sync-windchill-parts-bom",
        dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
        locationDisplay: table.path,
        sqlStudioWriteOrderDisplay: "DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY ModifiedAt DESC",
        sqlStudioIdentifierFieldsDisplay: "Name",
        typeDisplay: "Dataset",
        updatedViaDisplay: "Data Connection mirror"
      })
    }));
    expect(datasetPreviewTableFromSelection(selection)).toEqual({
      columns: [
        { id: "Name", label: "Name", type: "string" },
        { id: "Revision", label: "Revision", type: "integer" },
        { id: "IsReleased", label: "IsReleased", type: "boolean" },
        { id: "EffectiveDate", label: "EffectiveDate", type: "date" },
        { id: "ModifiedAt", label: "ModifiedAt", type: "timestamp" }
      ],
      rows: [
        {
          Name: "WCAI Robotics Platform",
          Revision: "3",
          IsReleased: "true",
          EffectiveDate: "2026-06-15",
          ModifiedAt: "2026-06-15T04:23:28+08:00"
        }
      ],
      totalRows: 25
    });
    expect(typeGlyph("boolean")).toBe("T/F");
    expect(typeGlyph("array")).toBe("[]");
    expect(typeGlyph("map")).toBe("{}");
    expect(typeGlyph("struct")).toBe("{}");
  });

  it("preserves Iceberg column nullability and comments in schema metadata", () => {
    const schema = JSON.parse(datasetSchemaJson({
      id: "schema-table",
      name: "Schema table",
      path: "/Project/analytics_tables/Schema table",
      folder: "analytics_tables",
      rid: "ri.foundry.main.dataset.schema-table",
      columns: [
        {
          id: "status",
          label: "status",
          type: "string",
          nullable: false,
          comment: "Official status"
        }
      ],
      rows: [],
      createdAt: "2026-07-30T00:00:00.000Z",
      updatedAt: "2026-07-30T00:00:00.000Z",
      rowCount: 0,
      sizeLabel: "0B"
    })) as { fieldSchemaList: Array<Record<string, unknown>> };

    expect(schema.fieldSchemaList[0]).toEqual(expect.objectContaining({
      name: "status",
      nullable: false,
      customMetadata: { comment: "Official status" }
    }));
  });
});
