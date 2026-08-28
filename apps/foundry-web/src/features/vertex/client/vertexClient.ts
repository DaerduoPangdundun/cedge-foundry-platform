import type {
  PlatformObjectSetSaveRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryResponse,
  PlatformObjectSetHistoryFrameResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  ActionAttachmentUploadResponse,
  ActionMediaUploadResponse,
  ActionParameterOptionsRequest,
  ActionParameterOptionsResponse,
  ActionTypeRegistryResponse,
  ActionTypeValidationResponse
} from "#shared/actions";
import type {
  SimulationCapabilitiesResponse,
  SimulationMetricsResponse,
  SimulationProposalEvidenceResponse,
  SimulationRunResponse,
  SimulationRunsResponse,
  SimulationScenariosResponse,
  SimulationShadowComparisonResponse,
  SimulationTickAdvanceRequest,
  SimulationTickPreviewResponse,
  SimulationTickResponse
} from "#shared/simulation";
import type { VertexGraphDocumentEnvelope } from "#shared/vertex";
import { apiDelete, apiFetch, apiGet, apiPatch, apiPost } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";

const RESOURCE_TYPE = "runtime-vertex-graph";

function vertexActionScope(projectId: string, resourceId: string): string {
  return new URLSearchParams({ projectId, resourceId, resourceType: RESOURCE_TYPE }).toString();
}

export function loadVertexActionParameterOptions(input: {
  projectId: string;
  resourceId: string;
  actionTypeId: string;
  parameterId: string;
  request: ActionParameterOptionsRequest;
}): Promise<ActionParameterOptionsResponse> {
  return apiPost(
    `/api/action-types/${encodeURIComponent(input.actionTypeId)}/parameters/${encodeURIComponent(input.parameterId)}/options?${vertexActionScope(input.projectId, input.resourceId)}`,
    input.request
  );
}

async function uploadVertexActionFile<T>(input: {
  projectId: string;
  resourceId: string;
  actionTypeId: string;
  parameterId: string;
  file: File;
  kind: "attachments" | "media";
}): Promise<T> {
  const response = await apiFetch(
    `/api/action-types/${encodeURIComponent(input.actionTypeId)}/parameters/${encodeURIComponent(input.parameterId)}/${input.kind}?${vertexActionScope(input.projectId, input.resourceId)}`,
    {
      method: "POST",
      body: multipartFileBody(input.file)
    }
  );
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { error?: string } | undefined;
    throw new Error(body?.error || `Action file upload failed (${response.status}).`);
  }
  return await response.json() as T;
}

function multipartFileBody(file: File): FormData {
  const body = new FormData();
  body.append("file", file, file.name);
  return body;
}

export function uploadVertexActionAttachment(input: Omit<Parameters<typeof uploadVertexActionFile>[0], "kind">): Promise<ActionAttachmentUploadResponse> {
  return uploadVertexActionFile<ActionAttachmentUploadResponse>({ ...input, kind: "attachments" });
}

export function uploadVertexActionMedia(input: Omit<Parameters<typeof uploadVertexActionFile>[0], "kind">): Promise<ActionMediaUploadResponse> {
  return uploadVertexActionFile<ActionMediaUploadResponse>({ ...input, kind: "media" });
}

export function listVertexGraphs(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: "Vertex graph directory",
    filters: { resourceType: RESOURCE_TYPE },
    maxItems: 100_000,
    pageSize: 100,
    projectId,
    signal
  });
}

export function getVertexGraph(projectId: string, resourceId: string): Promise<PlatformProjectResourceResponse> {
  return apiGet(`/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`);
}

export function createVertexGraph(
  projectId: string,
  name: string,
  content: VertexGraphDocumentEnvelope,
  tags: string[] = []
): Promise<PlatformProjectResourceResponse> {
  return apiPost(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name,
    kind: "workspace",
    resourceType: RESOURCE_TYPE,
    icon: "graph",
    status: "draft",
    section: "vertex",
    tags: ["vertex", "system-graph", ...tags],
    metadata: { content }
  });
}

