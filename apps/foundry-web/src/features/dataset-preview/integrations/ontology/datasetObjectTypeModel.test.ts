import { describe, expect, it } from "vitest";
import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import { parseDatasetPreviewText } from "../../domain/datasetPreviewModel";
import { buildDatasetObjectCreateRequest } from "./datasetObjectTypeModel";

describe("datasetObjectTypeModel", () => {
  it("builds an object create request from dataset columns", () => {
    const resource: PlatformProjectResourceRecord = {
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
      fileNames: ["sales.csv"]
    };
    const table = parseDatasetPreviewText([
      "order_id,order_date,product_name,units_sold",
      "ORD-0001,2023-01-05,Ballpoint Pens,45"
    ].join("\n"), "sales.csv");

    const request = buildDatasetObjectCreateRequest({
      columnCount: table.columns.length,
      fileCount: 1,
      location: "Demo / sales.csv",
      resource,
      sizeLabel: "10 KB",
      table
    });

    expect(request.datasource).toMatchObject({
      id: "dataset:project-1:resource-1",
      kind: "uploaded-dataset",
      status: "ready"
    });
    expect(request.primaryKey).toBe("order_id");
    expect(request.titleProperty).toBe("product_name");
    expect(request.properties.map((property) => property.type)).toEqual(["string", "date", "string", "integer"]);
  });
});
