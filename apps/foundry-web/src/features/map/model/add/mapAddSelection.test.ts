import { describe, expect, it } from "vitest";
import { updateMapAddSelection } from "./mapAddSelection";

const ids = ["one", "two", "three", "four"];

describe("map add selection", () => {
  it("replaces, toggles, and range-selects in visible result order", () => {
    expect(updateMapAddSelection(
      new Set(["one"]),
      ids,
      "two",
      "one",
      { additive: false, range: false }
    ).selectedIds).toEqual(new Set(["two"]));
    expect(updateMapAddSelection(
      new Set(["one"]),
      ids,
      "two",
      "one",
      { additive: true, range: false }
    ).selectedIds).toEqual(new Set(["one", "two"]));
    expect(updateMapAddSelection(
      new Set(["one"]),
      ids,
      "three",
      "one",
      { additive: false, range: true }
    ).selectedIds).toEqual(new Set(["one", "two", "three"]));
  });

  it("adds a Shift range to the existing set when Ctrl or Cmd is also held", () => {
    expect(updateMapAddSelection(
      new Set(["four"]),
      ids,
      "three",
      "one",
      { additive: true, range: true }
    ).selectedIds).toEqual(new Set(["four", "one", "two", "three"]));
  });
});
