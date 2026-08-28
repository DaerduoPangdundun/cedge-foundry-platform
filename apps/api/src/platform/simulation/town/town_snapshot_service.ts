import type {
  SimulationProjectScope,
  SimulationRunResponse,
  SimulationTownSnapshotReadiness,
  SimulationTownResidentsResponse,
  SimulationTownSnapshotResponse
} from "#shared/simulation";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";
import {
  loadTownResidents,
  type TownResidentsLoadOptions
} from "./town_residents_service.js";
import {
  loadTownStatus,
  type TownStatusLoadOptions
} from "./town_status_service.js";

export interface TownSnapshotLoadOptions {
  residents?: TownResidentsLoadOptions;
  status?: TownStatusLoadOptions;
}

export async function loadTownSnapshot(
  simulation: PlatformSimulationService,
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  options: TownSnapshotLoadOptions = {}
): Promise<SimulationTownSnapshotResponse> {
  const [townStatus, townResidents] = await Promise.all([
    loadTownStatus(simulation, run, scope, options.status),
    loadTownResidents(simulation, run, scope, options.residents)
  ]);
  return {
    ok: true,
    kind: "simulation_town_snapshot",
    generatedAt: new Date().toISOString(),
    readiness: townSnapshotReadiness(townResidents, townStatus),
    run,
    summary: townSnapshotSummary(townResidents, townStatus),
    townResidents,
    townStatus
  };
}

function townSnapshotReadiness(
  townResidents: SimulationTownResidentsResponse,
  townStatus: SimulationTownSnapshotResponse["townStatus"]
): SimulationTownSnapshotReadiness {
  const summary = townSnapshotSummary(townResidents, townStatus);
  const issues: SimulationTownSnapshotReadiness["issues"] = [];
  if (summary.stateCount <= 0) {
    issues.push({
      code: "town_snapshot.no_state",
      severity: "error",
      message: "Town snapshot has no committed simulation state."
    });
  }
  if (summary.residentCount <= 0) {
    issues.push({
      code: "town_snapshot.no_residents",
      severity: "error",
      message: "Town snapshot has no resident tracking records."
    });
  }
  if (summary.riskCount > 0) {
    issues.push({
      code: "town_snapshot.residents_at_risk",
      severity: "warning",
      message: `${summary.riskCount} resident(s) are in risk state.`
    });
  }
  if (summary.ontologyCoverage < 1) {
    issues.push({
      code: "town_snapshot.partial_ontology_coverage",
      severity: "warning",
      message: "Some residents are not linked back to ontology object types."
    });
  }
  if (summary.householdCoverage < 1) {
    issues.push({
      code: "town_snapshot.partial_household_coverage",
      severity: "warning",
      message: "Some residents are missing household links."
    });
  }
  if (summary.traitCoverage < 1) {
    issues.push({
      code: "town_snapshot.partial_trait_coverage",
      severity: "warning",
      message: "Some residents are missing behavior traits."
    });
  }
  if (summary.workerQueue.mode === "not_configured") {
    issues.push({
      code: "town_snapshot.worker_queue_not_configured",
      severity: "warning",
      message: "Background worker queue is not configured for this runtime."
    });
  }
  const hasErrors = issues.some((issue) => issue.severity === "error");
  const hasWarnings = issues.some((issue) => issue.severity === "warning");
  return {
    status: hasErrors ? "blocked" : hasWarnings ? "watch" : "ready",
    issues,
    nextActions: townSnapshotNextActions(summary, issues)
  };
}

function townSnapshotSummary(
  townResidents: SimulationTownResidentsResponse,
  townStatus: SimulationTownSnapshotResponse["townStatus"]
): SimulationTownSnapshotResponse["summary"] {
  const residentCount = townResidents.summary.residentCount;
  return {
    averageServiceNeed: townResidents.summary.averageServiceNeed,
    averageStress: townResidents.summary.averageStress,
    currentTick: townStatus.summary.currentTick,
    eventCount: townStatus.summary.eventCount,
    householdCoverage: coverage(townResidents.summary.householdLinkedCount, residentCount),
    metricCount: townStatus.summary.metricCount,
    ontologyCoverage: coverage(townResidents.summary.linkedOntologyCount, residentCount),
    residentCount,
    riskCount: townResidents.summary.riskCount,
    runId: townStatus.summary.runId,
    stateCount: townStatus.summary.stateCount,
    traitCoverage: coverage(townResidents.summary.traitReadyCount, residentCount),
    watchCount: townResidents.summary.watchCount,
    workerQueue: townStatus.summary.workerQueue
  };
}

function townSnapshotNextActions(
  summary: SimulationTownSnapshotResponse["summary"],
  issues: SimulationTownSnapshotReadiness["issues"]
): string[] {
  if (issues.some((issue) => issue.code === "town_snapshot.no_state")) {
    return ["Bootstrap or advance the town run before opening the simulation view."];
  }
  if (issues.some((issue) => issue.code === "town_snapshot.no_residents")) {
    return ["Map residents from the ontology draft or use the default town resident seed."];
  }
  const actions: string[] = [];
  if (summary.riskCount > 0) {
    actions.push("Review resident risk records before committing another policy tick.");
  }
  if (summary.ontologyCoverage < 1 || summary.householdCoverage < 1 || summary.traitCoverage < 1) {
    actions.push("Improve ontology, household, and behavior trait coverage for resident tracking.");
  }
  if (summary.workerQueue.mode === "not_configured") {
    actions.push("Use manual advance or configure simulation worker routes for background ticks.");
  }
  if (summary.workerQueue.mode === "active") {
    actions.push("Wait for the active background tick job or inspect worker evidence.");
  }
  return actions.length ? actions : ["Town snapshot is ready for the next simulation tick."];
}

function coverage(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((Math.max(0, count) / total) * 1000) / 1000;
}
