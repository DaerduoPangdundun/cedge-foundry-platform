import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import { buildPipelinePreviewProfileModel } from "./pipelinePreviewProfileModel";

const columns: PipelinePreviewColumn[] = [
  { key: "value", label: "Value", type: "String" }
];

describe("pipelinePreviewProfileModel", () => {
  it("builds reusable column profile quality counts and distributions", () => {
    const profile = buildPipelinePreviewProfileModel({
      columns,
      columnKey: "value",
      rows: [
        ["alpha"],
        ["null"],
        [""],
        ["   "],
        [" 42 "],
        ["123"],
        ["abc"]
      ]
    });

    expect(profile.column?.key).toBe("value");
    expect(profile.quality).toMatchObject({
      nonBlankCount: 5,
      blankCount: 2,
      emptyCount: 1,
      whitespaceCount: 1,
      needsTrimCount: 2,
      numericCount: 3,
      nonAlphaCount: 3,
      lowercaseCount: 2
    });
    expect(profile.values.some((item) => item.value === "alpha" && item.count === 1)).toBe(true);
    expect(profile.lengths).toContainEqual({ value: "3", count: 3 });
    expect(profile.maxCount).toBeGreaterThanOrEqual(1);
    expect(profile.numeric).toBeNull();
    expect(profile.quality).toMatchObject({ uppercaseCount: 0, mixedCaseCount: 0 });
  });

  it("computes official-style numeric statistics across the preview input", () => {
    const profile = buildPipelinePreviewProfileModel({
      columns: [{ key: "speed", label: "Speed", type: "Double" }],
      columnKey: "speed",
      rows: [["10"], ["20"], ["20"], ["30"], [""]]
    });

    expect(profile.numeric).toEqual({
      count: 4,
      distinctCount: 3,
      maximum: 30,
      mean: 20,
      minimum: 10,
      standardDeviation: Math.sqrt(50)
    });
  });
});
