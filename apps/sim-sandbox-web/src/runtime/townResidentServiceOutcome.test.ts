import { describe, expect, it } from "vitest";

import { townResidentServiceOutcomeSignal } from "./townResidentServiceOutcome";

describe("townResidentServiceOutcomeSignal", () => {
  it("marks queued service outcome as a warning signal", () => {
    expect(townResidentServiceOutcomeSignal({
      capacity: 2,
      demandCount: 5,
      evidenceEventCount: 5,
      evidenceState: "covered",
      missingEvidenceCount: 0,
      servedCount: 2,
      state: "queued",
      utilization: 2.5,
      waitingCount: 3
    })).toEqual({
      label: "Service outcome",
      tone: "warn",
      value: "service queued: 2/5 served / wait 3 / cap 2 / load 250% / evidence 5/5"
    });
  });

  it("marks served service outcome as a good signal", () => {
    expect(townResidentServiceOutcomeSignal({
      capacity: 5,
      demandCount: 4,
      evidenceEventCount: 4,
      evidenceState: "covered",
      missingEvidenceCount: 0,
      servedCount: 4,
      state: "served",
      utilization: 0.8,
      waitingCount: 0
    })).toMatchObject({
      tone: "good",
      value: "service served: 4/4 served / wait 0 / cap 5 / load 80% / evidence 4/4"
    });
  });

  it("warns when resident service outcome evidence is incomplete", () => {
    expect(townResidentServiceOutcomeSignal({
      capacity: 5,
      demandCount: 4,
      evidenceEventCount: 2,
      evidenceState: "missing",
      missingEvidenceCount: 2,
      servedCount: 4,
      state: "served",
      utilization: 0.8,
      waitingCount: 0
    })).toMatchObject({
      tone: "warn",
      value: "service served: 4/4 served / wait 0 / cap 5 / load 80% / evidence 2/4"
    });
  });
});
