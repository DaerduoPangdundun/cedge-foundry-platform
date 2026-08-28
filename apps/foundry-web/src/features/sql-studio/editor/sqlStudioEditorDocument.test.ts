import { describe, expect, it } from "vitest";
import {
  sqlStudioScratchpadEditorPath,
  sqlStudioWorksheetEditorPath
} from "./sqlStudioEditorDocument";

describe("SQL Studio editor document identity", () => {
  it("gives every scratchpad replacement command a distinct Monaco model", () => {
    const first = sqlStudioScratchpadEditorPath("session:1", 1, "route-parts");
    const second = sqlStudioScratchpadEditorPath("session:1", 2, "route-parts");

    expect(first).not.toBe(second);
    expect(first).toContain("scratchpad");
  });

  it("scopes worksheet models to the mounted SQL Studio session", () => {
    expect(sqlStudioWorksheetEditorPath("session:1", "worksheet/parts"))
      .toBe("sql-studio/session%3A1/worksheet/worksheet%2Fparts.sql");
    expect(sqlStudioWorksheetEditorPath("session:2", "worksheet/parts"))
      .not.toBe(sqlStudioWorksheetEditorPath("session:1", "worksheet/parts"));
  });

  it("rejects anonymous editor documents", () => {
    expect(() => sqlStudioScratchpadEditorPath("", 1, "route-parts"))
      .toThrow("session identity is required");
    expect(() => sqlStudioWorksheetEditorPath("session:1", ""))
      .toThrow("worksheet identity is required");
  });
});
