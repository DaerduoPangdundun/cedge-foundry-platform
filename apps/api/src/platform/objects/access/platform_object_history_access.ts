import type { OntologyObjectTypeDefinition, OntologySecurityConditionExpression } from "#shared/ontology";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import { authorizePlatformObjectRecord } from "./platform_object_security.js";
import { validateOntologyObjectSecurityPolicyConfiguration } from "../../../ontology/security/ontology_object_security_policy_validation.js";

/** Historic evidence is constrained by the currently published policy, the
 * current source row, and each historical row. Callers supply a pinned source
 * snapshot; an old indexed owner is not current authorization evidence. */
export function objectHistoryAccessGate(input: {
  object: OntologyObjectTypeDefinition;
  currentRecords: ReadonlyMap<string, PlatformObjectRecord>;
  dataSourceId: string;
  requiredPropertyIds: readonly string[];
  access: PlatformObjectSetAccessRequest;
}): (objectId: string, properties: Record<string, unknown> | null) => boolean {
  const { object, currentRecords, requiredPropertyIds, dataSourceId, access } = input;
  if (validateOntologyObjectSecurityPolicyConfiguration(object).length) return () => false;
  const activePolicies = [...(object.security?.objectPolicies ?? []), ...(object.security?.propertyPolicies ?? [])
    .filter(policy => policy.propertyIds?.some(id => requiredPropertyIds.includes(id)))]
    .filter(policy => policy.status === "ready");
  // A deleted row has no current values against which a row-dependent policy
  // can be evaluated. Principal-only audit policies may still inspect deletion.
  const requiresCurrentRow = activePolicies.some(policy => policy.condition && referencesObject(policy.condition));
  const allowedCurrent = new Map<string, boolean>();
  const visible = (record: PlatformObjectRecord) => {
    if (record.objectTypeId !== object.id || record.source?.dataSourceId !== dataSourceId) return false;
    const authorized = authorizePlatformObjectRecord(record, object, access);
    return Boolean(authorized.record) && !authorized.decision.redactedPropertyIds.some(id => requiredPropertyIds.includes(id));
  };
  return (objectId, properties) => {
    if (!allowedCurrent.has(objectId)) {
      const current = currentRecords.get(objectId);
      allowedCurrent.set(objectId, current ? current.objectId === objectId && visible(current) : !requiresCurrentRow);
    }
    if (!allowedCurrent.get(objectId)) return false;
    if (properties === null) return true;
    if (String(properties[object.primaryKey] ?? "") !== objectId) return false;
    return visible({ objectTypeId: object.id, objectId, properties, source: { dataSourceId } });
  };
}

function referencesObject(condition: OntologySecurityConditionExpression): boolean {
  if (condition.kind === "comparison") return [condition.left, condition.right].some(source => source?.kind === "object_property");
  if (condition.kind === "not") return referencesObject(condition.clause);
  return condition.clauses.some(referencesObject);
}
