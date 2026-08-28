import { describe, expect, it } from "vitest";
import type { Selection } from "../../../shared/types";
import { datasetPreviewTableFromSelection, datasetResourceFromSelection } from "./datasetPreviewModel";

const selection: Selection = {
  type: "projectfile",
  id: "external-orders",
  payload: {
    projectId: "project-1",
    resourceId: "external-orders",
    resourceType: "virtual-table",
    name: "External orders",
    metadata: {
      externalLocation: "s3://exports/orders/part-00000.parquet",
      rowCount: 12,
      schema: [
        { key: "order_id", label: "Order ID", type: "string" },
        { key: "created_at", label: "Created at", type: "timestamp" }
      ]
    }
  }
};

describe("Dataset Preview Virtual Table projection", () => {
  it("opens the project resource and exposes schema evidence without inventing rows", () => {
    expect(datasetResourceFromSelection(selection)).toEqual(expect.objectContaining({ resourceType: "virtual-table" }));
    expect(datasetPreviewTableFromSelection(selection)).toEqual({
      columns: [
        { id: "order_id", label: "Order ID", type: "string" },
        { id: "created_at", label: "Created at", type: "timestamp" }
      ],
      rows: [],
      totalRows: 12
    });
  });
});
