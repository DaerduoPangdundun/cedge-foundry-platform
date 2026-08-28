import type { TownBranchHistoryEntry, TownResidentImpactTrace, TownResidentLifecycleEvent, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentLedgerEntry {
  readonly cumulativeServiceNeedDelta: number;
  readonly cumulativeStressDelta: number;
  readonly impactCount: number;
  readonly lastImpactTick?: number;
  readonly lastLifecycleTick?: number;
  readonly pressureScore: number;
  readonly recentImpacts: readonly TownResidentLedgerImpact[];
  readonly recentLifecycleEvents: readonly TownResidentLedgerLifecycleEvent[];
  readonly resident: TownResidentSample;
  readonly status: "stable" | "watch" | "critical";
}

export interface TownResidentLedgerImpact {
  readonly actionTitle: string;
  readonly serviceNeedDelta: number;
  readonly stressDelta: number;
  readonly tickTo: number;
  readonly verdict: TownBranchHistoryEntry["verdict"];
}

export interface TownResidentLedgerLifecycleEvent {
  readonly actionTitle: string;
  readonly detail: string;
  readonly severity: TownResidentLifecycleEvent["severity"];
  readonly tick: number;
  readonly type: TownResidentLifecycleEvent["type"];
}

export function buildTownResidentLedger(
  snapshot: Pick<TownSimulationSnapshot, "residentSamples">,
  history: readonly TownBranchHistoryEntry[]
): readonly TownResidentLedgerEntry[] {
  const impactsByResident = residentImpactLedger(history);
  const lifecycleByResident = residentLifecycleLedger(history);
  return snapshot.residentSamples
    .map((resident) => {
      const impact = impactsByResident.get(resident.id);
      const lifecycle = lifecycleByResident.get(resident.id);
      return {
        cumulativeServiceNeedDelta: round(impact?.serviceNeedDelta ?? 0),
        cumulativeStressDelta: round(impact?.stressDelta ?? 0),
        impactCount: impact?.count ?? 0,
        lastImpactTick: impact?.lastTick,
        lastLifecycleTick: lifecycle?.lastTick,
        pressureScore: residentPressureScore(resident, impact),
        recentImpacts: impact?.recentImpacts ?? [],
        recentLifecycleEvents: lifecycle?.recentEvents ?? [],
        resident,
        status: residentStatus(resident)
      };
    })
    .sort(compareResidentLedgerEntries);
}

function residentImpactLedger(history: readonly TownBranchHistoryEntry[]): ReadonlyMap<string, {
  readonly count: number;
  readonly lastTick?: number;
  readonly recentImpacts: readonly TownResidentLedgerImpact[];
  readonly serviceNeedDelta: number;
  readonly stressDelta: number;
}> {
  const ledger = new Map<string, {
    count: number;
    lastTick?: number;
    recentImpacts: TownResidentLedgerImpact[];
    serviceNeedDelta: number;
    stressDelta: number;
  }>();
  for (const entry of history) {
    for (const trace of entry.residentImpactTraces ?? []) {
      const current = ledger.get(trace.id) ?? { count: 0, recentImpacts: [], serviceNeedDelta: 0, stressDelta: 0 };
      ledger.set(trace.id, {
        count: current.count + 1,
        lastTick: latestTick(current.lastTick, entry.tickTo),
        recentImpacts: [{
          actionTitle: entry.actionTitle,
          serviceNeedDelta: trace.serviceNeedDelta,
          stressDelta: trace.stressDelta,
          tickTo: entry.tickTo,
          verdict: entry.verdict
        }, ...current.recentImpacts].sort((left, right) => right.tickTo - left.tickTo).slice(0, 3),
        serviceNeedDelta: current.serviceNeedDelta + trace.serviceNeedDelta,
        stressDelta: current.stressDelta + trace.stressDelta
      });
    }
  }
  return ledger;
}

function residentLifecycleLedger(history: readonly TownBranchHistoryEntry[]): ReadonlyMap<string, {
  readonly lastTick?: number;
  readonly recentEvents: readonly TownResidentLedgerLifecycleEvent[];
}> {
  const ledger = new Map<string, {
    lastTick?: number;
    recentEvents: TownResidentLedgerLifecycleEvent[];
  }>();
  for (const entry of history) {
    for (const event of entry.residentLifecycleEvents ?? []) {
      const current = ledger.get(event.residentId) ?? { recentEvents: [] };
      ledger.set(event.residentId, {
        lastTick: latestTick(current.lastTick, event.tick),
        recentEvents: [{
          actionTitle: entry.actionTitle,
          detail: event.detail,
          severity: event.severity,
          tick: event.tick,
          type: event.type
        }, ...current.recentEvents].sort((left, right) => right.tick - left.tick || severityRank(right.severity) - severityRank(left.severity)).slice(0, 4)
      });
    }
  }
  return ledger;
}

function residentPressureScore(
  resident: TownResidentSample,
  impact: { readonly count: number; readonly serviceNeedDelta: number; readonly stressDelta: number } | undefined
): number {
  const currentPressure = resident.stress * 0.58 + resident.serviceNeed * 0.42;
  const historyPressure = Math.max(0, impact?.stressDelta ?? 0) * 0.32 + Math.max(0, impact?.serviceNeedDelta ?? 0) * 0.24;
  const attentionBonus = Math.min(0.12, (impact?.count ?? 0) * 0.03);
  return round(currentPressure + historyPressure + attentionBonus);
}

function residentStatus(resident: TownResidentSample): TownResidentLedgerEntry["status"] {
  if (resident.stress > 0.76 || resident.serviceNeed > 0.82) return "critical";
  if (resident.stress > 0.66 || resident.serviceNeed > 0.72) return "watch";
  return "stable";
}

function compareResidentLedgerEntries(left: TownResidentLedgerEntry, right: TownResidentLedgerEntry): number {
  return right.pressureScore - left.pressureScore || right.impactCount - left.impactCount || left.resident.name.localeCompare(right.resident.name);
}

function latestTick(left: number | undefined, right: number): number {
  return left === undefined ? right : Math.max(left, right);
}

function severityRank(severity: TownResidentLifecycleEvent["severity"]): number {
  if (severity === "risk") return 3;
  if (severity === "watch") return 2;
  return 1;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
