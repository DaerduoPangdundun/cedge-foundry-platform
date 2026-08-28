import { describe, expect, it } from "vitest";
import {
  CONTOUR_TRANSFORM_TOOLS,
  type ContourEditColumnsToolId,
  contourEditColumnsToolUsesMultiColumnEditor
} from "./ContourAnalysisCatalogModel";

describe("ContourAnalysisCatalogModel", () => {
  it("routes column editor catalog tools to the multi-column editor board", () => {
    const multiColumnTools: ContourEditColumnsToolId[] = [
      "columnEditor",
      "multiColumnEditor"
    ];

    for (const toolId of multiColumnTools) {
      expect(contourEditColumnsToolUsesMultiColumnEditor(toolId)).toBe(true);
    }
  });

  it("keeps single-purpose edit column tools on their own flows", () => {
    const singlePurposeTools: ContourEditColumnsToolId[] = [
      "combine",
      "convertTypes",
      "duplicate",
      "expression",
      "obfuscate",
      "remove",
      "rename",
      "reorderColumns",
      "split"
    ];

    for (const toolId of singlePurposeTools) {
      expect(contourEditColumnsToolUsesMultiColumnEditor(toolId)).toBe(false);
    }
  });

  it("keeps transform tools aligned with Contour transform data actions", () => {
    expect(CONTOUR_TRANSFORM_TOOLS.map((tool) => tool.id)).toEqual([
      "findReplace",
      "parseDate",
      "macro",
      "sort",
      "groupBy",
      "unpivot",
      "obfuscate"
    ]);
  });
});
