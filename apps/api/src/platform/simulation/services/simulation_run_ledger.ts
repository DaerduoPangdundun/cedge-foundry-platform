import type { SimulationRunLedgerSummary } from "#shared/simulation";
import type { SimulationLedgerCounts } from "../stores/simulation_store.js";

export function initialSimulationRunLedgerSummary(createdAt: string): SimulationRunLedgerSummary {
  return {
    authority: "backend_ledger",
    committedTicks: 0,
    updatedAt: createdAt
  };
}

export function nextSimulationRunLedgerSummary(
  counts: Pick<SimulationLedgerCounts, "ticks">,
  tickIndex: number,
  updatedAt: string
): SimulationRunLedgerSummary {
  return {
    authority: "backend_ledger",
    committedTicks: counts.ticks + 1,
    lastCommittedTick: tickIndex,
    updatedAt
  };
}
