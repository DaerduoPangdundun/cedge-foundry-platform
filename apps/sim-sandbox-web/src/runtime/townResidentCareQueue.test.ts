import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentCareQueue, townResidentCareQueueSignal } from "./townResidentCareQueue";
import { buildTownResidentLedger } from "./townResidentLedger";

describe("summarizeTownResidentCareQueue", () => {
  it("prioritizes critical residents from the ledger", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const critical = {
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((candidate) => (
        candidate.id === resident.id
          ? { ...candidate, serviceNeed: 0.86, stress: 0.78 }
          : { ...candidate, serviceNeed: 0.2, stress: 0.2 }
      ))
    };

    const summary = summarizeTownResidentCareQueue(buildTownResidentLedger(critical, []));

    expect(summary).toMatchObject({
      criticalCount: 1,
      queueState: "critical",
      watchCount: 0
    });
    expect(summary.topItems[0]).toMatchObject({
      id: resident.id,
      reason: "critical pressure",
      status: "critical"
    });
  });

  it("emits a trace signal for the current resident queue", () => {
    const snapshot = createDraftTownSnapshot(0);
    const summary = summarizeTownResidentCareQueue(buildTownResidentLedger(snapshot, []));

    const signal = townResidentCareQueueSignal(summary);

    expect(signal.label).toBe("Resident care");
    expect(signal.value).toContain(`${summary.criticalCount} critical`);
    expect(signal.value).toContain(`${summary.watchCount} watch`);
  });

  it("prefers backend queue counts while keeping local priority items", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const localWatch = {
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((candidate) => (
        candidate.id === resident.id
          ? { ...candidate, serviceNeed: 0.76, stress: 0.68 }
          : { ...candidate, serviceNeed: 0.2, stress: 0.2 }
      ))
    };
    const summary = summarizeTownResidentCareQueue(buildTownResidentLedger(localWatch, []), {
      criticalCount: 2,
      queueState: "critical",
      residentCount: 24,
      watchCount: 3
    });

    expect(summary).toMatchObject({
      criticalCount: 2,
      queueState: "critical",
      watchCount: 3
    });
    expect(summary.topItems[0]?.id).toBe(resident.id);
  });
});
