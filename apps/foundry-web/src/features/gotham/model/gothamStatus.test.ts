import { describe, expect, it } from "vitest";
import { gothamOperationalStatusIntent, gothamRiskIntent } from "./gothamStatus";

describe("Gotham status presentation policy", () => {
  it.each([
    ["completed", "success"],
    ["approved", "success"],
    ["failed", "danger"],
    ["rejected", "danger"],
    ["in-review", "warning"],
    ["queued", "warning"],
    ["vendor_specific_state", "none"]
  ] as const)("maps %s to a conservative %s intent", (status, expectedIntent) => {
    expect(gothamOperationalStatusIntent(status)).toBe(expectedIntent);
  });

  it.each([
    ["critical", "danger"],
    ["high", "danger"],
    ["medium", "warning"],
    ["low", "none"],
    ["vendor-specific", "none"]
  ] as const)("maps %s risk to %s", (risk, expectedIntent) => {
    expect(gothamRiskIntent(risk)).toBe(expectedIntent);
  });
});
