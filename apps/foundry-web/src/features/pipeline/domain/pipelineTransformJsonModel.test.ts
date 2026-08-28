import { describe, expect, it } from "vitest";
import {
  inferPipelineFieldType,
  inferPipelineFlattenFields,
  normalizePipelineFieldKey,
  parsePipelineJsonObject,
  parsePipelineJsonRecords,
  stringifyPipelineFlattenedValue,
  uniquePipelineColumnKey
} from "./pipelineTransformJsonModel";

describe("pipelineTransformJsonModel", () => {
  it("parses JSON objects, arrays, JSON lines, and parse failures", () => {
    expect(parsePipelineJsonObject("{\"name\":\"Ava\"}")).toEqual({ name: "Ava" });
    expect(parsePipelineJsonObject("[1,2]")).toBeNull();
    expect(parsePipelineJsonRecords("[{\"id\":1},{\"id\":2}]").map((entry) => entry.record)).toEqual([{ id: 1 }, { id: 2 }]);
    expect(parsePipelineJsonRecords("{\"id\":1}\n{\"id\":2}").map((entry) => entry.record)).toEqual([{ id: 1 }, { id: 2 }]);
    expect(parsePipelineJsonRecords("not-json")[0]).toEqual({ record: null, error: "Invalid JSON." });
  });

  it("infers field keys, types, flattened values, and unique generated columns", () => {
    expect(normalizePipelineFieldKey("Order ID #")).toBe("order_id");
    expect(inferPipelineFieldType(1)).toBe("Long");
    expect(inferPipelineFieldType(1.5)).toBe("Double");
    expect(inferPipelineFieldType({ nested: true })).toBe("Struct");
    expect(stringifyPipelineFlattenedValue({ nested: true })).toBe("{\"nested\":true}");
    expect(uniquePipelineColumnKey("status", [{ key: "status", label: "status", type: "String" }])).toBe("status_2");
    expect(inferPipelineFlattenFields([
      ["{\"name\":\"Ava\",\"score\":1.5}"],
      ["{\"name\":\"Ben\",\"active\":true}"]
    ], 0)).toEqual([
      { key: "name", type: "String" },
      { key: "score", type: "Double" },
      { key: "active", type: "Boolean" }
    ]);
  });
});
