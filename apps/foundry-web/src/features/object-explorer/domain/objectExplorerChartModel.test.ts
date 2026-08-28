import { describe, expect, it } from "vitest";
import {
  objectExplorerChartData,
  objectExplorerDefaultChartPropertyIds,
  objectExplorerMoveChart
} from "./objectExplorerChartModel";

describe("Object Explorer chart model", () => {
  it("derives a bounded default layout from live object type metadata", () => {
    expect(objectExplorerDefaultChartPropertyIds({
      id: "PortCall",
      label: "Port call",
      description: "",
      category: "Maritime",
      primaryKey: "id",
      displayField: "vesselName",
      keyProperties: ["status"],
      dataSources: [],
      tools: [],
      properties: [
        { id: "status", label: "Status", type: "string" },
        { id: "vesselName", label: "Vessel", type: "string" },
        { id: "embedding", label: "Embedding", type: "vector" }
      ]
    })).toEqual(["status", "vesselName"]);
  });

  it("normalizes governed Object Index aggregation buckets", () => {
    expect(objectExplorerChartData({
      ok: true,
      kind: "object_aggregation",
      generatedAt: "2026-01-01T00:00:00.000Z",
      objectTypeId: "PortCall",
      groupBy: { kind: "values", propertyId: "status", selection: "top" },
      metric: { operation: "count" },
      totalObjects: 3,
      buckets: [{ key: "Open", objectCount: 3, metricValue: 3 }]
    })).toEqual([{ key: "Open:0", value: "Open", count: 3 }]);
  });

  it("reorders charts without mutating the layout", () => {
    const layout = ["status", "eta", "vessel"];
    expect(objectExplorerMoveChart(layout, "eta", -1)).toEqual(["eta", "status", "vessel"]);
    expect(layout).toEqual(["status", "eta", "vessel"]);
  });
});
