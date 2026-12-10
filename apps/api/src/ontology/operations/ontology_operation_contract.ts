export const ONTOLOGY_OPERATIONS = {types: "platform.ontology.types.list.v1", type: "platform.ontology.type.inspect.v1", links: "platform.ontology.links.list.v1",
  query: "platform.ontology.objects.query.v1", get: "platform.ontology.objects.get.v1", traverse: "platform.ontology.objects.traverse.v1",
  aggregate: "platform.ontology.objects.aggregate.v1", linkAggregate: "platform.ontology.links.aggregate.v1",
  sets: "platform.ontology.object-sets.list.v1", set: "platform.ontology.object-sets.inspect.v1", setQuery: "platform.ontology.object-sets.query.v1",
  setAggregate: "platform.ontology.object-sets.aggregate.v1"} as const;
export type OntologyOperationAction = keyof typeof ONTOLOGY_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 200}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
const text = {type: "string", maxLength: 10000}, time = {type: "string", format: "date-time"};
const limit = {type: "integer", minimum: 1, maximum: 100}, cursor = {type: "string", minLength: 1, maxLength: 8192};
const page = {type: "object", additionalProperties: false, required: ["limit", "nextCursor"], properties: {limit, nextCursor: {type: ["string", "null"], maxLength: 8192}}};
const object = {type: "object", additionalProperties: false, required: ["objectTypeId", "objectId", "properties"], properties: {
  objectTypeId: id, objectId: id, properties: {type: "object"}, displayName: text, updatedAt: time, timeSeries: {type: "object"}}};
const typeInfo = {type: "object", additionalProperties: false, required: ["objectTypeId", "name", "description", "properties"], properties: {
  objectTypeId: id, name: text, description: text, primaryKey: id, displayField: id,
  properties: {type: "array", maxItems: 2000, items: {type: "object", additionalProperties: false, required: ["propertyId", "name", "type", "required"], properties: {
    propertyId: id, name: text, type: id, required: {type: "boolean"}, description: text}}}}};
const link = {type: "object", additionalProperties: false, required: ["linkTypeId", "name", "description", "fromObjectTypeId", "toObjectTypeId", "cardinality"],
  properties: {linkTypeId: id, name: text, description: text, fromObjectTypeId: id, toObjectTypeId: id, cardinality: {enum: ["one_to_one", "one_to_many", "many_to_one", "many_to_many"]}}};
const set = {type: "object", additionalProperties: false, required: ["objectSetId", "name", "membershipVersion", "updatedAt"], properties: {
  objectSetId: id, name: text, membershipVersion: text, updatedAt: time, objectTypeId: id}};
const queryInput = {query: {type: "string", maxLength: 4096}, filters: {type: "object", maxProperties: 64}, filterExpression: {type: "object"}, limit, cursor,
  timeSeriesBuckets: {type: "integer", minimum: 1, maximum: 500}};
const aggregationInput = {metric: {type: "object"}, groupBy: {type: "object"}, segmentBy: {type: "object"}, filterExpression: {type: "object"}, limit};
export function ontologyOperationInput(action: OntologyOperationAction) {
  const properties = action === "types" || action === "links" || action === "sets" ? {limit, cursor}
    : action === "type" ? {objectTypeId: id} : action === "get" ? {objectTypeId: id, objectId: id}
    : action === "traverse" ? {objectTypeId: id, objectId: id, linkTypeId: id, direction: {enum: ["outgoing", "incoming"]}, limit}
    : action === "linkAggregate" ? {objectTypeId: id, objectIds: {type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: id},
      linkTypeId: id, linkedObjectTypeId: id, direction: {enum: ["outgoing", "incoming"]}, filterExpression: {type: "object"}}
    : action === "query" ? {objectTypeId: id, ...queryInput} : action === "aggregate" ? {objectTypeId: id, ...aggregationInput}
    : action === "set" ? {objectSetId: id, objectTypeId: id} : action === "setQuery" ? {objectSetId: id, objectTypeId: id, ...queryInput} : {objectSetId: id, objectTypeId: id, ...aggregationInput};
  const required = action === "types" || action === "links" || action === "sets" ? [] : action === "type" || action === "query" ? ["objectTypeId"]
    : action === "get" ? ["objectTypeId", "objectId"] : action === "traverse" ? ["objectTypeId", "objectId", "linkTypeId"]
    : action === "linkAggregate" ? ["objectTypeId", "objectIds", "linkTypeId", "linkedObjectTypeId"] : action === "aggregate" ? ["objectTypeId", "metric"]
    : action === "setAggregate" ? ["objectSetId", "metric"] : ["objectSetId"];
  return {type: "object", additionalProperties: false, required, properties};
}
export function ontologyOperationOutput(action: OntologyOperationAction) {
  const array = (items: unknown) => ({type: "array", maxItems: 100, items});
  const query = {type: "object", additionalProperties: false, required: ["objectTypeId", "items", "total", "page"], properties: {
    objectTypeId: id, items: array(object), total: {type: "integer", minimum: 0}, totalMode: {enum: ["exact", "lower_bound"]}, page,
    columns: {type: "array", maxItems: 2000, items: text}, rows: array({type: "object"})}};
  const scalar = {type: "object", additionalProperties: false, required: ["objectTypeId", "metric", "totalObjects", "buckets"], properties: {
    objectTypeId: id, metric: {type: "object"}, totalObjects: {type: "integer", minimum: 0}, value: {}, buckets: array({type: "object"})}};
  const value = action === "types" || action === "links" || action === "sets" ? {type: "object", additionalProperties: false, required: ["items", "page"], properties: {
    items: array(action === "types" ? typeInfo : action === "links" ? link : set), page}}
    : action === "type" ? typeInfo : action === "get" ? {anyOf: [object, {type: "null"}]} : action === "set" ? set
    : action === "query" || action === "setQuery" ? query : action === "aggregate" || action === "setAggregate" ? scalar
    : action === "traverse" ? {type: "object", additionalProperties: false, required: ["source", "linkTypeId", "direction", "items", "total"], properties: {
      source: {anyOf: [object, {type: "null"}]}, linkTypeId: id, direction: {enum: ["outgoing", "incoming"]}, items: array(object), total: {type: "integer", minimum: 0}}}
    : {type: "object", additionalProperties: false, required: ["objectTypeId", "linkedObjectTypeId", "linkTypeId", "direction", "groups"], properties: {
      objectTypeId: id, linkedObjectTypeId: id, linkTypeId: id, direction: {enum: ["outgoing", "incoming"]}, groups: array({type: "object", additionalProperties: false,
        required: ["sourceObjectId", "objectCount"], properties: {sourceObjectId: id, objectCount: {type: "integer", minimum: 0}}})}};
  return {type: "object", additionalProperties: false, required: ["authorityFingerprint", "requestFingerprint", "value"], properties: {
    authorityFingerprint: sha, requestFingerprint: sha, value}};
}
