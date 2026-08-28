import { describe, expect, it } from "vitest";
import {
  formatPipelineNumericCell,
  pipelineCastCell,
  pipelineGroupKeyForRow,
  pipelineNumericCell
} from "./pipelineTransformValueModel";

describe("pipelineTransformValueModel", () => {
  it("casts primitive cell values through the shared transform semantics", () => {
    expect(pipelineCastCell("42.9", "Integer")).toBe("42");
    expect(pipelineCastCell("yes", "Boolean")).toBe("true");
    expect(pipelineCastCell("no", "Boolean")).toBe("false");
    expect(pipelineCastCell("2026-05-24T10:11:12Z", "Date")).toBe("2026-05-24");
    expect(pipelineCastCell("not numeric", "Long")).toBe("");
  });


  it("normalizes numeric parsing, formatting, and group keys", () => {
    expect(pipelineNumericCell(" 12.5 ")).toBe(12.5);
    expect(pipelineNumericCell("not-a-number")).toBeNull();
    expect(formatPipelineNumericCell(42)).toBe("42");
    expect(formatPipelineNumericCell(1 / 3)).toBe("0.333333");
    expect(pipelineGroupKeyForRow(["A", "B", "C"], [2, 0])).toBe(JSON.stringify(["C", "A"]));
  });
});
