import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultLogicText, firstTextValue, stringValue } from "./platform_logic_text_model.js";

describe("platform logic text model", () => {
  it("normalizes localized text with fallback", () => {
    assert.equal(defaultLogicText("  Title  ", "fallback"), "Title");
    assert.equal(defaultLogicText({ default: "  ", translations: { "zh-CN": " 标题 " } }, "fallback"), " 标题 ");
    assert.equal(defaultLogicText(undefined, "fallback"), "fallback");
  });

  it("selects preferred free text keys before generic values", () => {
    assert.equal(firstTextValue(
      { query: "  execution query  ", other: "secondary" },
      { reportText: "input report" }
    ), "input report");
    assert.equal(firstTextValue({ value: 1 }, { target: " input target " }), "input target");
    assert.equal(firstTextValue({ value: 1 }, { count: 2 }), "");
  });

  it("trims string values and ignores non-strings", () => {
    assert.equal(stringValue("  DOC-1  "), "DOC-1");
    assert.equal(stringValue(12), "");
  });
});
