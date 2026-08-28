import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { historyItemLabel } from "./sqlStudioHistoryDisplay";

describe("historyItemLabel", () => {
  it("localizes the complete branch and tag lifecycle", () => {
    const i18n = createI18n("en-US");
    expect([
      "Branch created",
      "Branch replaced",
      "Branch unchanged",
      "Branch dropped",
      "Tag created",
      "Tag replaced",
      "Tag unchanged",
      "Tag dropped"
    ].map((label) => historyItemLabel(label, i18n))).toEqual([
      "Branch created",
      "Branch replaced",
      "Branch unchanged",
      "Branch dropped",
      "Tag created",
      "Tag replaced",
      "Tag unchanged",
      "Tag dropped"
    ]);
  });
});
