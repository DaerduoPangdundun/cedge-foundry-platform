import { describe, expect, it } from "vitest";
import { credentialBoundaryStatements } from "./ContentSecurityPolicyPanel";

describe("credentialBoundaryStatements", () => {
  it("removes empty sentinels and groups continuation clauses", () => {
    expect(credentialBoundaryStatements(
      "none; Redis credentials stay in runtime environment variables; registry responses only expose masked endpoint metadata.; PostgreSQL credentials use platform secrets."
    )).toEqual([
      "Redis credentials stay in runtime environment variables; registry responses only expose masked endpoint metadata.",
      "PostgreSQL credentials use platform secrets."
    ]);
  });

  it("returns an empty list when no boundary evidence exists", () => {
    expect(credentialBoundaryStatements(undefined)).toEqual([]);
    expect(credentialBoundaryStatements("none; ")).toEqual([]);
  });
});