export function updateVertexGraph(
  resource: PlatformProjectResourceRecord,
  content: VertexGraphDocumentEnvelope,
  name = content.graph.title
): Promise<PlatformProjectResourceResponse> {
  return apiPatch(
    `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
    { expectedUpdatedAt: resource.updatedAt, name, metadata: { ...(resource.metadata ?? {}), content } }
  );
}

export function queryVertexObjects(projectId: string, objectTypeId: string, limit = 60): Promise<PlatformObjectQueryResponse> {
  return apiPost(`/api/objects/query?projectId=${encodeURIComponent(projectId)}`, {
    objectTypeId,
    projectId,
    limit
  });
}

export function saveVertexObjectSet(input: {
  projectId: string;
  resourceId: string;
  name: string;
  objectTypeId: string;
  sourceObjectSetId?: string;
  linkTypeId?: string;
}): Promise<PlatformSavedObjectSetResponse> {
  return apiPost(`/api/object-sets/save?projectId=${encodeURIComponent(input.projectId)}`, {
    name: input.name,
    description: "Governed Vertex graph layer.",
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: RESOURCE_TYPE,
    query: { objectTypeId: input.objectTypeId, projectId: input.projectId, limit: 100, timeSeriesBuckets: 200 },
    ...(input.sourceObjectSetId && input.linkTypeId ? {
      derivation: {
        kind: "link_targets",
        sourceObjectSetId: input.sourceObjectSetId,
        linkTypeIds: [input.linkTypeId],
        targetObjectTypeId: input.objectTypeId,
        direction: "outgoing"
      }
    } : {}),
    securityPolicyId: "vertex-project-default"
  });
}

export function loadVertexObjectSet(
  projectId: string,
  resourceId: string,
  objectSetId: string
): Promise<PlatformSavedObjectSetResponse> {
  const params = new URLSearchParams({ projectId, resourceId, resourceType: RESOURCE_TYPE, objectIdsLimit: "100" });
  return apiGet(`/api/object-sets/saved/${encodeURIComponent(objectSetId)}?${params.toString()}`);
}

export function loadVertexHistoryFrame(input: {
  projectId: string;
  resourceId: string;
  objectSetId: string;
  objectTypeId: string;
  at: string;
}): Promise<PlatformObjectSetHistoryFrameResponse> {
  const params = new URLSearchParams({
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: RESOURCE_TYPE,
    objectTypeId: input.objectTypeId,
    at: input.at,
    limit: "100"
  });
  return apiGet(`/api/object-sets/saved/${encodeURIComponent(input.objectSetId)}/history-frame?${params.toString()}`);
}

export function cloneVertexObjectSet(input: {
  projectId: string;
  resourceId: string;
  source: PlatformSavedObjectSetResponse["objectSet"];
  sourceObjectSetId?: string;
}): Promise<PlatformSavedObjectSetResponse> {
  const derivation = input.source.derivation?.kind === "link_targets"
    ? { ...input.source.derivation, sourceObjectSetId: input.sourceObjectSetId ?? input.source.derivation.sourceObjectSetId }
    : input.source.derivation;
  const body: PlatformObjectSetSaveRequest = {
    name: input.source.name,
    description: input.source.description,
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: RESOURCE_TYPE,
    query: { ...input.source.query, projectId: input.projectId, resourceId: input.resourceId, resourceType: RESOURCE_TYPE },
    ...(derivation ? { derivation } : {}),
    securityPolicyId: input.source.securityPolicyId ?? "vertex-project-default"
  };
  return apiPost(`/api/object-sets/save?projectId=${encodeURIComponent(input.projectId)}`, body);
}

export function deleteVertexObjectSet(input: {
  projectId: string;
  resourceId: string;
  objectSetId: string;
  expectedMembershipVersion: string;
}): Promise<unknown> {
  const params = new URLSearchParams({
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: RESOURCE_TYPE
  });
  return apiDelete(`/api/object-sets/saved/${encodeURIComponent(input.objectSetId)}?${params.toString()}`, {
    expectedMembershipVersion: input.expectedMembershipVersion
  });
}

export function traverseVertexLink(input: {
  projectId: string;
  resourceId: string;
  objectTypeId: string;
  objectId: string;
  linkTypeId: string;
  direction: "outgoing" | "incoming";
}): Promise<PlatformObjectLinkTraversalResponse> {
  const params = new URLSearchParams({
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: RESOURCE_TYPE
  });
  return apiPost(`/api/object-links/traverse?${params.toString()}`, { ...input, limit: 100 });
}

export function listVertexScenarios(projectId: string): Promise<SimulationScenariosResponse> {
  return apiGet(`/api/simulations/scenarios?projectId=${encodeURIComponent(projectId)}&limit=100`);
}

export function listVertexActionTypes(projectId: string, resourceId: string): Promise<ActionTypeRegistryResponse> {
  const params = new URLSearchParams({ projectId, resourceId });
  return apiGet(`/api/action-types?${params.toString()}`);
}

export function loadVertexSimulationCapabilities(): Promise<SimulationCapabilitiesResponse> {
  return apiGet("/api/simulations/capabilities");
}

export function validateVertexScenarioAction(input: {
  projectId: string;
  resourceId: string;
  actionTypeId: string;
  savedObjectSetId: string;
  parameters: Record<string, unknown>;
}): Promise<ActionTypeValidationResponse> {
  const params = new URLSearchParams({ projectId: input.projectId, resourceId: input.resourceId });
  return apiPost(`/api/action-types/${encodeURIComponent(input.actionTypeId)}/validate?${params.toString()}`, {
    phase: "dry_run",
    savedObjectSetId: input.savedObjectSetId,
    parameters: input.parameters,
    evidenceRefs: [`vertex-resource:${input.resourceId}`]
  });
}

export function listVertexScenarioRuns(projectId: string, scenarioId: string): Promise<SimulationRunsResponse> {
  return apiGet(
    `/api/simulations/scenarios/${encodeURIComponent(scenarioId)}/runs?projectId=${encodeURIComponent(projectId)}&limit=50`
  );
}

export function createVertexScenarioRun(input: {
  projectId: string;
  resourceId: string;
  scenarioId: string;
  savedObjectSetId?: string;
  parameters?: Record<string, string | number | boolean | null>;
}): Promise<SimulationRunResponse> {
  return apiPost(
    `/api/simulations/scenarios/${encodeURIComponent(input.scenarioId)}/runs?projectId=${encodeURIComponent(input.projectId)}&resourceId=${encodeURIComponent(input.resourceId)}&resourceType=${RESOURCE_TYPE}`,
    {
      projectId: input.projectId,
      resourceId: input.resourceId,
      resourceType: RESOURCE_TYPE,
      clockMode: "manual",
      ...(input.parameters ? { parameters: input.parameters } : {}),
      ...(input.savedObjectSetId ? { snapshot: { sourceSavedObjectSetId: input.savedObjectSetId } } : {})
    }
  );
}

function simulationRunParams(projectId: string): string {
  return new URLSearchParams({ projectId }).toString();
}

export function previewVertexScenarioTick(
  projectId: string,
  runId: string,
  request: SimulationTickAdvanceRequest = {}
): Promise<SimulationTickPreviewResponse> {
  return apiPost(`/api/simulation-runs/${encodeURIComponent(runId)}/ticks/preview?${simulationRunParams(projectId)}`, request);
}

export function advanceVertexScenarioTick(
  projectId: string,
  runId: string,
  request: SimulationTickAdvanceRequest = {}
): Promise<SimulationTickResponse> {
  return apiPost(`/api/simulation-runs/${encodeURIComponent(runId)}/ticks?${simulationRunParams(projectId)}`, request);
}

export function listVertexScenarioMetrics(projectId: string, runId: string): Promise<SimulationMetricsResponse> {
  return apiGet(`/api/simulation-runs/${encodeURIComponent(runId)}/metrics?${simulationRunParams(projectId)}&limit=500`);
}

export function loadVertexScenarioProposalEvidence(
  projectId: string,
  runId: string
): Promise<SimulationProposalEvidenceResponse> {
  return apiGet(`/api/simulation-runs/${encodeURIComponent(runId)}/proposal-evidence?${simulationRunParams(projectId)}`);
}

export function compareVertexScenarioRuns(input: {
  projectId: string;
  runId: string;
  baselineRunId: string;
  metricKeys?: string[];
}): Promise<SimulationShadowComparisonResponse> {
  return apiPost(`/api/simulation-runs/${encodeURIComponent(input.runId)}/shadow-compare?${simulationRunParams(input.projectId)}`, {
    baselineRunId: input.baselineRunId,
    comparisonMode: "scenario_delta",
    ...(input.metricKeys?.length ? { metricKeys: input.metricKeys } : {}),
    limit: 500
  });
}
