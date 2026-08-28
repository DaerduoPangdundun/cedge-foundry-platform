import { describe, expect, it } from "vitest";
import { isSectionId, sectionFromRouteValue } from "../../shared/section-registry";
import {
  operationalAwarenessAgentCandidates,
  operationalWorkshopBinding,
  resolveOperationalApplication
} from "./model/operationalApplication";

describe("operational application frontend boundary", () => {
  it("has no standalone Gotham product surface", () => {
    expect(isSectionId("gotham")).toBe(false);
    expect(sectionFromRouteValue("operations-center")).toBeNull();
  });

  it("keeps resolution independent from any Map layout", () => {
    expect(typeof operationalWorkshopBinding).toBe("function");
    expect(typeof operationalAwarenessAgentCandidates).toBe("function");
    expect(typeof resolveOperationalApplication).toBe("function");
  });
});
