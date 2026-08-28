import { describe, expect, it } from "vitest";
import { situationAvailableRoles, situationRoleCounts } from "./GothamSituation";

describe("Gotham situation role filter", () => {
  it("aggregates objects across sources without inventing absent operational roles", () => {
    const counts = situationRoleCounts([
      { operationalRole: "risk", total: 3 },
      { operationalRole: "risk", total: 2 },
      { operationalRole: "event", total: 7 }
    ]);

    expect(counts.risk).toBe(5);
    expect(counts.event).toBe(7);
    expect(counts.evidence).toBe(0);
    expect(counts.decision).toBe(0);
  });

  it("keeps a declared zero-record role visible so empty and unavailable sources remain diagnosable", () => {
    expect(situationAvailableRoles([
      { operationalRole: "evidence" },
      { operationalRole: "risk" }
    ])).toEqual(["risk", "evidence"]);
    expect(situationAvailableRoles([])).toEqual([]);
  });
});
