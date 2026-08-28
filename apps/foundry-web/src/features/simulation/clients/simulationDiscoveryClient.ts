import type {
  SimulationListQuery,
  SimulationRunResponse,
  SimulationRunsResponse,
  SimulationScenarioResponse,
  SimulationScenariosResponse
} from "#shared/simulation";
import {
  isSimulationRunResponse,
  isSimulationRunsResponse,
  isSimulationScenarioResponse,
  isSimulationScenariosResponse,
  simulationRunPath as sharedSimulationRunPath,
  simulationScenarioPath as sharedSimulationScenarioPath,
  simulationScenarioRunsPath as sharedSimulationScenarioRunsPath,
  simulationScenariosPath as sharedSimulationScenariosPath
} from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export type { SimulationListQuery };

export class SimulationDiscoveryClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationDiscoveryClientError";
  }
}

export async function loadSimulationScenarios(
  scopedSimulationUrl: ScopedSimulationUrl,
  query: SimulationListQuery = {},
  signal?: AbortSignal
): Promise<SimulationScenariosResponse> {
  const path = scopedSimulationUrl(simulationScenariosPath(query));
  return scenariosResponse(await apiGet<SimulationScenariosResponse>(path, { signal }), path);
}

export async function loadSimulationScenario(
  scopedSimulationUrl: ScopedSimulationUrl,
  scenarioId: string,
  signal?: AbortSignal
): Promise<SimulationScenarioResponse> {
  const path = scopedSimulationUrl(simulationScenarioPath(scenarioId));
  return scenarioResponse(await apiGet<SimulationScenarioResponse>(path, { signal }), path);
}

export async function loadSimulationRuns(
  scopedSimulationUrl: ScopedSimulationUrl,
  scenarioId: string,
  query: SimulationListQuery = {}
): Promise<SimulationRunsResponse> {
  const path = scopedSimulationUrl(simulationRunsPath(scenarioId, query));
  return runsResponse(await apiGet<SimulationRunsResponse>(path), path);
}

export async function loadSimulationRun(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string
): Promise<SimulationRunResponse> {
  const path = scopedSimulationUrl(simulationRunPath(runId));
  return runResponse(await apiGet<SimulationRunResponse>(path), path);
}

export function simulationScenariosPath(query: SimulationListQuery = {}): string {
  return sharedSimulationScenariosPath(query);
}

export function simulationScenarioPath(scenarioId: string): string {
  return sharedSimulationScenarioPath(scenarioId);
}

export function simulationRunsPath(scenarioId: string, query: SimulationListQuery = {}): string {
  return sharedSimulationScenarioRunsPath(scenarioId, query);
}

export function simulationRunPath(runId: string): string {
  return sharedSimulationRunPath(runId);
}

function scenariosResponse(response: SimulationScenariosResponse, path: string): SimulationScenariosResponse {
  if (!isSimulationScenariosResponse(response)) {
    throw new SimulationDiscoveryClientError(`simulation discovery client received non-scenarios response: ${path}`);
  }
  return response;
}

function scenarioResponse(response: SimulationScenarioResponse, path: string): SimulationScenarioResponse {
  if (!isSimulationScenarioResponse(response)) {
    throw new SimulationDiscoveryClientError(`simulation discovery client received non-scenario response: ${path}`);
  }
  return response;
}

function runsResponse(response: SimulationRunsResponse, path: string): SimulationRunsResponse {
  if (!isSimulationRunsResponse(response)) {
    throw new SimulationDiscoveryClientError(`simulation discovery client received non-runs response: ${path}`);
  }
  return response;
}

function runResponse(response: SimulationRunResponse, path: string): SimulationRunResponse {
  if (!isSimulationRunResponse(response)) {
    throw new SimulationDiscoveryClientError(`simulation discovery client received non-run response: ${path}`);
  }
  return response;
}
