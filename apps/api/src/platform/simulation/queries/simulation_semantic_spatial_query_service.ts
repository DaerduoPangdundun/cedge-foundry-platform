import type {
  SimulationObjectState,
  SimulationProjectScope,
  SimulationSpatialRegionMember,
  SimulationSpatialRegionMembershipQuery,
  SimulationSpatialRegionMembershipResponse,
  SimulationSpatialRegionsQuery,
  SimulationSpatialRegionSummary,
  SimulationSpatialRegionsResponse
} from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationStore } from "../stores/simulation_store.js";

export const DEFAULT_SIMULATION_SPATIAL_REGION_LIMIT = 1000;
export const MAX_SIMULATION_SPATIAL_REGION_LIMIT = 10000;

export interface SimulationSemanticSpatialQueryServiceOptions {
  states: Pick<SimulationStore, "listState">;
}

type InternalSimulationSpatialRegionMembershipQuery =
  SimulationSpatialRegionMembershipQuery & {
    scope?: SimulationProjectScope;
  };

type InternalSimulationSpatialRegionsQuery =
  SimulationSpatialRegionsQuery & {
    scope?: SimulationProjectScope;
  };

export interface SimulationSemanticSpatialQueryService {
  regionMembership(
    query: InternalSimulationSpatialRegionMembershipQuery
  ): Promise<SimulationSpatialRegionMembershipResponse>;
  regions(
    query: InternalSimulationSpatialRegionsQuery
  ): Promise<SimulationSpatialRegionsResponse>;
}

export function createSimulationSemanticSpatialQueryService(
  options: SimulationSemanticSpatialQueryServiceOptions
): SimulationSemanticSpatialQueryService {
  return {
    async regionMembership(query) {
      const normalized = normalizeRegionMembershipQuery(query);
      const source = await boundedSourceStates(options.states, normalized);
      return {
        kind: "simulation_spatial_region_membership",
        limit: normalized.limit,
        members: source.states
          .map((state) => regionMember(state, normalized.regionId))
          .filter((member): member is SimulationSpatialRegionMember => Boolean(member)),
        regionId: normalized.regionId,
        runId: normalized.runId,
        sourceStateCount: source.states.length,
        sourceTruncated: source.truncated
      };
    },

    async regions(query) {
      const normalized = normalizeRegionsQuery(query);
      const source = await boundedSourceStates(options.states, normalized);
      return {
        kind: "simulation_spatial_regions",
        limit: normalized.limit,
        regions: regionSummaries(source.states),
        runId: normalized.runId,
        sourceStateCount: source.states.length,
        sourceTruncated: source.truncated
      };
    }
  };
}

interface NormalizedRegionsQuery {
  limit: number;
  objectTypeId?: string;
  runId: string;
  scope?: SimulationProjectScope;
}

interface NormalizedRegionMembershipQuery extends NormalizedRegionsQuery {
  regionId: string;
}

function normalizeRegionMembershipQuery(
  query: InternalSimulationSpatialRegionMembershipQuery
): NormalizedRegionMembershipQuery {
  return {
    limit: sourceLimitValue(query.limit),
    ...(optionalText(query.objectTypeId) ? { objectTypeId: optionalText(query.objectTypeId) } : {}),
    regionId: requiredText(query.regionId, "regionId"),
    runId: requiredText(query.runId, "runId"),
    ...(query.scope ? { scope: query.scope } : {})
  };
}

function normalizeRegionsQuery(query: InternalSimulationSpatialRegionsQuery): NormalizedRegionsQuery {
  return {
    limit: sourceLimitValue(query.limit),
    ...(optionalText(query.objectTypeId) ? { objectTypeId: optionalText(query.objectTypeId) } : {}),
    runId: requiredText(query.runId, "runId"),
    ...(query.scope ? { scope: query.scope } : {})
  };
}

async function boundedSourceStates(
  states: Pick<SimulationStore, "listState">,
  query: NormalizedRegionsQuery
): Promise<{ states: SimulationObjectState[]; truncated: boolean }> {
  const source = await states.listState(
    query.runId,
    {
      objectTypeId: query.objectTypeId
    },
    query.limit + 1,
    query.scope
  );
  const truncated = source.length > query.limit;
  return {
    states: truncated ? source.slice(0, query.limit) : source,
    truncated
  };
}

function regionSummaries(states: SimulationObjectState[]): SimulationSpatialRegionSummary[] {
  const summaries = new Map<string, {
    memberCount: number;
    objectTypeIds: Set<string>;
    regionId: string;
    zoneIds: Set<string>;
  }>();
  for (const state of states) {
    const regionId = semanticRegionId(state.state);
    if (!regionId) continue;
    const summary = summaries.get(regionId) ?? {
      memberCount: 0,
      objectTypeIds: new Set<string>(),
      regionId,
      zoneIds: new Set<string>()
    };
    summary.memberCount += 1;
    summary.objectTypeIds.add(state.objectTypeId);
    const zoneId = semanticText(state.state, "zoneId");
    if (zoneId) summary.zoneIds.add(zoneId);
    summaries.set(regionId, summary);
  }
  return Array.from(summaries.values())
    .sort((left, right) => left.regionId.localeCompare(right.regionId))
    .map((summary) => ({
      memberCount: summary.memberCount,
      objectTypeIds: Array.from(summary.objectTypeIds).sort(),
      regionId: summary.regionId,
      zoneIds: Array.from(summary.zoneIds).sort()
    }));
}

function regionMember(
  state: SimulationObjectState,
  regionId: string
): SimulationSpatialRegionMember | null {
  const semanticRegionId = semanticRegionIdFromState(state);
  if (semanticRegionId !== regionId) return null;
  return {
    ...(semanticText(state.state, "locationRef") ? { locationRef: semanticText(state.state, "locationRef") } : {}),
    objectId: state.objectId,
    objectTypeId: state.objectTypeId,
    regionId,
    tickIndex: state.tickIndex,
    ...(semanticText(state.state, "zoneId") ? { zoneId: semanticText(state.state, "zoneId") } : {})
  };
}

function semanticRegionIdFromState(state: SimulationObjectState): string | undefined {
  return semanticRegionId(state.state);
}

function semanticRegionId(value: Record<string, unknown>): string | undefined {
  return semanticText(value, "regionId")
    ?? nestedSemanticText(value, "locationRef", "regionId")
    ?? nestedSemanticText(value, "location", "regionId");
}

function nestedSemanticText(
  value: Record<string, unknown>,
  containerKey: string,
  fieldKey: string
): string | undefined {
  const container = value[containerKey];
  if (!container || typeof container !== "object" || Array.isArray(container)) return undefined;
  return semanticText(container as Record<string, unknown>, fieldKey);
}

function semanticText(value: Record<string, unknown>, key: string): string | undefined {
  const raw = value[key];
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

function sourceLimitValue(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIMULATION_SPATIAL_REGION_LIMIT;
  return Math.min(positiveInteger(value, "limit"), MAX_SIMULATION_SPATIAL_REGION_LIMIT);
}

function positiveInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new SimulationServiceError(`simulation spatial ${field} must be a positive integer`, 400);
  }
  return value;
}

function requiredText(value: string | undefined, field: string): string {
  const text = optionalText(value);
  if (!text) {
    throw new SimulationServiceError(`simulation spatial ${field} is required`, 400);
  }
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
