export const ANALYSIS_OPERATIONS = {catalog: "platform.analysis.catalog.v1", inspect: "platform.analysis.inspect.v1",
  objectAggregate: "platform.analysis.objects.aggregate.v1", relationshipAggregate: "platform.analysis.relationships.aggregate.v1",
  evidence: "platform.analysis.evidence.read.v1"} as const;
export type AnalysisOperationAction = keyof typeof ANALYSIS_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 200};
export const analysisSha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export function analysisOperationInput(action: AnalysisOperationAction) {
  const properties: Record<string, unknown> = {expectedSourceRevision: analysisSha};
  const required: string[] = [];
  if (action !== "catalog") {properties.objectTypeId = id; required.push("objectTypeId");}
  if (["inspect", "objectAggregate", "evidence"].includes(action)) properties.savedObjectSetId = id;
  if (action === "objectAggregate") {
    properties.metric = {type: "object", additionalProperties: false, required: ["operation"], properties: {
      operation: {enum: ["count", "sum", "average", "median", "min", "max", "cardinality"]}, propertyId: id}};
    required.push("metric"); properties.groupBy = {type: "object"}; properties.segmentBy = {type: "object"};
  }
  if (["objectAggregate", "evidence"].includes(action)) {
    properties.filterExpression = {type: "object"}; properties.limit = {type: "integer", minimum: 1, maximum: 100};
  }
  if (action === "relationshipAggregate") properties.objectIds = {type: "array", maxItems: 100, uniqueItems: true, items: id};
  if (action === "relationshipAggregate") {
    properties.linkTypeId = id; properties.direction = {enum: ["incoming", "outgoing"]}; required.push("linkTypeId", "objectIds");
  }
  return {type: "object", additionalProperties: false, required, properties};
}
export const analysisOperationOutput = {type: "object", additionalProperties: false,
  required: ["authorityFingerprint", "requestFingerprint", "kind", "action", "sourceRevision", "value"], properties: {
    authorityFingerprint: analysisSha, requestFingerprint: analysisSha, kind: {const: "analysis_read"},
    action: {enum: Object.keys(ANALYSIS_OPERATIONS)}, sourceRevision: analysisSha, value: {type: "object"}}};
