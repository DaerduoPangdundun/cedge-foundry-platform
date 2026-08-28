import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  selectedRightColumnKeys,
  suggestedJoinKey
} from "./pipelineJoinModel";
import type { JoinConfig } from "../core/pipelineTypes";

const leftColumns: PipelinePreviewColumn[] = [
  { key: "customer_id", label: "Customer ID", type: "String" },
  { key: "name", label: "Name", type: "String" }
];

const rightColumns: PipelinePreviewColumn[] = [
  { key: "customer_id", label: "Customer ID", type: "String" },
  { key: "name", label: "Name", type: "String" },
  { key: "segment", label: "Segment", type: "String" }
];

describe("pipelineJoinModel", () => {
  it("suggests a matching preferred join key", () => {
    expect(suggestedJoinKey(leftColumns, rightColumns)).toBe("customer_id");
  });

  it("filters explicit right column selections against available right columns", () => {
    const config: JoinConfig = {
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left",
      leftKey: "customer_id",
      rightKey: "customer_id",
      rightSelectedColumnKeys: ["segment", "missing_column"]
    };

    expect(selectedRightColumnKeys(leftColumns, rightColumns, config)).toEqual(["segment"]);
  });
});
