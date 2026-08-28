import { describe, expect, it } from "vitest";
import { pipelineObjectTypeOutputIssues } from "./pipelineObjectTypeOutputModel";

const columns = [
  { key: "part_id", label: "Part ID", type: "String" },
  { key: "name", label: "Name", type: "String" }
];

describe("Pipeline Object type output model", () => {
  it("requires an explicit API ID, name, and mapped primary key", () => {
    expect(pipelineObjectTypeOutputIssues({ objectTypeName: "" }, columns)).toEqual(["id", "name", "primaryKey"]);
  });

  it("accepts a complete object contract backed by output columns", () => {
    expect(pipelineObjectTypeOutputIssues({
      objectTypeId: "Part",
      objectTypeName: "Part",
      primaryKeyColumnKey: "part_id"
    }, columns)).toEqual([]);
  });
});
