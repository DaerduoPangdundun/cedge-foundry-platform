import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectQueryRequest, PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectSavedSetMembershipScope } from "../../../core/runtime/platform_runtime_services.js";
import { authorizePlatformObjectRecord } from "./platform_object_security.js";
import { objectRecordEvidenceForType, objectRecordEvidenceFromAccess } from "../evidence/platform_object_record_evidence.js";

/** Semi-join fields are observable filters. Resolve the published graph and
 * reject unsupported relationship backing before compiling membership. */
export function membershipSecurityPushdownSafe(
  scopes: readonly PlatformObjectSavedSetMembershipScope[],
  targetObjectTypeId: string | undefined,
  targetIdentity: { kind: "object_id" } | { kind: "property"; propertyId: string },
  registry: OntologyRegistryResponse | undefined,
  access: PlatformObjectSetAccessRequest | undefined,
  canPush: (request: PlatformObjectQueryRequest) => boolean,
  protectedProperties: (object: OntologyObjectTypeDefinition) => ReadonlySet<string>,
): boolean {
  if (!registry) return true;
  const object = (id: string | undefined) => registry.objectTypes.find(type => type.id === id);
  const usable = (id: string) => Boolean(object(id)) && (!access?.projectId || !object(id)?.projectId
    || object(id)?.projectId === access.projectId) && canPush({ objectTypeId: id });
  const fieldsVisible = (id: string, fields: readonly string[]) => {
    const type = object(id);
    return Boolean(type && fields.every(field => type.properties.some(property => property.id === field)
      && !protectedProperties(type).has(field)));
  };
  if (!targetObjectTypeId || !usable(targetObjectTypeId)) return false;
  if (targetIdentity.kind === "property" && !fieldsVisible(targetObjectTypeId, [targetIdentity.propertyId])) return false;
  return scopes.every(scope => {
    if (!usable(scope.sourceObjectTypeId)) return false;
    const path = [scope.sourceObjectTypeId];
    for (const step of scope.traversal) {
      if (step.sourceObjectTypeId !== path.at(-1) || !usable(step.targetObjectTypeId)) return false;
      const link = registry.links.find(candidate => candidate.id === step.linkTypeId);
      if (!link || !link.implemented || link.backingObject || link.datasetJoin
        || link.joinMethod === "dataset" || link.joinMethod === "object_type") return false;
      const from = step.direction === "outgoing" ? step.sourceObjectTypeId : step.targetObjectTypeId;
      const to = step.direction === "outgoing" ? step.targetObjectTypeId : step.sourceObjectTypeId;
      if (link.from !== from || link.to !== to || !["outgoing", "incoming"].includes(step.direction)) return false;
      if (link.sourceProperty && !fieldsVisible(from, [link.sourceProperty])) return false;
      if (link.targetProperty && !fieldsVisible(to, [link.targetProperty])) return false;
      path.push(step.targetObjectTypeId);
    }
    if (targetIdentity.kind === "object_id" && path.at(-1) !== targetObjectTypeId) return false;
    const retention = scope.retention;
    if (!retention) return true;
    if (!Number.isSafeInteger(retention.afterTraversal) || !path[retention.afterTraversal]) return false;
    if (retention.kind === "current_property" || retention.kind === "current_property_not_in") {
      return retention.objectTypeId === path[retention.afterTraversal]
        && fieldsVisible(retention.objectTypeId, [retention.propertyId]);
    }
    if (retention.processObjectTypeId !== path[retention.afterTraversal] || !usable(retention.logObjectTypeId)
      || !fieldsVisible(retention.logObjectTypeId, Object.values(retention.fields).filter((field): field is string => Boolean(field)))) return false;
    const log = object(retention.logObjectTypeId)!;
    const requirement = log.security?.sourceEvidence;
    if (requirement && retention.kind === "process_path" && !retention.fields.historyComplete) return false;
    if (requirement && (requirement.objectTypeId !== retention.processObjectTypeId
      || !Object.entries(retention.fields).every(([field, propertyId]) => !propertyId
        || log.properties.some(property => property.id === propertyId && (property.sourceField ?? property.id) === field)))) return false;
    // Hidden events must not promote an older event to "last". All attested
    // logs must survive their own row policy before history retention runs.
    if (requirement) {
      const evidence = objectRecordEvidenceForType(log, access?.principal, objectRecordEvidenceFromAccess(access));
      return Boolean(evidence && Object.entries(evidence.records).every(([objectId, properties]) =>
        authorizePlatformObjectRecord({ objectTypeId: log.id, objectId, properties,
          source: { dataSourceId: evidence.dataSourceId } }, log, access).decision.ok));
    }
    // Conditional visibility without source attestation cannot certify history.
    return log.security?.inheritance !== "datasource"
      && !(log.security?.objectPolicies ?? []).some(policy => policy.condition);
  });
}
