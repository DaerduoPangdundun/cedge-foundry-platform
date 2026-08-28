import type { TownDecisionSignal } from "./townSimulationTypes";
import { summarizeTownResidentDossier, townResidentDossierSignal, type TownResidentDossierSummary } from "./townResidentDossier";
import type { TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";
import type { TownResidentLedgerEntry } from "./townResidentLedger";
import type { TownResidentStateView } from "./townResidentStateView";

export interface TownResidentSelectionInput {
  readonly behaviorIntents: readonly TownResidentBehaviorIntent[];
  readonly ledger: readonly TownResidentLedgerEntry[];
  readonly preferredResidentId?: string;
  readonly selectedResidentId: string | null;
  readonly stateViews: readonly TownResidentStateView[];
}

export interface TownResidentSelectionContext {
  readonly selectedBehaviorIntent?: TownResidentBehaviorIntent;
  readonly selectedDossier?: TownResidentDossierSummary;
  readonly selectedDossierSignal?: TownDecisionSignal;
  readonly selectedLedgerEntry?: TownResidentLedgerEntry;
  readonly selectedStateView?: TownResidentStateView;
}

export function buildTownResidentSelectionContext(input: TownResidentSelectionInput): TownResidentSelectionContext {
  const selectionResidentId = input.selectedResidentId ?? input.preferredResidentId;
  const selectedLedgerEntry = (
    selectionResidentId
      ? input.ledger.find((entry) => entry.resident.id === selectionResidentId)
      : undefined
  ) ?? input.ledger[0];

  if (!selectedLedgerEntry) return {};

  const selectedDossier = summarizeTownResidentDossier(selectedLedgerEntry);

  return {
    selectedBehaviorIntent: input.behaviorIntents.find((intent) => intent.residentId === selectedLedgerEntry.resident.id),
    selectedDossier,
    selectedDossierSignal: townResidentDossierSignal(selectedDossier),
    selectedLedgerEntry,
    selectedStateView: input.stateViews.find((view) => view.id === selectedLedgerEntry.resident.id)
  };
}
