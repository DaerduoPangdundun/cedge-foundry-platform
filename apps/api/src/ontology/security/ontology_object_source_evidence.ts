import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import { parseOntologyObjectSourceEvidence } from "#shared/ontology";
import { canonicalTabularColumnType } from "#shared/projects";
import { parseOntologyProjectDatasetDataSourceId } from "../registry/platform_ontology_dataset_sources.js";

const fields: Record<string, string> = {
  logId: "string", processId: "string", oldState: "string", newState: "string", timestamp: "timestamp",
  isLatest: "boolean", durationMillis: "integer", path: "string", actionTypeRid: "string", owningRid: "string",
  sourceTransactionId: "string", sourceSequence: "integer", sourceActor: "string", historyComplete: "boolean", historySegmentId: "string"
};

export function validateObjectSourceEvidenceProperties(object: OntologyObjectTypeDefinition): string[] {
  if (object.security?.sourceEvidence === undefined) return [];
  try { parseOntologyObjectSourceEvidence(object.security.sourceEvidence); } catch (error) { return [String(error)]; }
  const mapped = object.properties.map(property => property.sourceField ?? property.id);
  if (mapped.length !== Object.keys(fields).length || new Set(mapped).size !== mapped.length
    || object.properties.some(property => canonicalTabularColumnType(property.type) !== fields[property.sourceField ?? property.id])
    || (object.properties.find(property => property.id === object.primaryKey)?.sourceField ?? object.primaryKey) !== "logId")
    return [`Object type ${object.id} source evidence requires a complete, typed state-interval mapping and logId primary key.`];
  return [];
}

export function validateObjectSourceEvidenceReferences(object: OntologyObjectTypeDefinition, objects: readonly OntologyObjectTypeDefinition[]): string[] {
  const reference = object.security?.sourceEvidence;
  if (reference === undefined) return [];
  try { parseOntologyObjectSourceEvidence(reference); } catch (error) { return [String(error)]; }
  const source = objects.find(item => item.id === reference.objectTypeId && item.projectId === object.projectId
    && Reflect.get(item, "organizationId") === Reflect.get(object, "organizationId")
    && Reflect.get(item, "spaceId") === Reflect.get(object, "spaceId"));
  const binding = (item: OntologyObjectTypeDefinition) => item.dataSources.length === 1
    ? parseOntologyProjectDatasetDataSourceId(item.dataSources[0]!) : null;
  const targetBinding = binding(object), sourceBinding = source && binding(source);
  if (!object.projectId || !source || source.id === object.id || source.security?.sourceEvidence !== undefined
    || !targetBinding || !sourceBinding || targetBinding.projectId !== object.projectId || sourceBinding.projectId !== object.projectId
    || targetBinding.resourceId === sourceBinding.resourceId)
    return [`Object type ${object.id} requires distinct native source/output Datasets and a non-derived source Object in the same tenant/project.`];
  if (!source.sourceBlueprint?.userEditPolicy?.historyEnabled || !source.sourceBlueprint.userEditPolicy.storeAllProperties
    || !source.properties.some(property => property.id === source.primaryKey)
    || !source.properties.some(property => property.id === reference.statePropertyId && ["string", "enum"].includes(property.type)))
    return [`Object type ${object.id} source must publish full-property history, identity and the configured string/enum state.`];
  return [];
}
