import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScope,
  PlatformOperationalApplicationSituationScopePreviewResponse,
  PlatformOperationalApplicationAwarenessRunResponse
} from "#shared/applications";
import { apiPost } from "../../shared/api";
import { withProjectResourceQuery } from "../../shared/project-query";
import { operationalApplicationBinding } from "./model/operationalApplication";

const MAX_SITUATION_SCOPE_ANCHORS = 50;
const MAX_SITUATION_SCOPE_OBJECTS = 200;

export type SituationScopeCandidate =
  | { status: "ready"; scope: PlatformOperationalApplicationSituationScope }
  | {
      status:
        | "insufficient_selections"
        | "sources_unavailable"
        | "selection_source_unavailable"
        | "anchor_limit_exceeded";
    };

export function buildOperationalSituationScopeCandidate(
  selections: readonly { objectTypeId: string; objectId: string }[],
  situation: PlatformOperationalApplicationSituationResponse
): SituationScopeCandidate {
  const uniqueSelections = [...new Map(selections.map((selection) => [
    JSON.stringify([selection.objectTypeId, selection.objectId]),
    selection
  ])).values()];
  if (uniqueSelections.length <= 1) return { status: "insufficient_selections" };
  if (
    situation.applicationVersion === null
    || situation.projection.mode !== "current"
    || situation.state === "blocked"
    || situation.ontology.source === "unavailable"
    || !situation.ontology.version
  ) return { status: "sources_unavailable" };

  const sourcesByType = new Map<string, Array<{ objectSetId: string; membershipVersion: string }>>();
  for (const source of situation.sources) {
    if (source.status !== "available" || !source.objectTypeId || !source.membershipVersion) continue;
    const sources = sourcesByType.get(source.objectTypeId) ?? [];
    sources.push({ objectSetId: source.objectSetId, membershipVersion: source.membershipVersion });
    sourcesByType.set(source.objectTypeId, sources);
  }
  const anchors = [] as PlatformOperationalApplicationSituationScope["anchors"];
  const identities = new Set<string>();
  if (!sourcesByType.size) return { status: "sources_unavailable" };
  for (const selection of uniqueSelections) {
    const matchingSources = sourcesByType.get(selection.objectTypeId) ?? [];
    if (!matchingSources.length) return { status: "selection_source_unavailable" };
    for (const source of matchingSources) {
      const anchor = {
        objectTypeId: selection.objectTypeId,
        objectId: selection.objectId,
        provenance: {
          kind: "saved_object_set_member" as const,
          objectSetId: source.objectSetId,
          membershipVersion: source.membershipVersion
        }
      };
      const identity = JSON.stringify([
        anchor.objectTypeId,
        anchor.objectId,
        anchor.provenance.objectSetId,
        anchor.provenance.membershipVersion
      ]);
      if (!identities.has(identity)) {
        identities.add(identity);
        anchors.push(anchor);
      }
    }
  }
  if (!anchors.length) return { status: "sources_unavailable" };
  if (anchors.length > MAX_SITUATION_SCOPE_ANCHORS) return { status: "anchor_limit_exceeded" };
  return {
    status: "ready",
    scope: {
      schemaVersion: "platform.situation-scope/v2",
      anchors,
      expansion: {
        mode: "application_declared_relationships",
        maxDepth: 2,
        maxObjects: MAX_SITUATION_SCOPE_OBJECTS
      }
    }
  };
}

