import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { workflowLineageLoadErrorMessage } from "./workflowLineageErrors";

describe("workflowLineageLoadErrorMessage", () => {
  it("localizes rate-limit failures instead of exposing the API message", () => {
    const i18n = createI18n("zh-CN");
    const result = workflowLineageLoadErrorMessage(
      new ApiError("too many requests, please try again later", 429, undefined),
      i18n
    );

    expect(result).toContain("请求过于频繁");
    expect(result).not.toContain("too many requests");
  });

  it("preserves actionable non-rate-limit errors", () => {
    const i18n = createI18n("en-US");
    expect(workflowLineageLoadErrorMessage(new Error("backend unavailable"), i18n))
      .toBe("backend unavailable");
  });
});
