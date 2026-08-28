import { describe, expect, it } from "vitest";
import {
  generatedJoinTableMutationIssues,
  normalizedGeneratedJoinTableMutations
} from "./GeneratedJoinTableMaintenanceModel";

describe("GeneratedJoinTableMaintenanceModel", () => {
  it("detects blank and duplicate relationship mutations before upload", () => {
    expect(generatedJoinTableMutationIssues([
      { operation: "upsert", fromValue: "A-1", toValue: "WO-1" },
      { operation: "delete", fromValue: "A-1", toValue: "WO-1" },
      { operation: "upsert", fromValue: "A-2", toValue: "" }
    ]).map((issue) => issue.code)).toEqual(["duplicate_pair", "blank_value"]);
  });

  it("normalizes bounded mutation batches without constructing snapshots", () => {
    expect(normalizedGeneratedJoinTableMutations([
      { operation: "upsert", fromValue: " A-1 ", toValue: " WO-1 " },
      { operation: "delete", fromValue: "A-2", toValue: "WO-2" }
    ])).toEqual([
      { operation: "upsert", fromValue: "A-1", toValue: "WO-1" },
      { operation: "delete", fromValue: "A-2", toValue: "WO-2" }
    ]);
  });
});