export function operationalSituationScopePreviewPath(
  application: PlatformApplicationSummary
): string | null {
  const binding = operationalApplicationBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/situation-scope-preview`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function loadOperationalSituationScopePreview(
  application: PlatformApplicationSummary,
  scope: PlatformOperationalApplicationSituationScope,
  ontologyVersion: string,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationSituationScopePreviewResponse> {
  const path = operationalSituationScopePreviewPath(application);
  if (!path) throw new Error("The selected application does not have a governed project resource binding.");
  const response = await apiPost<PlatformOperationalApplicationSituationScopePreviewResponse>(
    path,
    { scope },
    { signal }
  );
  if (
    response.applicationId !== application.applicationId
    || response.applicationVersion !== application.version
    || response.ontologyVersion !== ontologyVersion
    || JSON.stringify(response.scope) !== JSON.stringify(scope)
  ) throw new Error("SituationScope preview does not match the selected published application request.");
  if (response.applicableActionTypeIds.length !== 0) {
    throw new Error("SituationScope preview unexpectedly exposed actions.");
  }
  return response;
}

export function operationalSituationScopeAwarenessPath(
  application: PlatformApplicationSummary
): string | null {
  const binding = operationalApplicationBinding(application);
  if (!binding || application.producer !== "agent" || binding.resourceType !== "runtime-agent") return null;
  return withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/awareness-runs`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function runOperationalSituationScopeAwareness(
  application: PlatformApplicationSummary,
  preview: PlatformOperationalApplicationSituationScopePreviewResponse,
  input?: string,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationAwarenessRunResponse> {
  const path = operationalSituationScopeAwarenessPath(application);
  if (!path) throw new Error("The selected application is not a published runtime Agent.");
  if (
    preview.applicationId !== application.applicationId
    || preview.applicationVersion !== application.version
    || preview.resolvedScope.coverage.state !== "ready"
    || preview.resolvedScope.coverage.rejectedAnchors !== 0
  ) throw new Error("SituationScope preview is not ready for the selected published Agent.");
  const response = await apiPost<PlatformOperationalApplicationAwarenessRunResponse>(
    path,
    {
      situationScope: {
        scope: preview.scope,
        expectedApplicationVersion: preview.applicationVersion,
        expectedOntologyVersion: preview.ontologyVersion,
        expectedScopeHash: preview.resolvedScope.scopeHash,
        expectedEvidenceDigest: preview.resolvedScope.executionEvidenceDigest
      },
      ...(input?.trim() ? { input: input.trim() } : {})
    },
    { signal }
  );
  if (!operationalSituationScopeAwarenessMatches(response, application, preview)) {
    throw new Error("SituationScope awareness response failed governed scope and audit validation.");
  }
  return response;
}

export function operationalSituationScopeAwarenessMatches(
  response: PlatformOperationalApplicationAwarenessRunResponse,
  application: PlatformApplicationSummary,
  preview: PlatformOperationalApplicationSituationScopePreviewResponse
): boolean {
  const binding = operationalApplicationBinding(application);
  const scopeResponse = response.situationScope;
  const audit = response.run.audit.situationScope;
  const availableMembershipCount = preview.resolvedScope.membershipVersions.filter((membership) => (
    membership.status === "available" && Boolean(membership.membershipVersion)
  )).length;
  return Boolean(
    binding
    && application.producer === "agent"
    && application.status === "published"
    && scopeResponse
    && !response.focus
    && !response.situation
    && response.applicationId === application.applicationId
    && response.applicationVersion === application.version
    && response.agentId === application.producerAppId
    && scopeResponse.applicationId === application.applicationId
    && scopeResponse.applicationVersion === application.version
    && scopeResponse.ontologyVersion === preview.ontologyVersion
    && JSON.stringify(scopeResponse.scope) === JSON.stringify(preview.scope)
    && scopeResponse.resolvedScope.scopeHash === preview.resolvedScope.scopeHash
    && scopeResponse.resolvedScope.executionEvidenceDigest === preview.resolvedScope.executionEvidenceDigest
    && scopeResponse.resolvedScope.coverage.state === "ready"
    && scopeResponse.resolvedScope.coverage.rejectedAnchors === 0
    && preview.resolvedScope.coverage.state === "ready"
    && preview.resolvedScope.coverage.rejectedAnchors === 0
    && preview.applicableActionTypeIds.length === 0
    && scopeResponse.applicableActionTypeIds.length === 0
    && response.applicableActionTypeIds.length === 0
    && response.run.agentId === application.producerAppId
    && response.run.projectId === binding.projectId
    && response.run.resourceId === binding.resourceId
    && response.run.resourceType === binding.resourceType
    && response.run.projectBinding.projectId === binding.projectId
    && response.run.projectBinding.resourceId === binding.resourceId
    && response.run.projectBinding.resourceType === binding.resourceType
    && response.run.status === "completed"
    && response.run.toolCalls.length === 0
    && response.run.audit.toolCalls === 0
    && audit?.scopeHash === preview.resolvedScope.scopeHash
    && audit.applicationId === application.applicationId
    && audit.applicationVersion === application.version
    && audit.ontologyVersion === preview.ontologyVersion
    && audit.membershipCount === availableMembershipCount
    && audit.memberships.length <= audit.membershipCount
    && audit.evidenceDigest === preview.resolvedScope.executionEvidenceDigest
    && audit.tools.mode === "all_disabled"
    && audit.tools.configured === audit.tools.disabled
    && audit.knowledgeSources.mode === "ignored"
    && audit.retrievalContexts.mode === "replaced_empty"
    && audit.variables.mode === "ignored"
  );
}
