import type {
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectStatePatch,
  SimulationRunCreateRequest,
  SimulationScenarioCreateRequest,
  SimulationTickAdvanceRequest
} from "#shared/simulation";
import type {
  SimulationMinimalClosedLoopRequest,
  SimulationMinimalClosedLoopWorkerQuery,
  SimulationMinimalClosedLoopWorkerWrite
} from "./simulationMinimalClosedLoopClient";
import {
  buildSimulationMinimalClosedLoopPreviewReport,
  type SimulationMinimalClosedLoopReport
} from "./simulationMinimalClosedLoopReport";
import type { SimulationMetricRollupClientQuery } from "./simulationMetricRollupClient";
import type { SimulationProposalEvidenceClientQuery } from "./simulationProposalEvidenceClient";
import type { SimulationSpatialRegionMembershipClientQuery } from "./simulationSpatialClient";

export interface SimulationMinimalClosedLoopDraft {
  evidence?: SimulationMinimalClosedLoopEvidenceDraft;
  events?: SimulationEventInput[];
  metrics?: SimulationMetricInput[];
  run?: SimulationRunCreateRequest;
  scenario: SimulationScenarioCreateRequest;
  statePatches?: SimulationObjectStatePatch[];
  tick?: Omit<SimulationTickAdvanceRequest, "events" | "metrics" | "statePatches">;
  workerQuery?: SimulationMinimalClosedLoopWorkerQuery;
  workerWrite?: SimulationMinimalClosedLoopWorkerWrite;
}

export interface SimulationMinimalClosedLoopEvidenceDraft {
  events?: {
    eventType?: string;
    limit?: number;
  };
  metrics?: {
    limit?: number;
    metricKey?: string;
    scopeId?: string;
    scopeType?: string;
  };
  proposalEvidence?: SimulationProposalEvidenceClientQuery;
  rollup?: SimulationMetricRollupClientQuery;
  spatial?: {
    query?: SimulationSpatialRegionMembershipClientQuery;
    regionId: string;
  };
  state?: {
    limit?: number;
    objectId?: string;
    objectTypeId?: string;
  };
}

export function buildSimulationMinimalClosedLoopRequestFromDraft(
  draft: SimulationMinimalClosedLoopDraft
): SimulationMinimalClosedLoopRequest {
  return {
    eventQuery: draft.evidence?.events,
    metricQuery: draft.evidence?.metrics,
    proposalEvidenceQuery: draft.evidence?.proposalEvidence,
    rollupQuery: draft.evidence?.rollup,
    run: draft.run,
    scenario: draft.scenario,
    spatialQuery: draft.evidence?.spatial,
    stateQuery: draft.evidence?.state,
    tick: buildTickRequest(draft),
    workerQuery: draft.workerQuery,
    workerWrite: draft.workerWrite
  };
}

export function buildSimulationMinimalClosedLoopPreviewReportFromDraft(
  draft: SimulationMinimalClosedLoopDraft
): SimulationMinimalClosedLoopReport {
  return buildSimulationMinimalClosedLoopPreviewReport(
    buildSimulationMinimalClosedLoopRequestFromDraft(draft)
  );
}

function buildTickRequest(
  draft: SimulationMinimalClosedLoopDraft
): SimulationTickAdvanceRequest {
  return {
    ...draft.tick,
    ...(draft.events ? { events: draft.events } : {}),
    ...(draft.metrics ? { metrics: draft.metrics } : {}),
    ...(draft.statePatches ? { statePatches: draft.statePatches } : {})
  };
}
