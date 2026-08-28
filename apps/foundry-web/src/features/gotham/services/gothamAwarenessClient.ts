import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationAwarenessRunRequest,
  PlatformOperationalApplicationAwarenessRunResponse,
  PlatformOperationalApplicationAwarenessFocus
} from "#shared/applications";
import { apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { operationalApplicationBinding } from "../../operational-app/model/operationalApplication";

export function gothamAwarenessRunPath(
  application: PlatformApplicationSummary
): string | null {
  const binding = operationalApplicationBinding(application);
  if (!binding || application.producer !== "agent" || binding.resourceType !== "runtime-agent") {
    return null;
  }
  return withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/awareness-runs`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function runGothamAwareness(
  application: PlatformApplicationSummary,
  request: PlatformOperationalApplicationAwarenessRunRequest,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationAwarenessRunResponse> {
  const path = gothamAwarenessRunPath(application);
  if (!path) {
    throw new Error("The selected application is not a published runtime Agent.");
  }
  return apiPost<PlatformOperationalApplicationAwarenessRunResponse>(
    path,
    request,
    { signal }
  );
}

/**
 * Validate the response boundary before a Map panel adopts an assessment.
 * The server is authoritative, but a late response from a previous object or
 * a mis-scoped proxy response must never appear as the current object's result.
 */
export function gothamAwarenessMatchesApplication(
  response: PlatformOperationalApplicationAwarenessRunResponse,
  application: PlatformApplicationSummary,
  focus: PlatformOperationalApplicationAwarenessFocus
): boolean {
  const binding = operationalApplicationBinding(application);
  if (!response.focus || !response.situation || response.situationScope) return false;
  return Boolean(
    binding
    && response.kind === "platform_operational_application_awareness_run"
    && response.applicationId === application.applicationId
    && response.applicationVersion === application.version
    && response.agentId === application.producerAppId
    && response.focus.objectTypeId === focus.objectTypeId
    && response.focus.objectId === focus.objectId
    && response.focus.objectSetId === focus.objectSetId
    && response.situation.applicationId === application.applicationId
    && response.situation.scope.projectId === binding.projectId
    && response.situation.scope.resourceId === binding.resourceId
    && response.situation.scope.resourceType === binding.resourceType
    && response.run.agentId === application.producerAppId
    && response.run.projectId === binding.projectId
    && response.run.resourceId === binding.resourceId
    && response.run.resourceType === binding.resourceType
    && response.run.projectBinding.projectId === binding.projectId
    && response.run.projectBinding.resourceId === binding.resourceId
    && response.run.projectBinding.resourceType === binding.resourceType
  );
}
