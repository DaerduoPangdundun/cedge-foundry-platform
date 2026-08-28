import { describe, expect, it } from "vitest";

import type { TownResidentCareEffectivenessSummary } from "./townResidentCareEffectiveness";
import { townResidentReliefPolicy } from "./townResidentReliefPolicy";

describe("townResidentReliefPolicy", () => {
  it("intensifies relief when targeted care is worsening", () => {
    const policy = townResidentReliefPolicy(summary("worsening"));

    expect(policy).toMatchObject({
      label: "Relief intensified",
      reliefMultiplier: 1.45,
      state: "intensified"
    });
    expect(policy.detail).toContain("worsening");
    expect(policy.detail).toContain("increase relief");
  });

  it("boosts relief when targeted care is mixed", () => {
    const policy = townResidentReliefPolicy(summary("mixed"));

    expect(policy).toMatchObject({
      label: "Relief boosted",
      reliefMultiplier: 1.3,
      state: "boosted"
    });
  });

  it("keeps baseline relief for empty or effective feedback", () => {
    expect(townResidentReliefPolicy(summary("empty"))).toMatchObject({
      label: "Relief baseline",
      reliefMultiplier: 1.2,
      state: "baseline"
    });
    expect(townResidentReliefPolicy(summary("effective"))).toMatchObject({
      label: "Relief baseline",
      reliefMultiplier: 1.2,
      state: "baseline"
    });
  });
});

function summary(
  state: TownResidentCareEffectivenessSummary["state"],
  label = "1/2 care targets improved"
): TownResidentCareEffectivenessSummary {
  return {
    affectedTargets: state === "empty" ? 0 : 2,
    improvedTargets: state === "empty" ? 0 : 1,
    label: state === "empty" ? "No care outcomes" : label,
    runsWithOutcome: state === "empty" ? 0 : 1,
    serviceNeedDelta: state === "worsening" ? 0.06 : -0.04,
    state,
    stressDelta: state === "worsening" ? 0.08 : -0.05,
    worsenedTargets: state === "worsening" ? 1 : 0
  };
}
