import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownResidentBehaviorIntents } from "./townResidentBehaviorIntent";
import { buildTownResidentLedger } from "./townResidentLedger";
import { buildTownResidentSelectionContext } from "./townResidentSelection";
import { buildTownResidentStateViews } from "./townResidentStateView";

describe("buildTownResidentSelectionContext", () => {
  it("selects the requested resident and joins their state view, behavior intent, and dossier", () => {
    const snapshot = createDraftTownSnapshot(0);
    const ledger = buildTownResidentLedger(snapshot, []);
    const stateViews = buildTownResidentStateViews(ledger, snapshot.residentHouseholds);
    const behaviorIntents = buildTownResidentBehaviorIntents(stateViews).intents;
    const selectedResident = snapshot.residentSamples[1]!;

    const context = buildTownResidentSelectionContext({
      behaviorIntents,
      ledger,
      selectedResidentId: selectedResident.id,
      stateViews
    });

    expect(context.selectedLedgerEntry?.resident.id).toBe(selectedResident.id);
    expect(context.selectedStateView?.id).toBe(selectedResident.id);
    expect(context.selectedBehaviorIntent?.residentId).toBe(selectedResident.id);
    expect(context.selectedDossier?.label).toBe(selectedResident.name);
    expect(context.selectedDossierSignal).toMatchObject({
      label: "Resident dossier"
    });
  });

  it("falls back to the first ledger entry when the requested resident is not available", () => {
    const snapshot = createDraftTownSnapshot(0);
    const ledger = buildTownResidentLedger(snapshot, []);
    const stateViews = buildTownResidentStateViews(ledger, snapshot.residentHouseholds);
    const context = buildTownResidentSelectionContext({
      behaviorIntents: buildTownResidentBehaviorIntents(stateViews).intents,
      ledger,
      selectedResidentId: "missing-resident",
      stateViews
    });

    expect(context.selectedLedgerEntry?.resident.id).toBe(ledger[0]?.resident.id);
    expect(context.selectedStateView?.id).toBe(ledger[0]?.resident.id);
  });

  it("uses the backend preferred resident when the user has not selected one", () => {
    const snapshot = createDraftTownSnapshot(0);
    const ledger = buildTownResidentLedger(snapshot, []);
    const stateViews = buildTownResidentStateViews(ledger, snapshot.residentHouseholds);
    const preferredResident = ledger[1]!.resident;
    const context = buildTownResidentSelectionContext({
      behaviorIntents: buildTownResidentBehaviorIntents(stateViews).intents,
      ledger,
      preferredResidentId: preferredResident.id,
      selectedResidentId: null,
      stateViews
    });

    expect(context.selectedLedgerEntry?.resident.id).toBe(preferredResident.id);
  });

  it("keeps the explicit user selection ahead of the backend preferred resident", () => {
    const snapshot = createDraftTownSnapshot(0);
    const ledger = buildTownResidentLedger(snapshot, []);
    const stateViews = buildTownResidentStateViews(ledger, snapshot.residentHouseholds);
    const context = buildTownResidentSelectionContext({
      behaviorIntents: buildTownResidentBehaviorIntents(stateViews).intents,
      ledger,
      preferredResidentId: ledger[1]!.resident.id,
      selectedResidentId: ledger[0]!.resident.id,
      stateViews
    });

    expect(context.selectedLedgerEntry?.resident.id).toBe(ledger[0]!.resident.id);
  });

  it("returns an empty context when there is no resident ledger", () => {
    expect(buildTownResidentSelectionContext({
      behaviorIntents: [],
      ledger: [],
      selectedResidentId: null,
      stateViews: []
    })).toEqual({});
  });
});
