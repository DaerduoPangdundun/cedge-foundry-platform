import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { cleanupLoadErrorMessage } from "./OntologyCleanupErrors";

describe("cleanupLoadErrorMessage", () => {
  const i18n = createI18n("zh-CN");

  it("replaces a raw rate-limit response with actionable localized copy", () => {
    expect(
      cleanupLoadErrorMessage(
        new ApiError("too many requests, please try again later", 429, undefined),
        i18n
      )
    ).toBe(i18n.t("cleanup.rateLimited"));
  });

  it("does not expose raw server failures in the cleanup workspace", () => {
    expect(
      cleanupLoadErrorMessage(
        new ApiError("upstream cleanup evaluator unavailable", 503, undefined),
        i18n
      )
    ).toBe(i18n.t("cleanup.loadUnavailable"));
  });

  it("preserves actionable non-server validation messages", () => {
    expect(
      cleanupLoadErrorMessage(
        new ApiError("projectId is required", 400, undefined),
        i18n
      )
    ).toBe("projectId is required");
  });
});
