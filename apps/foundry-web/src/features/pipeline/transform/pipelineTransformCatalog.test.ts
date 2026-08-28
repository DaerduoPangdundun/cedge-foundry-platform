import { describe, expect, it } from "vitest";
import {
  aggregateFunctionOptions,
  castTypeOptions,
  castTypes,
  categoryKeys,
  columnIconForType,
  defaultCastFormats,
  fileCategoryKeys,
  fileTransformDefinitions,
  isTemporalCast,
  structExpressionDefinitions,
  transformDefinitions
} from "./pipelineTransformCatalog";

describe("pipelineTransformCatalog", () => {
  it("keeps table and file transform registries separate", () => {
    expect(transformDefinitions.map((definition) => definition.id)).toContain("aggregate");
    expect(transformDefinitions.map((definition) => definition.id)).toContain("flattenStruct");
    expect(transformDefinitions.map((definition) => definition.id)).not.toContain("extractJsonRows");

    expect(fileTransformDefinitions.map((definition) => definition.id)).toContain("extractJsonRows");
    expect(fileTransformDefinitions.map((definition) => definition.id)).toContain("filterFiles");
    expect(fileTransformDefinitions.map((definition) => definition.id)).not.toContain("aggregate");
  });

  it("exports categories and cast options used by the editor", () => {
    expect(categoryKeys[0]).toBe("pipeline.transform.category.all");
    expect(fileCategoryKeys).toContain("pipeline.transform.category.file");
    expect(castTypes).toEqual(["Date", "Timestamp", "Double", "String", "Integer", "Long", "Boolean"]);
    expect(castTypeOptions.some((option) => option.label === "Decimal" && option.value === "Double")).toBe(true);
    expect(defaultCastFormats("Timestamp")).toContain("yyyy-MM-dd");
    expect(isTemporalCast("Date")).toBe(true);
    expect(isTemporalCast("Double")).toBe(false);
    expect(columnIconForType("Timestamp")).toBe("time");
    expect(columnIconForType("Double")).toBe("numerical");
    expect(columnIconForType("String")).toBe("citation");
  });

  it("keeps selectable aggregate and struct functions explicit", () => {
    expect(aggregateFunctionOptions.filter((option) => option.selectable).map((option) => option.selectable)).toEqual([
      "count",
      "average",
      "count",
      "sum"
    ]);
    expect(structExpressionDefinitions.find((definition) => definition.id === "parseJsonString")?.selectable).toBe("parseJsonString");
  });
});
