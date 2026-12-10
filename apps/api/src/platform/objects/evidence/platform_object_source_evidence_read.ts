import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectService, PlatformOntologyService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import { inspectMachineryObjectEditEvidence } from "../../../machinery/machinery_object_edit_history.js";
import { validateObjectSourceEvidenceProperties, validateObjectSourceEvidenceReferences } from "../../../ontology/security/ontology_object_source_evidence.js";
import { projectObjectEditDigest } from "../../projects/model/platform_project_object_edit_journal.js";
import { readCurrentObjectDatasetEvidence } from "./platform_object_dataset_evidence.js";
import { ontologyObjectRow } from "../sources/platform_project_dataset_objects.js";
import { authorizePlatformObjectRecord } from "../access/platform_object_security.js";
import { bindObjectRecordEvidence, objectRecordEvidenceContract, objectRecordEvidenceFromAccess, releaseObjectRecordEvidence, type PlatformObjectRecordEvidence } from "./platform_object_record_evidence.js";

type Dependencies = { projects: PlatformProjectService; ontology: Pick<PlatformOntologyService, "registry">;
  objects: Pick<PlatformObjectService, "aggregate"> };
function fail(message: string, status = 409): never { throw Object.assign(new Error(message), { status }); }

/** A request-scoped lease over current policy, source journal, output Dataset
 * and indexed records. Callers cannot substitute a JSON proof or a stale index. */
export async function withObjectSourceEvidence<T>(dependencies: Dependencies, input: {
  access: PlatformObjectSetAccessRequest; objectTypes: readonly OntologyObjectTypeDefinition[]; verifyCurrentSources?: boolean;
}, task: (access: PlatformObjectSetAccessRequest) => Promise<T>): Promise<T> {
  const { access, objectTypes } = input;
  if (!objectTypes.length) return task(access);
  if (!access.organizationId || !access.spaceId || !access.projectId || !access.principal?.id)
    fail("Source-dependent Object reads require one verified tenant, project and principal", 403);
  const projectId = access.projectId;
  const projectAccess: PlatformProjectAccessOptions = { organizationId: access.organizationId, spaceId: access.spaceId,
    actor: access.principal.id, actorGroups: access.principal.groups, actorPermissions: access.principal.permissions,
    actorMarkingIds: access.principal.markingIds };
  const registry = () => dependencies.ontology.registry({ ...projectAccess, projectId, scope: "project" });
  const published = registry().objectTypes;
  const evidence: PlatformObjectRecordEvidence = { organizationId: access.organizationId, spaceId: access.spaceId,
    projectId, principal: access.principal, types: Object.create(null), currentSources: Object.create(null) };
  const checks: Array<() => Promise<void>> = [];
  const dataSourceIds = new Set(access.datasourceAccess?.dataSourceIds ?? []);
  for (const object of objectTypes) {
    const objectDigest = projectObjectEditDigest(object);
    if (object.projectId !== projectId || !object.security?.sourceEvidence
      || !published.some(candidate => candidate.id === object.id && projectObjectEditDigest(candidate) === projectObjectEditDigest(object)))
      fail("Source-dependent Object contract does not match the current project publication", 403);
    const issues = [...validateObjectSourceEvidenceProperties(object), ...validateObjectSourceEvidenceReferences(object, published)];
    if (issues.length) fail(issues[0]!, 422);
    const reference = object.security.sourceEvidence;
    const history = await inspectMachineryObjectEditEvidence(dependencies, { projectId, projectAccess, objectAccess: access },
      { processObjectTypeId: reference.objectTypeId, statePropertyId: reference.statePropertyId });
    const source = { ...history.currentSource, objectType: objectRecordEvidenceContract(history.currentSource.objectType) };
    const previousSource = evidence.currentSources![reference.objectTypeId];
    if (previousSource && projectObjectEditDigest(previousSource) !== projectObjectEditDigest(source))
      fail("Dependent histories disagree on current source visibility", 403);
    evidence.currentSources![reference.objectTypeId] = source;
    dataSourceIds.add(source.dataSourceId);
    const output = await readCurrentObjectDatasetEvidence({ projects: dependencies.projects, object, access: projectAccess,
      projectId, requiredPropertyIds: object.properties.map(property => property.id) });
    const records: Record<string, Record<string, unknown>> = Object.create(null);
    for (const interval of history.fullyAuthorizedIntervals) {
      const properties = ontologyObjectRow({ ...interval }, object);
      const id = String(properties[object.primaryKey] ?? "");
      const materialized = output.records.get(id);
      if (!id || Object.hasOwn(records, id) || !materialized
        || projectObjectEditDigest(materialized.properties) !== projectObjectEditDigest(properties))
        fail("Source-dependent Object output is missing or differs from current authorized history; refresh its Pipeline");
      records[id] = properties;
    }
    evidence.types[object.id] = { objectType: objectRecordEvidenceContract(object), dataSourceId: output.dataSourceId,
      revision: projectObjectEditDigest({ source: published.find(candidate => candidate.id === reference.objectTypeId),
        projection: history.history.stateProjection, output: [output.transactionId, output.resourceUpdatedAt] }), records };
    dataSourceIds.add(output.dataSourceId);
    checks.push(history.assertUnchanged, output.assertUnchanged, async () => {
      if (projectObjectEditDigest(registry().objectTypes.find(candidate => candidate.id === object.id) ?? null) !== objectDigest)
        fail("Source-dependent Object publication changed during the read; retry");
    });
  }
  const secured = bindObjectRecordEvidence({ ...access, datasourceAccess: {
    ...(access.datasourceAccess ?? { source: "project_acl" as const }), dataSourceIds: [...dataSourceIds]
  } }, evidence);
  const checkIndex = async () => {
    if (!dependencies.objects.aggregate) fail("Source-dependent Object reads require native index aggregation", 503);
    const checkedTypes = input.verifyCurrentSources
      ? [...objectTypes, ...published.filter(object => Object.hasOwn(evidence.currentSources!, object.id))] : objectTypes;
    for (const object of checkedTypes) {
      const entry = evidence.types[object.id] ?? evidence.currentSources![object.id]!;
      let expected = 0;
      for (const [objectId, properties] of Object.entries(entry.records)) {
        const record: PlatformObjectRecord = { objectTypeId: object.id, objectId, properties, source: { dataSourceId: entry.dataSourceId } };
        if (authorizePlatformObjectRecord(record, object, secured).decision.ok) expected++;
      }
      // This independent unfiltered count still uses the same row and source
      // policies. Missing/stale rows must not masquerade as an empty result.
      const count = await dependencies.objects.aggregate!({ objectTypeId: object.id, metric: { operation: "count" } },
        { ...secured, resourceId: undefined, resourceType: undefined, scope: "project" });
      if (count.totalObjects !== expected || count.value !== expected)
        fail("Source-dependent Object Index is incomplete or stale; rebuild it before reading", 503);
    }
  };
  try {
    await checkIndex();
    const result = await task(secured);
    await checkIndex();
    for (const check of checks) await check();
    if (!objectRecordEvidenceFromAccess(secured)) fail("Object source evidence authority changed during the read", 403);
    return result;
  } finally { releaseObjectRecordEvidence(secured); }
}
