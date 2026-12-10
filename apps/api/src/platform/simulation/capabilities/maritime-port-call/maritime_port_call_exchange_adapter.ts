import type {
  SimulationPreviewExchangeRequest,
  SimulationPreviewExchangeResponse
} from "#shared/simulation";
import type { SimulationPreviewExchangeAdapter } from "../../services/simulation_preview_exchange_dispatcher.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectService } from "../../../../core/runtime/platform_runtime_services.js";
import {
  materializeAndSolveMaritimePortCallScenarioSet,
  type MaritimeScenarioSetMaterializationRequest,
  type MaritimeScenarioSetMaterializationResult
} from "./maritime_port_call_scenario_set_materializer.js";
import {
  MARITIME_PORT_CALL_RESILIENCE_PROFILE,
  type MaritimePortCallScenarioSetResult
} from "./maritime_port_call_scenario_set.js";
import { MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER } from "./maritime_port_call_resilience_input.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST } from "./maritime_port_call_resilience_profile_manifest.js";

export const MARITIME_PORT_CALL_EXCHANGE_INPUT_SCHEMA_VERSION = "maritime.port_call_resilience.input/v1";
export const MARITIME_PORT_CALL_EXCHANGE_PROJECTION_SCHEMA_VERSION = "maritime.port_call_resilience.projection/v1";

export interface MaritimePortCallExchangeAssumptions {
  readonly portCalls: MaritimeScenarioSetMaterializationRequest["portCalls"];
  readonly queuePrecedence: MaritimeScenarioSetMaterializationRequest["queuePrecedence"];
  readonly berths: MaritimeScenarioSetMaterializationRequest["berths"];
  readonly disruptions: MaritimeScenarioSetMaterializationRequest["disruptions"];
}

export type MaritimePortCallPreviewExchangeRequest = SimulationPreviewExchangeRequest<MaritimePortCallExchangeAssumptions>;
export type MaritimePortCallPreviewExchangeResponse = SimulationPreviewExchangeResponse<MaritimePortCallScenarioSetResult>;

export function createMaritimePortCallPreviewExchangeAdapter(): SimulationPreviewExchangeAdapter {
  return {
    profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE,
    manifest: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST,
    preview: previewMaritimePortCallExchange,
    async prepareRun(options) {
      const prepared = await prepareMaritimePortCallExchange(options);
      return {
        preview: maritimePortCallPreviewEnvelope(prepared.request, prepared.materialized),
        scenario: {
          name: `Resilience scenario ${prepared.request.scenario.scenarioSetId}`,
          description: "Version-frozen multi-object resilience projection created through the Simulation exchange boundary.",
          profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE,
          projectId: prepared.materialized.scenarioSet.projectId,
          frozenAt: prepared.materialized.scenarioSet.frozenAt,
          savedObjectSetId: prepared.request.source.savedObjectSetId,
          parameters: {
            [MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER]: prepared.materialized.scenarioSet
          }
        }
      };
    }
  };
}

export interface MaritimePortCallPreparedExchange {
  readonly request: MaritimePortCallPreviewExchangeRequest;
  readonly materialized: MaritimeScenarioSetMaterializationResult;
}

export async function previewMaritimePortCallExchange(options: {
  readonly request: MaritimePortCallPreviewExchangeRequest;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly access: PlatformObjectSetAccessRequest;
}): Promise<MaritimePortCallPreviewExchangeResponse> {
  const prepared = await prepareMaritimePortCallExchange(options);
  const { request, materialized } = prepared;
  return maritimePortCallPreviewEnvelope(request, materialized);
}

