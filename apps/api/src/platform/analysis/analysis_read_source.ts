import type {PlatformAnalysisServiceDependencies} from "./platform_analysis.js";
import type {AnalysisReadScope, AnalysisSavedMembership} from "./analysis_read_contract.js";
import {readPlatformModelAccessContext, copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {projectManageAccessElevation} from "../projects/access/platform_project_access_elevation.js";
import {resolveProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import {parseOntologyProjectDatasetDataSourceId} from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {resolveOntologyReadMetadata, requireOntologyType} from "../../ontology/sources/ontology_read_metadata.js";
import {ontologySourceDigest as hash} from "../../ontology/sources/ontology_source_errors.js";

export class AnalysisReadError extends Error {
  readonly publicMessage: string;
  constructor(readonly code: string, message: string, readonly status = 403) {super(message); this.publicMessage = message;}
}
export const analysisReadDenied = (message = "Analysis data or its current source authority is unavailable.", status = 403): never => {
  throw new AnalysisReadError("analysis_source_unavailable", message, status);
};
/** Recheck the original transport/canonical credential, not a fresh actor-only substitute. */
export async function refreshAnalysisReadScope(deps: PlatformAnalysisServiceDependencies, scope: AnalysisReadScope): Promise<AnalysisReadScope> {
  scope.signal?.throwIfAborted();
  const access = scope.access, original = readPlatformModelAccessContext(access);
  if (!deps.projects || !original || !access.organizationId || !access.spaceId || !access.projectId || access.principal?.id !== original.actorId)
    return analysisReadDenied("Analysis requires a verified project and its original credential.");
  const current = await original.resolvePrincipal(original.actorId, {organizationId: access.organizationId, spaceId: access.spaceId});
  if (!current || current.id !== original.actorId) return analysisReadDenied();
  const principal = intersectPlatformPrincipal(current, access.principal);
  const freshAccess = {...access, mode: "read" as const, scope: "project" as const, principal};
  copyPlatformModelAccessContext(access, freshAccess);
  const projectAccess = {organizationId: access.organizationId, spaceId: access.spaceId, actor: original.actorId, actorGroups: principal.groups,
    actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
    ...(principal.permissions.includes("project.manage") ? projectManageAccessElevation(original.actorId) : {})};
  const project = (await deps.projects.getProject(access.projectId, projectAccess)).project;
  if (!project || project.projectId !== access.projectId || project.metadata?.directoryVisibility === "internal") return analysisReadDenied();
  scope.signal?.throwIfAborted();
  return {...scope, access: freshAccess, projectAccess};
}
export async function analysisReadSource(deps: PlatformAnalysisServiceDependencies, source: AnalysisReadScope, selected?: {objectTypeId: string; savedObjectSetId?: string}) {
  const scope = await refreshAnalysisReadScope(deps, source), projects = deps.projects!, objects = deps.objects;
  if (!objects) return analysisReadDenied("Native Analysis Object services are unavailable.", 503);
  const metadata = await resolveOntologyReadMetadata(objects, deps.ontology, scope.access, {projects, projectAccess: scope.projectAccess});
  if (metadata.types.size > 1000 || metadata.links.length > 2000) return analysisReadDenied("Analysis source catalogue exceeds its supported snapshot budget.", 413);
  if (selected) requireOntologyType(metadata, selected.objectTypeId);
  let membership: AnalysisSavedMembership | undefined;
  if (selected?.savedObjectSetId) {
    if (!objects.getSavedObjectSet) return analysisReadDenied("Saved ObjectSet authority is unavailable.", 503);
    const saved = await objects.getSavedObjectSet(selected.savedObjectSetId, scope.access), set = saved?.objectSet;
    if (!set || set.objectSetId !== selected.savedObjectSetId || saved.access?.ok === false || set.projectId !== scope.access.projectId || scope.access.resourceId && set.resourceId !== scope.access.resourceId
      || (set.objectTypeId ?? set.query.objectTypeId) !== selected.objectTypeId) return analysisReadDenied();
    membership = {objectSetId: set.objectSetId, objectTypeId: selected.objectTypeId, membershipVersion: set.membershipVersion,
      definitionSha256: hash({query: set.query, sourceObjectSetId: set.sourceObjectSetId, securityPolicyId: set.securityPolicyId, projectId: set.projectId, resourceId: set.resourceId})};
  }
  const resources = new Map<string, string>();
  const types = [...metadata.types.values()], links = metadata.links;
  const sourceIds = new Set([...types.flatMap(type => type.dataSources), ...links.flatMap(link => link.datasetJoin ? [link.datasetJoin.dataSourceId] : [])]);
  if (sourceIds.size > 100) return analysisReadDenied("Analysis sources exceed their supported resource budget.", 413);
  for (const sourceId of sourceIds) {
    const binding = parseOntologyProjectDatasetDataSourceId(sourceId);
    if (!binding || binding.projectId !== scope.access.projectId) return analysisReadDenied("This source requires its owning typed Analysis adapter.", 422);
    const snapshot = await resolveProjectFileSnapshot(projects, binding.projectId, binding.resourceId, scope.projectAccess, {}, async resource => {
      if (!["dataset", "upload-files"].includes(resource.resourceType)) return analysisReadDenied("This data source requires its owning typed content policy.", 422);
    });
    resources.set(sourceId, snapshot.catalogSha256);
  }
  const contracts = types.map(type => {const {evaluatedAt: _time, ...security} = type.security ?? {}; return {...type, security};});
  const revision = hash({projectId: scope.access.projectId, resourceId: scope.access.resourceId, resourceType: scope.access.resourceType,
    types: contracts.sort((a, b) => a.id.localeCompare(b.id)), links: [...links].sort((a, b) => a.id.localeCompare(b.id)),
    sources: [...resources].sort(([a], [b]) => a.localeCompare(b)), ...(membership ? {membership} : {})});
  await refreshAnalysisReadScope(deps, scope);
  return {scope, metadata, membership, revision, authorityRevision: hash(scope.access.principal)};
}
export {hash as analysisReadDigest};
