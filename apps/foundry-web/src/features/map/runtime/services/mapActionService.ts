import type {
  ActionTypePreflightResponse,
  WriteProposalDetailResponse,
  WriteProposalRequest,
  WriteProposalResponse
} from "#shared/actions";
import { apiGet, apiPost } from "../../../../shared/api";
import {
  withProjectIdQuery,
  withProjectResourceQuery
} from "../../../../shared/project-query";
import type {
  ActionType,
  ActionTypeRegistryResponse
} from "../../../../shared/types";
import {
  actionProjectId,
  actionResourceId,
  actionResourceType,
  actionTitle
} from "../../model/actions/mapActions";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapDrawing } from "../../model/tools/mapTools";

export function loadMapActionTypes(
  projectId: string,
  signal?: AbortSignal
): Promise<ActionTypeRegistryResponse> {
  return apiGet<ActionTypeRegistryResponse>(
    withProjectIdQuery("/api/action-types", projectId),
    { signal }
  );
}

export function loadMapActionPreflight(
  action: ActionType,
  selection: MapSelection,
  signal?: AbortSignal
): Promise<ActionTypePreflightResponse> {
  const projectId = actionProjectId(action);
  if (!projectId || action.ontology.primaryObjectType !== selection.objectTypeId) {
    return Promise.reject(new Error("Map Action preflight requires a matching project-scoped object."));
  }
  const path = withProjectResourceQuery(
    `/api/action-types/${encodeURIComponent(action.id)}/preflight`,
    projectId,
    actionResourceId(action),
    actionResourceType(action)
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("objectTypeId", selection.objectTypeId);
  url.searchParams.set("objectId", selection.objectId);
  return apiGet<ActionTypePreflightResponse>(
    `${url.pathname}${url.search}`,
    { signal }
  );
}

export function createMapActionProposal(
  action: ActionType,
  selection: MapSelection,
  request: Pick<WriteProposalRequest, "parameters" | "rationale">
): Promise<WriteProposalResponse> {
  const projectId = actionProjectId(action);
  if (!projectId) {
    return Promise.reject(new Error("Map Action proposal requires a project-scoped Action Type."));
  }
  const path = withProjectResourceQuery(
    "/api/proposals",
    projectId,
    actionResourceId(action),
    actionResourceType(action)
  );
  return apiPost<WriteProposalResponse>(path, {
    question: `${action.title || action.id}: ${selection.displayName}`,
    actionTypeId: action.id,
    projectId,
    resourceId: actionResourceId(action),
    resourceType: actionResourceType(action),
    target: selection.objectId,
    parameters: request.parameters,
    rationale: request.rationale,
    persist: true
  } satisfies WriteProposalRequest);
}

export function createMapGeometryActionProposal(
  action: ActionType,
  drawing: MapDrawing,
  request: Pick<WriteProposalRequest, "parameters" | "rationale">
): Promise<WriteProposalResponse> {
  const projectId = actionProjectId(action);
  if (!projectId) {
    return Promise.reject(new Error(
      "Map geometry Action proposal requires a project-scoped Action Type."
    ));
  }
  const path = withProjectResourceQuery(
    "/api/proposals",
    projectId,
    actionResourceId(action),
    actionResourceType(action)
  );
  return apiPost<WriteProposalResponse>(path, {
    question: `${actionTitle(action)}: ${drawing.shape}`,
    actionTypeId: action.id,
    projectId,
    resourceId: actionResourceId(action),
    resourceType: actionResourceType(action),
    parameters: request.parameters,
    rationale: request.rationale,
    persist: true
  } satisfies WriteProposalRequest);
}

export function loadMapActionProposal(
  proposalId: string,
  projectId: string,
  signal?: AbortSignal
): Promise<WriteProposalDetailResponse> {
  return apiGet<WriteProposalDetailResponse>(
    withProjectIdQuery(`/api/proposals/${encodeURIComponent(proposalId)}`, projectId),
    { signal }
  );
}