export async function prepareMaritimePortCallExchange(options: {
  readonly request: MaritimePortCallPreviewExchangeRequest;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly access: PlatformObjectSetAccessRequest;
}): Promise<MaritimePortCallPreparedExchange> {
  const request = normalizeExchangeRequest(options.request);
  const assumptions = request.scenario.assumptions;
  const materialized = await materializeAndSolveMaritimePortCallScenarioSet({
    objects: options.objects,
    access: options.access,
    request: {
      scenarioSetId: request.scenario.scenarioSetId,
      savedObjectSetId: request.source.savedObjectSetId,
      horizonMinutes: request.scenario.horizonMinutes,
      deterministicSeed: request.scenario.deterministicSeed,
      portCalls: assumptions.portCalls,
      queuePrecedence: assumptions.queuePrecedence,
      berths: assumptions.berths,
      disruptions: assumptions.disruptions,
      objectiveIds: request.scenario.objectiveIds
    }
  });
  return { request, materialized };
}

export function maritimePortCallPreviewEnvelope(
  request: MaritimePortCallPreviewExchangeRequest,
  materialized: MaritimeScenarioSetMaterializationResult
): MaritimePortCallPreviewExchangeResponse {
  const {
    savedObjectSetId,
    membershipVersion,
    availableMemberCount,
    selectedPortCallCount,
    snapshotDigest
  } = materialized.source;
  return {
    ok: true,
    kind: "simulation_preview_exchange",
    schemaVersion: "platform.simulation-preview-exchange/v1",
    generatedAt: new Date().toISOString(),
    exchangeId: request.exchangeId,
    profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE,
    sourceSnapshot: {
      kind: "saved_object_set_snapshot",
      savedObjectSetId,
      membershipVersion,
      selectedObjectCount: selectedPortCallCount,
      availableMemberCount,
      snapshotDigest
    },
    scenario: {
      scenarioSetId: materialized.result.scenarioSetId,
      scenarioSetDigest: materialized.result.scenarioSetDigest,
      assumptionsDataClass: "scenario_assumption"
    },
    projection: {
      dataClass: "computed_projection",
      schemaVersion: MARITIME_PORT_CALL_EXCHANGE_PROJECTION_SCHEMA_VERSION,
      payload: materialized.result
    },
    evidence: {
      status: "preview_only",
      eventIds: [],
      metricIds: []
    },
    governance: {
      mode: request.governance.mode,
      externalWrites: false,
      proposalRequiredForExternalWrite: true
    }
  };
}

function normalizeExchangeRequest(value: MaritimePortCallPreviewExchangeRequest): MaritimePortCallPreviewExchangeRequest {
  if (!value || typeof value !== "object") throw new Error("exchange request must be an object");
  if (value.schemaVersion !== "platform.simulation-preview-exchange/v1") throw new Error("unsupported simulation exchange schemaVersion");
  if (!value.exchangeId?.trim()) throw new Error("exchangeId is required");
  if (value.source?.kind !== "saved_object_set" || !value.source.savedObjectSetId?.trim()) throw new Error("a Saved ObjectSet source is required");
  if (value.scenario?.profileId !== MARITIME_PORT_CALL_RESILIENCE_PROFILE) throw new Error(`unsupported simulation profile ${String(value.scenario?.profileId)}`);
  if (value.scenario.inputSchemaVersion !== MARITIME_PORT_CALL_EXCHANGE_INPUT_SCHEMA_VERSION) throw new Error("unsupported maritime exchange inputSchemaVersion");
  if (!value.governance || value.governance.externalWrites !== false) throw new Error("simulation exchange must disable external writes");
  if (value.governance.mode !== "preview" && value.governance.mode !== "shadow") throw new Error("simulation exchange mode must be preview or shadow");
  const selected = value.source.selectedObjects;
  if (!Array.isArray(selected) || selected.length < 2) throw new Error("at least two selected source objects are required");
  const selectedIds = selected.map((item) => {
    if (item?.objectTypeId !== "PortCall" || !item.objectId?.trim()) throw new Error("maritime source selection must contain PortCall identities");
    return item.objectId;
  });
  if (new Set(selectedIds).size !== selectedIds.length) throw new Error("selected source objects must be unique");
  const assumedIds = value.scenario.assumptions?.portCalls?.map((item) => item.portCallId);
  if (!Array.isArray(assumedIds) || [...selectedIds].sort().join("\u0000") !== [...assumedIds].sort().join("\u0000")) {
    throw new Error("scenario assumptions must correspond exactly to selected source objects");
  }
  return value;
}
