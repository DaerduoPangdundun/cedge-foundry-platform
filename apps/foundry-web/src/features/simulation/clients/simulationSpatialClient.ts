import type {
  SimulationSpatialRegionMembershipResponse,
  SimulationSpatialRegionsResponse
} from "#shared/simulation";
import {
  isSimulationSpatialRegionMembershipResponse,
  isSimulationSpatialRegionsResponse
} from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  setOptionalNumber,
  setOptionalText,
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export interface SimulationSpatialRegionMembershipClientQuery {
  limit?: number;
  objectTypeId?: string;
}

export interface SimulationSpatialRegionsClientQuery {
  limit?: number;
  objectTypeId?: string;
}

export class SimulationSpatialClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationSpatialClientError";
  }
}

export async function loadSimulationSpatialRegionMembership(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  regionId: string,
  query: SimulationSpatialRegionMembershipClientQuery = {}
): Promise<SimulationSpatialRegionMembershipResponse> {
  const path = scopedSimulationUrl(simulationSpatialRegionMembershipPath(runId, regionId, query));
  return spatialRegionMembershipResponse(await apiGet<SimulationSpatialRegionMembershipResponse>(path), path);
}

export async function loadSimulationSpatialRegions(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationSpatialRegionsClientQuery = {}
): Promise<SimulationSpatialRegionsResponse> {
  const path = scopedSimulationUrl(simulationSpatialRegionsPath(runId, query));
  return spatialRegionsResponse(await apiGet<SimulationSpatialRegionsResponse>(path), path);
}

export function simulationSpatialRegionMembershipPath(
  runId: string,
  regionId: string,
  query: SimulationSpatialRegionMembershipClientQuery = {}
): string {
  const params = new URLSearchParams();
  setOptionalText(params, "objectTypeId", query.objectTypeId);
  setOptionalNumber(params, "limit", query.limit);
  const suffix = params.toString();
  return `/api/simulation-runs/${encodeURIComponent(runId)}/spatial/regions/${encodeURIComponent(regionId)}/members${
    suffix ? `?${suffix}` : ""
  }`;
}

export function simulationSpatialRegionsPath(
  runId: string,
  query: SimulationSpatialRegionsClientQuery = {}
): string {
  const params = new URLSearchParams();
  setOptionalText(params, "objectTypeId", query.objectTypeId);
  setOptionalNumber(params, "limit", query.limit);
  const suffix = params.toString();
  return `/api/simulation-runs/${encodeURIComponent(runId)}/spatial/regions${suffix ? `?${suffix}` : ""}`;
}

function spatialRegionMembershipResponse(
  response: SimulationSpatialRegionMembershipResponse,
  path: string
): SimulationSpatialRegionMembershipResponse {
  if (!isSimulationSpatialRegionMembershipResponse(response)) {
    throw new SimulationSpatialClientError(`simulation spatial client received invalid response: ${path}`);
  }
  return response;
}

function spatialRegionsResponse(
  response: SimulationSpatialRegionsResponse,
  path: string
): SimulationSpatialRegionsResponse {
  if (!isSimulationSpatialRegionsResponse(response)) {
    throw new SimulationSpatialClientError(`simulation spatial client received invalid response: ${path}`);
  }
  return response;
}
