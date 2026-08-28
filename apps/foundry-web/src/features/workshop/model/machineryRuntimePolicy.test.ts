import { describe, expect, it } from "vitest";
import {
  effectiveMachineryConformanceFiltering,
  machineryDataClassFromMetadata,
} from "./machineryRuntimePolicy";

describe("Machinery runtime conformance policy", () => {
  it("keeps the requested filter on while availability is unknown", () => {
    expect(effectiveMachineryConformanceFiltering(true, null)).toBe(true);
    expect(effectiveMachineryConformanceFiltering(false, undefined)).toBe(false);
  });

  it("fails closed when the server disables conformance filtering", () => {
    expect(effectiveMachineryConformanceFiltering(true, { enabled: false })).toBe(false);
    expect(effectiveMachineryConformanceFiltering(false, { enabled: false })).toBe(false);
  });

  it("uses only a known resource data classification", () => {
    expect(machineryDataClassFromMetadata({ dataClass: "licensed" })).toBe("licensed");
    expect(machineryDataClassFromMetadata({ dataClass: "mixed" })).toBe("mixed");
    expect(machineryDataClassFromMetadata({ dataClass: "unverified" })).toBe("unknown");
    expect(machineryDataClassFromMetadata(null)).toBe("unknown");
  });
});
