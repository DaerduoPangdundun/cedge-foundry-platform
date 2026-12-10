import {parseOntologyProjectDatasetDataSourceId} from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import {createHash} from "node:crypto";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import type {PlatformProjectAccessOptions} from "../../projects/platform_project_contract.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {resolveOntologyReadMetadata, requireOntologyType} from "../../../ontology/sources/ontology_read_metadata.js";
import {withOntologyObjectSourceAuthority} from "../../../ontology/sources/ontology_object_source_authority.js";
import type {SimulationReadAuthorityOptions, SimulationReadRequest} from "../queries/simulation_read_contract.js";
export class SimulationReadAuthorityError extends Error {
  constructor(readonly status = 403) {super("Current simulation, original credential or frozen source authority is unavailable.");}
}
export const simulationReadDigest = (value: unknown): string => {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, value]) => value !== undefined).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => [key,canonical(value)])) : value;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export function simulationVisibilityDigest(principal: NonNullable<PlatformObjectSetAccessRequest["principal"]>): string {
  const {source: _transport, ...visibility} = principal;
  return simulationReadDigest(visibility);
}
export async function resolveSimulationReadAuthority(options: SimulationReadAuthorityOptions, request: SimulationReadRequest) {
  const fail = (): never => {throw new SimulationReadAuthorityError();}, {consumer} = request;
  if (!consumer || consumer.principal.id !== consumer.actorId || consumer.organizationId !== request.organizationId || consumer.spaceId !== request.spaceId) return fail();
  let current;
  try {current = await consumer.resolvePrincipal(consumer.actorId, request);} catch {return fail();}
  if (!current || current.id !== consumer.actorId) return fail();
  const principal = intersectPlatformPrincipal(current, consumer.principal), projects = options.projects();
  if (!projects?.getResource) return fail();
  const access: PlatformProjectAccessOptions = {organizationId: request.organizationId, spaceId: request.spaceId, actor: consumer.actorId,
    actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
    ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(consumer.actorId) : {})};
  const project = (await projects.getProject(request.projectId, access)).project;
  if (!project || project.status !== "active" || project.metadata?.directoryVisibility === "internal") return fail();
  const objectAccess: PlatformObjectSetAccessRequest = {organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId,
    principal, mode: "read", scope: "project", datasourceAccess: {source: "project_acl", projectIds: [request.projectId], verifiedAt: new Date().toISOString()}};
  return {projects, project, access, objectAccess, fingerprint: simulationReadDigest({principal, project})};
}
export async function simulationSavedSource(options: SimulationReadAuthorityOptions, request: SimulationReadRequest, savedObjectSetId: string) {
  const authority = await resolveSimulationReadAuthority(options, request), objects = options.objects(), ontology = options.ontology();
  if (!objects?.getSavedObjectSet || !ontology) throw new SimulationReadAuthorityError(503);
  const saved = await objects.getSavedObjectSet(savedObjectSetId, authority.objectAccess, {objectIdsLimit: 500});
  if (!saved || saved.access && !saved.access.ok || saved.objectSet.objectSetId !== savedObjectSetId
    || saved.objectSet.projectId !== request.projectId) throw new SimulationReadAuthorityError();
  const value = saved.objectSet;
  if (value.objectIdsHasMore || (value.objectIdsTotal ?? value.total) >= 500) throw new SimulationReadAuthorityError(413);
  const metadata = await resolveOntologyReadMetadata(objects, ontology, authority.objectAccess, {projects: authority.projects, projectAccess: authority.access});
  if (!value.objectTypeId) throw new SimulationReadAuthorityError(422);
  const type = requireOntologyType(metadata, value.objectTypeId);
  const getSavedObjectSet = objects.getSavedObjectSet.bind(objects);
  const witness = await withOntologyObjectSourceAuthority({objects, projects: authority.projects}, {registry: metadata.registry, types: [type], access: authority.objectAccess, projectAccess: authority.access}, async () => {
    const again = await getSavedObjectSet(savedObjectSetId, authority.objectAccess, {objectIdsLimit: 500});
    if (!again || again.access && !again.access.ok) throw new SimulationReadAuthorityError();
    // Native membership-v3 includes the credential security plan. Compare it within this read, while the cross-protocol business stamp uses exact members and physical source bytes.
    const source = (record: typeof value) => ({objectSetId: record.objectSetId, sourceObjectSetId: record.sourceObjectSetId, objectTypeId: record.objectTypeId,
      lineageVersion: record.lineageVersion, savedAt: record.savedAt, updatedAt: record.updatedAt,
      query: record.query, objectIds: record.objectIds, total: record.objectIdsTotal ?? record.total});
    if (value.membershipVersion !== again.objectSet.membershipVersion || simulationReadDigest(source(value)) !== simulationReadDigest(source(again.objectSet))) throw new SimulationReadAuthorityError(409);
    const manifests = [];
    for (const sourceId of type.dataSources) {
      const binding = parseOntologyProjectDatasetDataSourceId(sourceId);
      if (!binding || binding.projectId !== request.projectId) throw new SimulationReadAuthorityError();
      const page = await authority.projects.listResourceFiles(binding.projectId, binding.resourceId, {...authority.access, limit: 500});
      if (page.page.nextCursor || page.items.length >= 500) throw new SimulationReadAuthorityError(413);
      manifests.push({resourceId: binding.resourceId, files: page.items.map(({fileId, sha256, sizeBytes}) => ({fileId, sha256, sizeBytes}))});
    }
    // Cross-protocol identity differs only in the transport source. All other visibility dimensions remain sealed independently of member IDs and physical bytes.
    const {evaluatedAt: _evaluationTime, ...security} = type.security ?? {};
    return {saved: source(value), type: {...type, security}, manifests, visibilitySha256: simulationVisibilityDigest(authority.objectAccess.principal!)};
  });
  const fresh = await resolveSimulationReadAuthority(options, request);
  if (fresh.fingerprint !== authority.fingerprint) throw new SimulationReadAuthorityError(409);
  return {revision: simulationReadDigest(witness), objectIds: new Set(value.objectIds ?? []), objectTypeId: value.objectTypeId};
}
