import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import { isSimulationCapabilitiesResponse } from "#shared/simulation";
import { apiGet } from "../../../shared/api";

export class SimulationCapabilitiesClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationCapabilitiesClientError";
  }
}

export async function loadSimulationCapabilities(): Promise<SimulationCapabilitiesResponse> {
  const path = simulationCapabilitiesPath();
  return capabilitiesResponse(await apiGet<SimulationCapabilitiesResponse>(path), path);
}

export function simulationCapabilitiesPath(): string {
  return "/api/simulations/capabilities";
}

function capabilitiesResponse(response: SimulationCapabilitiesResponse, path: string): SimulationCapabilitiesResponse {
  if (!isSimulationCapabilitiesResponse(response)) {
    throw new SimulationCapabilitiesClientError(`simulation capabilities client received invalid response: ${path}`);
  }
  return response;
}
