import type {
  SimulationCapabilitiesResponse,
  SimulationEventsQuery,
  SimulationEventsResponse,
  SimulationMetricRollupQueryRequest,
  SimulationMetricRollupQueryResult,
  SimulationMetricSeriesQueryRequest,
  SimulationMetricSeriesQueryResult,
  SimulationMetricsQuery,
  SimulationMetricsResponse,
  SimulationProposalEvidenceQuery,
  SimulationProposalEvidenceResponse,
  SimulationShadowComparisonRequest,
  SimulationShadowComparisonResponse,
  SimulationSpatialRegionMembershipQuery,
  SimulationSpatialRegionMembershipResponse,
  SimulationSpatialRegionsQuery,
  SimulationSpatialRegionsResponse,
  SimulationRunCreateRequest,
  SimulationRunResponse,
  SimulationRunsResponse,
  SimulationScenarioCreateRequest,
  SimulationScenarioResponse,
  SimulationScenariosResponse,
  SimulationStateQuery,
  SimulationStateResponse,
  SimulationTickAdvanceRequest,
  SimulationTickPreviewResponse,
  SimulationTickResponse
} from "#shared/simulation";
import type {PlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import type {PlatformProjectContextFilters} from "../projects/access/project_context_filtering.js";
import type {PlatformProjectAccessOptions} from "../projects/platform_project_contract.js";
import type {SimulationReadRequest, SimulationReadProjection} from "./queries/simulation_read_contract.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";

export interface PlatformSimulationService {
  readProjection?(request: SimulationReadRequest): Promise<SimulationReadProjection>;
  capabilities(): SimulationCapabilitiesResponse;
  listScenarios(limit?: number, scope?: SimulationProjectContext): Promise<SimulationScenariosResponse>;
  createScenario(request: SimulationScenarioCreateRequest, scope?: SimulationProjectContext): Promise<SimulationScenarioResponse>;
  getScenario(scenarioId: string, scope?: SimulationProjectContext): Promise<SimulationScenarioResponse | null>;
  createRun(scenarioId: string, request: SimulationRunCreateRequest, scope?: SimulationProjectContext): Promise<SimulationRunResponse>;
  listRuns(scenarioId: string, limit?: number, scope?: SimulationProjectContext): Promise<SimulationRunsResponse>;
  getRun(runId: string, scope?: SimulationProjectContext): Promise<SimulationRunResponse | null>;
  advanceRunTick(runId: string, request: SimulationTickAdvanceRequest, scope?: SimulationProjectContext): Promise<SimulationTickResponse>;
  previewRunTick(runId: string, request: SimulationTickAdvanceRequest, scope?: SimulationProjectContext): Promise<SimulationTickPreviewResponse>;
  listEvents(runId: string, query?: SimulationEventsQuery, scope?: SimulationProjectContext): Promise<SimulationEventsResponse>;
  listMetrics(runId: string, query?: SimulationMetricsQuery, scope?: SimulationProjectContext): Promise<SimulationMetricsResponse>;
  rollupMetrics(request: SimulationMetricRollupQueryRequest, scope?: SimulationProjectContext): Promise<SimulationMetricRollupQueryResult>;
  metricSeries(request: SimulationMetricSeriesQueryRequest, scope?: SimulationProjectContext): Promise<SimulationMetricSeriesQueryResult>;
  proposalEvidence(
    request: SimulationProposalEvidenceQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationProposalEvidenceResponse>;
  compareShadow(
    request: SimulationShadowComparisonRequest,
    scope?: SimulationProjectContext
  ): Promise<SimulationShadowComparisonResponse>;
  spatialRegionMembership(
    request: SimulationSpatialRegionMembershipQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationSpatialRegionMembershipResponse>;
  spatialRegions(
    request: SimulationSpatialRegionsQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationSpatialRegionsResponse>;
  listState(runId: string, query?: SimulationStateQuery, scope?: SimulationProjectContext): Promise<SimulationStateResponse>;
}

export type SimulationProjectContext = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope & {
  /** Server-owned original credential and Object source proof; transport JSON cannot supply its private symbols. */
  objectSetAccess?: PlatformObjectSetAccessRequest;
};
