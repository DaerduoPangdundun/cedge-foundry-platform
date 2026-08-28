import type {
  SimulationRunCreateRequest,
  SimulationRunResponse,
  SimulationScenarioCreateRequest,
  SimulationScenarioResponse,
  SimulationTickAdvanceRequest,
  SimulationTickResponse
} from "#shared/simulation";
import {
  isSimulationCommittedTickResponse,
  simulationRunTicksPath as sharedSimulationRunTicksPath,
  simulationScenarioRunsPath as sharedSimulationScenarioRunsPath,
  simulationScenariosPath as sharedSimulationScenariosPath
} from "#shared/simulation";
import { apiPost } from "../../../shared/api";
import type { ScopedSimulationUrl } from "./simulationClientUrl";

export class SimulationLedgerClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationLedgerClientError";
  }
}

export function createSimulationScenario(
  scopedSimulationUrl: ScopedSimulationUrl,
  request: SimulationScenarioCreateRequest
): Promise<SimulationScenarioResponse> {
  return apiPost<SimulationScenarioResponse>(
    scopedSimulationUrl(simulationScenarioCreatePath()),
    request
  );
}

export function createSimulationRun(
  scopedSimulationUrl: ScopedSimulationUrl,
  scenarioId: string,
  request: SimulationRunCreateRequest = {}
): Promise<SimulationRunResponse> {
  return apiPost<SimulationRunResponse>(
    scopedSimulationUrl(simulationRunCreatePath(scenarioId)),
    request
  );
}

export async function advanceSimulationTick(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  request: SimulationTickAdvanceRequest
): Promise<SimulationTickResponse> {
  const path = scopedSimulationUrl(simulationTickAdvancePath(runId));
  return committedTickResponse(await apiPost<SimulationTickResponse>(
    path,
    request
  ), path);
}

export function simulationScenarioCreatePath(): string {
  return sharedSimulationScenariosPath();
}

export function simulationRunCreatePath(scenarioId: string): string {
  return sharedSimulationScenarioRunsPath(scenarioId);
}

export function simulationTickAdvancePath(runId: string): string {
  return sharedSimulationRunTicksPath(runId);
}

function committedTickResponse(response: SimulationTickResponse, path: string): SimulationTickResponse {
  if (!isSimulationCommittedTickResponse(response)) {
    throw new SimulationLedgerClientError(`simulation ledger client received non-committed tick response: ${path}`);
  }
  return response;
}
